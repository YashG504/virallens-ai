# DocChat

A full-stack **Chat with Your Documents** application built from scratch using Retrieval-Augmented Generation (RAG), hybrid search (`pgvector` + Postgres full-text search), and grounded inline citations.

---

## One-Command Run

Start Postgres 16 (`pgvector`), the Express API, and the Next.js web app with a single command:

```bash
cp .env.example .env
# Set GEMINI_API_KEY in .env
docker compose up --build
```

Once running:
- **Web UI**: `http://localhost:3000`
- **API**: `http://localhost:4000` (`GET /health`)
- **Postgres (`pgvector`)**: `localhost:5432`

The API automatically runs Drizzle SQL migrations and verifies the `vector(EMBEDDING_DIM)` column dimension on startup.

### Local Development (without full Docker stack)

If you prefer running the API and web app locally against the containerized Postgres (`pgvector`) database (`npm run dev` starts `db` via `docker compose up -d db`, builds `@docchat/shared`, and runs `api` + `web`):

```bash
npm install
npm run dev
```

Or, if using an external Postgres 16 + `pgvector` instance, set `DATABASE_URL` in `.env` and run `npm run dev:shared`, `npm run dev:api`, and `npm run dev:web`.

---

## Environment Setup

Copy `.env.example` to `.env` at the repository root and configure your values:

| Variable | Default (`docker-compose.yml` / `.env.example`) | Purpose |
| --- | --- | --- |
| `POSTGRES_USER` | `docchat` | Postgres user |
| `POSTGRES_PASSWORD` | `docchat` | Postgres password |
| `POSTGRES_DB` | `docchat` | Postgres database name |
| `DATABASE_URL` | `postgresql://docchat:docchat@localhost:5432/docchat` | API database connection string (overridden to `@db:5432` inside Docker Compose) |
| `NODE_ENV` | `development` (`production` in Docker) | Runtime environment |
| `PORT` | `4000` | Express API port |
| `WEB_ORIGIN` | `http://localhost:3000` | Allowed CORS origin for cookie-authenticated web requests |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Public API base URL baked into the Next.js client |
| `SESSION_COOKIE_NAME` | `docchat_session` | `httpOnly` session cookie name |
| `SESSION_TTL_DAYS` | `7` | Session lifetime in days |
| `UPLOAD_DIR` | `./uploads` (`/app/uploads` in Docker) | Directory for per-user uploaded source files |
| `GEMINI_API_KEY` | *(required)* | Google Gemini API key for embeddings, PDF parsing, query rewriting, and generation |
| `GEMINI_GENERATION_MODEL` | `gemini-3.5-flash-lite` | Gemini model used for PDF transcription, query rewriting, and grounded Q&A |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Gemini model used for document and query embeddings |
| `EMBEDDING_DIM` | `768` | Vector dimension stored in `chunks.embedding` |
| `RETRIEVAL_MIN_SIMILARITY` | `0.5` | Minimum best cosine similarity (`1 - distance`) required before refusing |

---

## Architecture

```mermaid
flowchart LR
  User["User Browser"] --> Web["Next.js Web App (apps/web)"]
  Web -->|"Cookie Auth + REST / SSE"| API["Express API (apps/api)"]
  Shared["Shared DTOs (packages/shared)"] -.-> Web
  Shared -.-> API

  subgraph Backend["API Services & Pipelines"]
    Auth["Session Auth + Rate Limiter"]
    Ingest["Ingestion Pipeline (Parse -> Chunk -> Embed)"]
    RAG["RAG Pipeline (Rewrite -> Hybrid Retrieve -> Grounded Generate)"]
    Files["Local Disk Storage (UPLOAD_DIR)"]
  end

  API --> Auth
  API --> Ingest
  API --> RAG
  Ingest --> Files
  API -->|"File Preview"| Files

  Ingest -->|"PDF Transcription + Embeddings"| Gemini["Gemini API"]
  RAG -->|"Query Rewrite + Embeddings + Answer"| Gemini

  Ingest -->|"Drizzle ORM (user_id scoped)"| DB[("Postgres 16 + pgvector + FTS")]
  RAG -->|"HNSW Vector + GIN tsvector"| DB
  Auth --> DB
```

