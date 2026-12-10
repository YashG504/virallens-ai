import mammoth from "mammoth";
import TurndownService from "turndown";
import { IngestionUserError, type ParsedDocument } from "../types.js";

interface DomNodeLike {
  nodeName?: string;
  textContent?: string | null;
  childNodes?: ArrayLike<DomNodeLike>;
}

function collectElementsByTag(
  root: DomNodeLike,
  tagName: string,
  out: DomNodeLike[] = []
): DomNodeLike[] {
  const children = root.childNodes;
  if (!children) {
    return out;
  }

  const target = tagName.toUpperCase();
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child) {
      continue;
    }
    if ((child.nodeName ?? "").toUpperCase() === target) {
      out.push(child);
    }
    collectElementsByTag(child, tagName, out);
  }
  return out;
}

function collectDirectCellNodes(trNode: DomNodeLike): DomNodeLike[] {
  const cells: DomNodeLike[] = [];
  const children = trNode.childNodes;
  if (!children) {
    return cells;
  }

  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child) {
      continue;
    }
    const name = (child.nodeName ?? "").toUpperCase();
    if (name === "TH" || name === "TD") {
      cells.push(child);
    }
  }
  return cells;
}

function formatTableCell(turndown: TurndownService, cellNode: DomNodeLike): string {
  // Turndown accepts Domino DOM elements at runtime.
  const rawMd = turndown.turndown(cellNode as unknown as TurndownService.Node);
  return rawMd
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function buildTurndownService(): TurndownService {
  const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
  });

  turndown.addRule("gfmTable", {
    filter: "table",
    replacement(_content, node) {
      const tableNode = node as unknown as DomNodeLike;
      const rowNodes = collectElementsByTag(tableNode, "tr");
      if (rowNodes.length === 0) {
        return "";
      }

      const matrix: string[][] = [];
      for (const rowNode of rowNodes) {
        const cellNodes = collectDirectCellNodes(rowNode);
        if (cellNodes.length === 0) {
          continue;
        }
        matrix.push(cellNodes.map((cell) => formatTableCell(turndown, cell)));
      }

      if (matrix.length === 0) {
        return "";
      }

      const colCount = Math.max(...matrix.map((row) => row.length));
      if (colCount === 0) {
        return "";
      }

      const padRow = (row: string[]): string[] => {
        const padded = [...row];
        while (padded.length < colCount) {
          padded.push("");
        }
        return padded;
      };

      const header = padRow(matrix[0] ?? []);
      const separator = Array.from({ length: colCount }, () => "---");
      const lines = [
        `| ${header.join(" | ")} |`,
        `| ${separator.join(" | ")} |`,
      ];

      for (let i = 1; i < matrix.length; i += 1) {
        const row = padRow(matrix[i] ?? []);
        lines.push(`| ${row.join(" | ")} |`);
      }

      return `\n\n${lines.join("\n")}\n\n`;
    },
  });

  return turndown;
}

export async function parseDocx(buffer: Buffer): Promise<ParsedDocument> {
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer });
    html = result.value;
  } catch {
    throw new IngestionUserError(
      "Could not read DOCX file. It may be corrupted or unsupported."
    );
  }

  const turndown = buildTurndownService();
  const markdown = turndown.turndown(html).trim();

  return {
    pages: [{ page: null, markdown }],
    pageCount: null,
  };
}
