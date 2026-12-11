"use client";

import React from "react";
import { CitationChip } from "./citation-chip";

interface MarkdownRendererProps {
  text: string;
  citationNumbers?: Set<number>;
  onCitationSelect?: (n: number) => void;
}

export function MarkdownRenderer({
  text,
  citationNumbers,
  onCitationSelect,
}: MarkdownRendererProps) {
  const blocks = splitBlocks(text);

  return (
    <div className="max-w-none text-sm leading-relaxed space-y-2">
      {blocks.map((block, i) => {
        if (block.type === "table") {
          return (
            <div key={i} className="overflow-x-auto my-3">
              <table className="border-collapse border border-slate-700 text-sm">
                <thead>
                  <tr>
                    {block.headers.map((h, j) => (
                      <th
                        key={j}
                        className="border border-slate-700 bg-slate-800/50 px-2 py-1 text-left text-slate-200 font-medium"
                      >
                        {renderInline(h, citationNumbers, onCitationSelect)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, j) => (
                    <tr key={j}>
                      {row.map((cell, k) => (
                        <td
                          key={k}
                          className="border border-slate-700 bg-slate-900/40 px-2 py-1 text-slate-300"
                        >
                          {renderInline(cell, citationNumbers, onCitationSelect)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === "heading") {
          const Tag =
            block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3";
          return (
            <Tag
              key={i}
              className={`my-2 text-slate-100 font-semibold ${
                block.level === 1
                  ? "text-xl"
                  : block.level === 2
                    ? "text-lg"
                    : "text-base"
              }`}
            >
              {renderInline(block.text, citationNumbers, onCitationSelect)}
            </Tag>
          );
        }

        return (
          <p key={i} className="text-slate-200 whitespace-pre-wrap">
            {renderInline(block.text, citationNumbers, onCitationSelect)}
          </p>
        );
      })}
    </div>
  );
}

type Block =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: number; text: string }
  | { type: "table"; headers: string[]; rows: string[][] };

function splitBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (line.trim() === "") {
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i++;
      continue;
    }

    if (line.trim().startsWith("|")) {
      const headers = line
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      const rows: string[][] = [];
      i++;

      if (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        const nextLine = (lines[i] ?? "").trim();
        if (/^\|[\s:-]+\|/.test(nextLine)) {
          i++;
        }
      }

      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        const cells = (lines[i] ?? "")
          .split("|")
          .map((c) => c.trim())
          .filter(Boolean);
        rows.push(cells);
        i++;
      }

      blocks.push({ type: "table", headers, rows });
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !(lines[i] ?? "").startsWith("#") &&
      !(lines[i] ?? "").trim().startsWith("|")
    ) {
      paraLines.push(lines[i] ?? "");
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join("\n") });
    }
  }

  return blocks;
}

function isSafeHref(href: string): boolean {
  return (
    href.startsWith("https://") ||
    href.startsWith("http://") ||
    href.startsWith("/")
  );
}

function renderInline(
  text: string,
  citationNumbers?: Set<number>,
  onCitationSelect?: (n: number) => void
): React.ReactNode {
  const tokenRegex =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\[\d+\])/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="bg-slate-800 px-1 py-0.5 rounded text-emerald-300 text-xs"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("[") && token.includes("](")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && linkMatch[1] && linkMatch[2] && isSafeHref(linkMatch[2])) {
        nodes.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-emerald-400 hover:underline"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      const citMatch = token.match(/^\[(\d+)\]$/);
      if (citMatch && citMatch[1] && onCitationSelect) {
        const n = Number(citMatch[1]);
        if (!citationNumbers || citationNumbers.has(n)) {
          nodes.push(
            <CitationChip key={key++} n={n} onSelect={onCitationSelect} />
          );
        } else {
          nodes.push(token);
        }
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}