### Monorepo Layout
- `apps/web` — Next.js App Router + Tailwind CSS frontend (`/login`, `/signup`, `/app`, `/app/documents`, `/app/chat`) with Zod response validation and SSE chat streaming.
- `apps/api` — Express + TypeScript backend, Drizzle ORM schema/migrations, custom ingestion pipeline, and custom hybrid RAG engine.
- `packages/shared` — Shared TypeScript DTOs and API contract types (`@docchat/shared`).

---

## How Ingestion, Retrieval, and Answering Work

### 1. Ingestion (`apps/api/src/ingest/`)
1. **Validation & Deduplication (`POST /documents`, `POST /documents/:id/versions`)**:
   - Validates file extension, magic bytes/UTF-8 integrity, and size (`MAX_UPLOAD_BYTES = 25MB`) for `.pdf`, `.docx`, `.txt`, and `.md`/`.markdown`.
   - Computes SHA-256 hashes to deduplicate identical uploads (`deduplicated: true`) and returns `409 Conflict` when a different file shares an existing filename.
   - Uploading a new version keeps `documents.current_version_id` pointing to the previous ready version until the new version finishes ingesting.
2. **Parsing (`apps/api/src/ingest/parsers/`)**:
   - **PDF**: Split into 10-page batches via `pdf-lib` and transcribed into structured Markdown (preserving headings and tables) using `GEMINI_GENERATION_MODEL` with up to 2 attempts per batch. If `GEMINI_API_KEY` is missing or Gemini fails, each batch falls back automatically to `pdfjs-dist` line reconstruction.
   - **DOCX**: Converted to HTML via `mammoth`, then to Markdown via `turndown`.
   - **TXT / MD**: Decoded directly as UTF-8 text/Markdown.
3. **Structure-Aware Chunking (`apps/api/src/ingest/chunker.ts`)**:
   - Splits parsed pages into blocks while tracking current headings and keeping Markdown tables intact (`content_type = "table"`).
   - Targets ~650 tokens per chunk (hard cap 800 tokens, breaks on headings after 300 tokens, 80-token overlap) and prefixes each chunk's embedding text with document title and heading metadata.
4. **Embedding & Atomic Swap (`embeddings.ts`, `documents.repo.ts`)**:
   - Embeds chunks in batches of 50 via `GEMINI_EMBEDDING_MODEL` (`EMBEDDING_DIM = 768`) with exponential backoff on `429`/transient errors.
   - Replaces previous chunks and updates `current_version_id` + `status = "ready"` inside a single Postgres transaction, then deletes superseded files from disk.

### 2. Retrieval (`apps/api/src/rag/retrieve.ts`)
1. **Strict Tenant & Version Filtering**:
   - Joins `chunks`, `document_versions`, and `documents`, constraining all three tables by `user_id` and restricting matches to `documents.current_version_id = document_versions.id` (plus optional `documentIds` filtering).
2. **Hybrid Search + Reciprocal Rank Fusion (RRF)**:
   - **Vector search**: Top 20 chunks ordered by pgvector cosine distance (`<=>` with an HNSW index).
   - **Full-text search**: Top 20 chunks matching `websearch_to_tsquery('english', query)` against a Postgres generated `tsvector` column (`chunks.tsv`) with a GIN index, ranked by `ts_rank_cd`.
   - **Merge**: Combines both ranked lists using RRF (`1 / (60 + rank)`) and keeps the top 8 chunks.
3. **Confidence Gate**:
   - Computes `bestSimilarity = 1 - bestDistance`. If no vector match exists or `bestSimilarity < RETRIEVAL_MIN_SIMILARITY` (default `0.7`), `lowConfidence` is flagged `true`.

### 3. Answering (`apps/api/src/rag/rewrite.ts`, `generate.ts`, `messages.routes.ts`)
1. **Query Rewriting**: Uses up to the last 6 conversation messages (`MAX_CONTEXT_MESSAGES = 6`) with `GEMINI_GENERATION_MODEL` (`temperature: 0`) to rewrite follow-up questions into standalone queries, falling back to the original question on error.
2. **Low-Confidence Short-Circuit**: When `lowConfidence` is true or 0 chunks are returned, the API skips calling the generation model and returns an explicit not-found message listing the searched document titles.
3. **Grounded Generation & Citation Validation**:
   - Formats retrieved chunks as `<source id="n" doc="..." page="...">` tags and instructs Gemini (`temperature: 0.2`) to treat source text as untrusted data, answer only from sources, and cite claims with `[n]`.
   - Post-processes the response to strip any invalid `[n]` citation numbers; if no valid citations remain or the model refuses, the response is replaced with `"I couldn't find this in your documents."`.
