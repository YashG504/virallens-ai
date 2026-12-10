import type { ChunkContentType } from "@docchat/shared";
import type { ChunkDraft, ParsedPage } from "./types.js";

const TARGET_CHUNK_TOKENS = 650;
const MIN_HEADING_BREAK_TOKENS = 300;
const MAX_CHUNK_TOKENS = 800;
const OVERLAP_TOKENS = 80;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

interface RawBlock {
  kind: ChunkContentType;
  text: string;
  lines?: string[];
  page: number | null;
  heading: string | null;
  isHeadingStart: boolean;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
const TABLE_SEPARATOR_RE =
  /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.includes("|", 1);
}

function extractBlocks(pages: ParsedPage[]): RawBlock[] {
  const blocks: RawBlock[] = [];
  let currentHeading: string | null = null;

  for (const pageEntry of pages) {
    const lines = pageEntry.markdown.replace(/\r\n?/g, "\n").split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();

      if (trimmed.length === 0) {
        i += 1;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith("```")) {
        const fenceLines = [line];
        i += 1;
        while (i < lines.length) {
          const inner = lines[i] ?? "";
          fenceLines.push(inner);
          i += 1;
          if (inner.trim().startsWith("```")) {
            break;
          }
        }
        blocks.push({
          kind: "text",
          text: fenceLines.join("\n").trim(),
          page: pageEntry.page,
          heading: currentHeading,
          isHeadingStart: false,
        });
        continue;
      }

      // Markdown heading
      const headingMatch = HEADING_RE.exec(trimmed);
      if (headingMatch?.[2]) {
        currentHeading = headingMatch[2].trim();
        blocks.push({
          kind: "text",
          text: trimmed,
          page: pageEntry.page,
          heading: currentHeading,
          isHeadingStart: true,
        });
        i += 1;
        continue;
      }

      // Markdown table (header row + separator row + body rows)
      const nextLine = lines[i + 1] ?? "";
      if (isTableRowLine(line) && TABLE_SEPARATOR_RE.test(nextLine.trim())) {
        const tableLines = [trimmed, nextLine.trim()];
        i += 2;
        while (i < lines.length) {
          const rowLine = (lines[i] ?? "").trim();
          if (!isTableRowLine(rowLine)) {
            break;
          }
          tableLines.push(rowLine);
          i += 1;
        }
        blocks.push({
          kind: "table",
          text: tableLines.join("\n"),
          lines: tableLines,
          page: pageEntry.page,
          heading: currentHeading,
          isHeadingStart: false,
        });
        continue;
      }

      // Regular paragraph / list block
      const paraLines: string[] = [];
      while (i < lines.length) {
        const pLine = lines[i] ?? "";
        const pTrimmed = pLine.trim();
        if (pTrimmed.length === 0) {
          break;
        }
        if (pTrimmed.startsWith("```") || HEADING_RE.test(pTrimmed)) {
          break;
        }
        const peekNext = lines[i + 1] ?? "";
        if (
          isTableRowLine(pLine) &&
          TABLE_SEPARATOR_RE.test(peekNext.trim())
        ) {
          break;
        }
        paraLines.push(pLine);
        i += 1;
      }

      const paraText = paraLines.join("\n").trim();
      if (paraText.length > 0) {
        blocks.push({
          kind: "text",
          text: paraText,
          page: pageEntry.page,
          heading: currentHeading,
          isHeadingStart: false,
        });
      }
    }
  }

  return blocks;
}

function splitOversizedTextBlock(block: RawBlock): RawBlock[] {
  if (estimateTokens(block.text) <= MAX_CHUNK_TOKENS) {
    return [block];
  }

  const maxChars = TARGET_CHUNK_TOKENS * 4;
  const sentences = block.text.match(/[^.!?\n]+[.!?\n]*/g) ?? [block.text];
  const pieces: RawBlock[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (
      current.length > 0 &&
      current.length + sentence.length > maxChars
    ) {
      pieces.push({
        ...block,
        text: current.trim(),
        isHeadingStart: pieces.length === 0 ? block.isHeadingStart : false,
      });
      current = sentence;
    } else if (sentence.length > maxChars) {
      if (current.trim().length > 0) {
        pieces.push({
          ...block,
          text: current.trim(),
          isHeadingStart: pieces.length === 0 ? block.isHeadingStart : false,
        });
        current = "";
      }
      for (let pos = 0; pos < sentence.length; pos += maxChars) {
        pieces.push({
          ...block,
          text: sentence.slice(pos, pos + maxChars).trim(),
          isHeadingStart: pieces.length === 0 ? block.isHeadingStart : false,
        });
      }
    } else {
      current += sentence;
    }
  }

  if (current.trim().length > 0) {
    pieces.push({
      ...block,
      text: current.trim(),
      isHeadingStart: pieces.length === 0 ? block.isHeadingStart : false,
    });
  }

  return pieces;
}

function computePageRange(
  items: Array<{ page: number | null }>
): { pageStart: number | null; pageEnd: number | null } {
  let minPage: number | null = null;
  let maxPage: number | null = null;

  for (const item of items) {
    if (item.page === null) {
      continue;
    }
    if (minPage === null || item.page < minPage) {
      minPage = item.page;
    }
    if (maxPage === null || item.page > maxPage) {
      maxPage = item.page;
    }
  }

  return { pageStart: minPage, pageEnd: maxPage };
}

