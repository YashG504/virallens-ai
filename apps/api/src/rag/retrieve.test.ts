import assert from "node:assert";
import { pool } from "../db/index.js";
import { retrieve } from "./retrieve.js";

const EMBEDDING_DIM = 768;

function makeVector(value: number): number[] {
  return Array(EMBEDDING_DIM).fill(value);
}

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

const DOC_A = "aaaaaaaa-1111-1111-1111-111111111111";
const DOC_B = "bbbbbbbb-2222-2222-2222-222222222222";

const VER_A_CURRENT = "acaaaaaa-1111-1111-1111-111111111111";
const VER_A_OLD = "aabaaaaa-2222-2222-2222-222222222222";
const VER_B_CURRENT = "bcaaaaaa-1111-1111-1111-111111111111";
const VER_B_OLD = "bbaaaaaa-2222-2222-2222-222222222222";

const CHUNK_A_CUR_1 = "cacaaaaa-1111-1111-1111-111111111111";
const CHUNK_A_CUR_2 = "cacbbbbb-2222-2222-2222-222222222222";
const CHUNK_A_OLD_1 = "caabcccc-1111-1111-1111-111111111111";
const CHUNK_B_CUR_1 = "cbcddddd-1111-1111-1111-111111111111";
const CHUNK_B_OLD_1 = "cbbeeeee-2222-2222-2222-222222222222";

const MOCK_EMBEDDING = makeVector(0.5);
const mockEmbedQuery = async (_texts: string[]): Promise<number[][]> =>
  _texts.map(() => MOCK_EMBEDDING);

async function setup(): Promise<void> {
  await pool.query(
    `INSERT INTO users (id, email, password_hash)
     VALUES ($1, $2, $3), ($4, $5, $6)
     ON CONFLICT (id) DO NOTHING`,
    [USER_A, "userA@example.com", "hash", USER_B, "userB@example.com", "hash"]
  );
  await pool.query(
    `INSERT INTO documents (id, user_id, title, original_filename, mime_type, status, current_version_id)
     VALUES ($1, $2, 'Doc A', 'a.pdf', 'application/pdf', 'ready', NULL),
            ($3, $4, 'Doc B', 'b.pdf', 'application/pdf', 'ready', NULL)
     ON CONFLICT (id) DO NOTHING`,
    [DOC_A, USER_A, DOC_B, USER_B]
  );
  await pool.query(
    `INSERT INTO document_versions (id, document_id, user_id, version_number, file_path, file_hash)
     VALUES ($1, $2, $3, 1, '/a/current', 'hash1'),
            ($4, $2, $3, 2, '/a/old', 'hash2')
     ON CONFLICT (id) DO NOTHING`,
    [VER_A_CURRENT, DOC_A, USER_A, VER_A_OLD, DOC_A, USER_A]
  );
  await pool.query(
    `INSERT INTO document_versions (id, document_id, user_id, version_number, file_path, file_hash)
     VALUES ($1, $2, $3, 1, '/b/current', 'hash1'),
            ($4, $2, $3, 2, '/b/old', 'hash2')
     ON CONFLICT (id) DO NOTHING`,
    [VER_B_CURRENT, DOC_B, USER_B, VER_B_OLD, DOC_B, USER_B]
  );
  await pool.query(
    `UPDATE documents SET current_version_id = $1 WHERE id = $2;
     UPDATE documents SET current_version_id = $3 WHERE id = $4;`,
    [VER_A_CURRENT, DOC_A, VER_B_CURRENT, DOC_B]
  );
  await pool.query(
    `INSERT INTO chunks (id, user_id, document_id, version_id, chunk_index, content, content_type, embedding)
     VALUES ($1, $2, $3, $4, 0, 'User A current chunk about apples', 'text', $5::vector)
     ON CONFLICT (id) DO NOTHING`,
    [CHUNK_A_CUR_1, USER_A, DOC_A, VER_A_CURRENT, `[${makeVector(0.1).join(",")}]`]
  );
  await pool.query(
    `INSERT INTO chunks (id, user_id, document_id, version_id, chunk_index, content, content_type, embedding)
     VALUES ($1, $2, $3, $4, 1, 'User A current chunk about oranges', 'text', $5::vector)
     ON CONFLICT (id) DO NOTHING`,
    [CHUNK_A_CUR_2, USER_A, DOC_A, VER_A_CURRENT, `[${makeVector(0.2).join(",")}]`]
  );
  await pool.query(
    `INSERT INTO chunks (id, user_id, document_id, version_id, chunk_index, content, content_type, embedding)
     VALUES ($1, $2, $3, $4, 0, 'User A OLD chunk about bananas', 'text', $5::vector)
     ON CONFLICT (id) DO NOTHING`,
    [CHUNK_A_OLD_1, USER_A, DOC_A, VER_A_OLD, `[${makeVector(0.3).join(",")}]`]
  );
  await pool.query(
    `INSERT INTO chunks (id, user_id, document_id, version_id, chunk_index, content, content_type, embedding)
     VALUES ($1, $2, $3, $4, 0, 'User B current chunk about grapes', 'text', $5::vector)
     ON CONFLICT (id) DO NOTHING`,
    [CHUNK_B_CUR_1, USER_B, DOC_B, VER_B_CURRENT, `[${makeVector(0.4).join(",")}]`]
  );
  await pool.query(
    `INSERT INTO chunks (id, user_id, document_id, version_id, chunk_index, content, content_type, embedding)
     VALUES ($1, $2, $3, $4, 0, 'User B OLD chunk about kiwi', 'text', $5::vector)
     ON CONFLICT (id) DO NOTHING`,
    [CHUNK_B_OLD_1, USER_B, DOC_B, VER_B_OLD, `[${makeVector(0.5).join(",")}]`]
  );
}