4. **Streaming Delivery**: Validated answers and citation metadata are saved to Postgres and streamed to the client over Server-Sent Events (`start`, `chunk`, and `end` events).

---

## Decisions and Trade-offs

- **Postgres (`pgvector` + generated `tsvector`) instead of a separate vector DB + search engine**: Keeps deployment to one database container with ACID transactions across documents, versions, chunks, and messages, at the cost of single-database scaling ceilings at very large corpus sizes.
- **In-process background ingestion instead of Redis/queues**: Keeps infrastructure minimal (no worker containers or broker) while letting uploads return `201`/`202` immediately, trading off automatic job recovery if the API restarts mid-ingestion.
- **Gemini PDF-to-Markdown transcription with `pdfjs-dist` fallback**: Produces cleaner Markdown headings and tables than raw PDF text extraction while preserving a zero-LLM fallback path, at the cost of higher ingestion latency and API token usage on PDFs.
- **Post-validation SSE streaming**: Validating `[n]` citations before emitting `chunk` events guarantees hallucinated citation markers never reach the UI, trading off higher time-to-first-token compared to raw token pass-through from Gemini.
- **Database-backed `httpOnly` cookie sessions + zero-dependency Markdown renderer**: SHA-256 hashed session tokens in Postgres make logout/revocation immediate, and the custom `MarkdownRenderer` avoids heavy frontend Markdown dependencies while restricting links to `http://`, `https://`, and `/`.

---

## What I Chose Not to Build (and Why)

- **Distributed task queues / Redis**: Excluded to keep the stack simple (`docker compose up --build` with `db`, `api`, and `web` only) and avoid premature operational overhead.
- **OAuth / SSO / multi-tenant workspaces**: Focused on single-user scoped accounts (`bcrypt` + rate-limited cookie auth) so all effort went into strict `user_id` isolation and RAG accuracy.
- **Dedicated cross-encoder reranker**: Hybrid cosine + Postgres FTS + RRF already balances semantic recall and exact-term precision without adding a separate reranking model or extra latency.
- **OCR / image-heavy office formats (PPTX, XLSX)**: Upload validation is intentionally scoped to PDF, DOCX, TXT, and MD (up to 25MB) for predictable parsing and citation page mapping.
- **Document deletion route & automated insights persistence**: `documentsRepo.deleteById` and `documentsRepo.updateInsights` (along with `summary` and `suggested_questions` columns) are prepared in the data layer, but `DELETE /documents/:id` and insight generation were left out of the API routes/UI to keep the initial scope focused on versioning and grounded chat.

---

## Biggest Risks

1. **Interrupted in-process ingestion**: Because ingestion runs in-memory inside the API process, a container restart during `"processing"` leaves that document stuck in `"processing"` until a new version is uploaded or status is reset.
2. **Indirect prompt injection in uploaded documents**: Source chunks are marked as untrusted data in both PDF parsing and Q&A prompts, but adversarial instructions embedded inside retrieved document text remain an inherent LLM risk.
3. **Similarity threshold & embedding dimension coupling**: A default `RETRIEVAL_MIN_SIMILARITY=0.7` can be strict depending on query phrasing and embedding model; additionally, changing `EMBEDDING_DIM` once chunks exist in Postgres is blocked on startup by `syncEmbeddingDimension()` until embeddings are regenerated.
4. **Repository boundary & session cleanup**: While every query in `apps/api/src/routes/messages.routes.ts` filters by `userId`, it issues several `db` queries directly instead of routing through `apps/api/src/repos/`; expired rows in `sessions` are checked on read but not periodically purged.
5. **Local volume storage**: Uploaded source files are stored on disk under `UPLOAD_DIR`, which works cleanly on a single host volume but would require shared object storage (e.g., S3) for multi-replica API deployments.

---

## AI Setup

- **[`AGENTS.md`](./AGENTS.md)** — Project context, stack overview, and the 9 non-negotiable engineering rules (strict per-user `user_id` scoping, no secrets in git, no logging document/chat contents, untrusted document handling, grounded citations/refusal, hard deletion, strict TypeScript + Zod, minimal infrastructure, manual verification steps).
- **[`AI_LOG.md`](./AI_LOG.md)** — Repository log file reserved for recording AI-assisted development sessions and prompt/decision notes (currently initialized as an empty placeholder).