function buildEmbeddingText(
  documentTitle: string,
  heading: string | null,
  content: string
): string {
  const prefixLines = [`Document: ${documentTitle}`];
  if (heading) {
    prefixLines.push(`Heading: ${heading}`);
  }
  return `${prefixLines.join("\n")}\n\n${content}`;
}

function extractOverlapTail(text: string): string {
  const maxChars = OVERLAP_TOKENS * 4;
  if (text.length <= maxChars) {
    return text;
  }
  const slice = text.slice(text.length - maxChars);
  const firstBoundary = slice.search(/\s+/);
  if (firstBoundary > 0 && firstBoundary < slice.length - 1) {
    return slice.slice(firstBoundary).trim();
  }
  return slice.trim();
}

function splitLargeTable(tableLines: string[]): string[] {
  const full = tableLines.join("\n");
  if (estimateTokens(full) <= MAX_CHUNK_TOKENS || tableLines.length <= 3) {
    return [full];
  }

  const headerRow = tableLines[0] ?? "";
  const separatorRow = tableLines[1] ?? "";
  const headerBlock = `${headerRow}\n${separatorRow}`;
  const headerTokens = estimateTokens(headerBlock);
  const pieces: string[] = [];

  let currentRows: string[] = [];
  let currentTokens = headerTokens;

  for (let i = 2; i < tableLines.length; i += 1) {
    const row = tableLines[i] ?? "";
    const rowTokens = estimateTokens(`\n${row}`);

    if (
      currentRows.length > 0 &&
      currentTokens + rowTokens > MAX_CHUNK_TOKENS
    ) {
      pieces.push([headerRow, separatorRow, ...currentRows].join("\n"));
      currentRows = [row];
      currentTokens = headerTokens + rowTokens;
    } else {
      currentRows.push(row);
      currentTokens += rowTokens;
    }
  }

  if (currentRows.length > 0) {
    pieces.push([headerRow, separatorRow, ...currentRows].join("\n"));
  }

  return pieces;
}

export function chunkDocument(
  pages: ParsedPage[],
  documentTitle: string
): ChunkDraft[] {
  const rawBlocks = extractBlocks(pages).flatMap((block) =>
    block.kind === "text" ? splitOversizedTextBlock(block) : [block]
  );

  const chunks: ChunkDraft[] = [];
  let bufferBlocks: RawBlock[] = [];
  let bufferTokens = 0;

  const pushChunk = (
    content: string,
    contentType: ChunkContentType,
    heading: string | null,
    pageStart: number | null,
    pageEnd: number | null
  ): void => {
    const trimmed = content.trim();
    if (trimmed.length === 0) {
      return;
    }
    chunks.push({
      chunkIndex: chunks.length,
      pageStart,
      pageEnd,
      heading,
      content: trimmed,
      contentType,
      estimatedTokens: estimateTokens(trimmed),
      embeddingText: buildEmbeddingText(documentTitle, heading, trimmed),
    });
  };

  const flushTextBuffer = (carryOverlap: boolean): void => {
    if (bufferBlocks.length === 0) {
      return;
    }

    const combined = bufferBlocks.map((b) => b.text).join("\n\n");
    const { pageStart, pageEnd } = computePageRange(bufferBlocks);

    // Prefer the most recent heading inside the chunk or first non-null heading.
    let chunkHeading: string | null = null;
    for (const b of bufferBlocks) {
      if (b.heading) {
        chunkHeading = b.heading;
      }
    }

    const lastBlock = bufferBlocks[bufferBlocks.length - 1];
    pushChunk(combined, "text", chunkHeading, pageStart, pageEnd);

    if (carryOverlap && lastBlock) {
      const overlapText = extractOverlapTail(combined);
      if (overlapText.length > 0) {
        const overlapBlock: RawBlock = {
          kind: "text",
          text: overlapText,
          page: lastBlock.page,
          heading: lastBlock.heading,
          isHeadingStart: false,
        };
        bufferBlocks = [overlapBlock];
        bufferTokens = estimateTokens(overlapText);
        return;
      }
    }

    bufferBlocks = [];
    bufferTokens = 0;
  };

  for (const block of rawBlocks) {
    if (block.kind === "table") {
      // Avoid emitting a tiny standalone heading-only chunk right before a table;
      // the heading is already preserved in chunk.heading and embeddingText.
      const onlyHeadingsInBuffer =
        bufferBlocks.length > 0 && bufferBlocks.every((b) => b.isHeadingStart);
      if (onlyHeadingsInBuffer) {
        bufferBlocks = [];
        bufferTokens = 0;
      } else {
        flushTextBuffer(false);
      }

      const tableLines = block.lines ?? block.text.split("\n");
      const tablePieces = splitLargeTable(tableLines);
      for (const piece of tablePieces) {
        pushChunk(piece, "table", block.heading, block.page, block.page);
      }
      continue;
    }

    const blockTokens = estimateTokens(block.text);
    const shouldBreakOnHeading =
      block.isHeadingStart && bufferTokens >= MIN_HEADING_BREAK_TOKENS;
    const wouldExceedTarget =
      bufferBlocks.length > 0 &&
      bufferTokens + blockTokens > TARGET_CHUNK_TOKENS;

    if (shouldBreakOnHeading || wouldExceedTarget) {
      flushTextBuffer(!block.isHeadingStart);
    }

    bufferBlocks.push(block);
    bufferTokens += blockTokens;
  }

  flushTextBuffer(false);
  return chunks;
}