async function teardown(): Promise<void> {
  await pool.query(
    `DELETE FROM chunks WHERE id IN ($1, $2, $3, $4, $5)`,
    [CHUNK_A_CUR_1, CHUNK_A_CUR_2, CHUNK_A_OLD_1, CHUNK_B_CUR_1, CHUNK_B_OLD_1]
  );
  await pool.query(
    `DELETE FROM document_versions WHERE id IN ($1, $2, $3, $4)`,
    [VER_A_CURRENT, VER_A_OLD, VER_B_CURRENT, VER_B_OLD]
  );
  await pool.query(`DELETE FROM documents WHERE id IN ($1, $2)`, [DOC_A, DOC_B]);
  await pool.query(`DELETE FROM users WHERE id IN ($1, $2)`, [USER_A, USER_B]);
}

async function main(): Promise<void> {
  await setup();
  try {
    // ---- Test 1: User A never gets User B's chunks ----
    const resultA = await retrieve(USER_A, "apples oranges", {}, mockEmbedQuery);
    const idsA = resultA.chunks.map((c) => c.chunk.id);

    assert.ok(
      !idsA.includes(CHUNK_B_CUR_1),
      "User A must not retrieve User B's current-version chunk"
    );
    assert.ok(
      !idsA.includes(CHUNK_B_OLD_1),
      "User A must not retrieve User B's old-version chunk"
    );

    // ---- Test 2: User A never gets its own non-current version chunks ----
    assert.ok(
      !idsA.includes(CHUNK_A_OLD_1),
      "User A must not retrieve its own old-version chunk"
    );

    // ---- Test 3: User A gets its own current-version chunks ----
    assert.ok(
      idsA.includes(CHUNK_A_CUR_1) || idsA.includes(CHUNK_A_CUR_2),
      "User A should retrieve at least one of its own current-version chunks"
    );

    // ---- Test 4: User B never gets User A's chunks ----
    const resultB = await retrieve(USER_B, "grapes kiwi", {}, mockEmbedQuery);
    const idsB = resultB.chunks.map((c) => c.chunk.id);

    assert.ok(
      !idsB.includes(CHUNK_A_CUR_1),
      "User B must not retrieve User A's current-version chunk"
    );
    assert.ok(
      !idsB.includes(CHUNK_A_CUR_2),
      "User B must not retrieve User A's other current-version chunk"
    );
    assert.ok(
      !idsB.includes(CHUNK_A_OLD_1),
      "User B must not retrieve User A's old-version chunk"
    );

    // ---- Test 5: User B never gets its own non-current version chunks ----
    assert.ok(
      !idsB.includes(CHUNK_B_OLD_1),
      "User B must not retrieve its own old-version chunk"
    );

    // ---- Test 6: User B gets its own current-version chunks ----
    assert.ok(
      idsB.includes(CHUNK_B_CUR_1),
      "User B should retrieve its own current-version chunk"
    );

    // ---- Test 7: documentIds scoping excludes other documents ----
    const resultScoped = await retrieve(
      USER_A,
      "apples",
      { documentIds: [DOC_A] },
      mockEmbedQuery
    );
    const scopedIds = resultScoped.chunks.map((c) => c.chunk.id);
    assert.ok(
      !scopedIds.includes(CHUNK_B_CUR_1),
      "Scoped retrieval must not include chunks from other documents"
    );

    // ---- Test 8: lowConfidence is a boolean ----
    assert.ok(
      typeof resultA.lowConfidence === "boolean",
      "lowConfidence should be a boolean"
    );

    // ---- Test 9: Empty query returns empty results with lowConfidence ----
    const resultEmpty = await retrieve(USER_A, "   ", {}, mockEmbedQuery);
    assert.ok(
      resultEmpty.chunks.length === 0,
      "Empty query should return no chunks"
    );
    assert.ok(
      resultEmpty.lowConfidence === true,
      "Empty query should have lowConfidence=true"
    );

    console.log("All retrieval isolation tests passed!");
  } finally {
    await teardown();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Retrieval test failed:", err);
  process.exit(1);
});