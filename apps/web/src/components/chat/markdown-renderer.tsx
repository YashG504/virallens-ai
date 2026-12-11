"use client";

import React from "react";

interface MarkdownRendererProps {
  text: string;
}

export function MarkdownRenderer({ text }: MarkdownRendererProps) {
  const blocks = splitBlocks(text);

  return (
    <div className="prose prose-invert sm:prose-lg max-w-none text-sm leading-relaxed">
      {blocks.map((block, i) => {
        if (block.type === "table") {
          return (
            <div key={i} className="overflow-x-auto my-4">
              <table className="border-collapse border border-slate-700 text-sm">
                <thead>
                  <tr>
                    {block.headers.map((h, j) => (
                      <th
                        key={j}
                        className="border border-slate-700 bg-slate-800/50 px-2 py-1 text-left text-slate-200 font-medium"
                      >
                        {h}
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
                          {renderInline(cell)}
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
          const level = block.level;
          const Tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
          return (
            <Tag
              key={i}
              className={`my-3 text-slate-200 font-semibold ${
                level === 1 ? "text-2xl" : level === 2 ? "text-xl" : "text-lg"
              }`}
            >
              {renderInline(block.text)}
            </Tag>
          );
        }

        return (
          <p key={i} className="my-2 text-slate-300">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}

interface Block {
  type: "paragraph" | "heading" | "table";
  text?: string;
  level?: number;
  headers?: string[];
  rows?: string[][];
}

function splitBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i++;
      continue;
    }

    // Table
    if (line.trim().startsWith("|")) {
      const headers: string[] = [];
      const rows: string[][] = [];

      // Header row
      const headerCells = line.split("|").map((c) => c.trim()).filter(Boolean);
      headers.push(...headerCells);

      i++;
      // Separator row
      if (i < lines.length && lines[i].trim().startsWith("|")) {
        i++;
      }

      // Body rows
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i]
          .split("|")
          .map((c) => c.trim())
          .filter(Boolean);
        rows.push(cells);
        i++;
      }

      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Paragraph (collect consecutive non-empty lines)
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !lines[i].startsWith("#") && !lines[i].trim().startsWith("|")) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join(" ") });
    }

    // Skip blank lines
    while (i < lines.length && lines[i].trim() === "") {
      i++;
    }
  }

  return blocks;
}

function renderInline(text: string): React.ReactNode {
  // Bold
  let result = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  // Italic
  result = result.replace(/\*(.+?)\*/g, "<em>$1</em>");
  // Inline code
  result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
  // Links [text](url)
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" className="text-emerald-400 hover:underline">$1</a>');

  // Parse as JSX by splitting on tags
  const parts = result.split(/(<[^>]+>)/);
  return parts.map((part, i) => {
    if (part.startsWith("<") && part.endsWith(">")) {
      // It's a tag - render as JSX
      if (part.startsWith("<strong>") && part.endsWith("</strong>")) {
        return <strong key={i}>{part.slice(8, -9)}</strong>;
      }
      if (part.startsWith("<em>") && part.endsWith("</em>")) {
        return <em key={i}>{part.slice(4, -5)}</em>;
      }
      if (part.startsWith("<code>") && part.endsWith("</code>")) {
        return <code key={i} className="bg-slate-800 px-1 py-0.5 rounded text-emerald-300 text-xs">{part.slice(6, -7)}</code>;
      }
      if (part.startsWith('<a ') || part.startsWith("<a ")) {
        const hrefMatch = part.match(/href="([^"]+)"/);
        const textMatch = part.match(/>(.+)</);
        return (
          <a
            key={i}
            href={hrefMatch?.[1] ?? "#"}
            className="text-emerald-400 hover:underline"
          >
            {textMatch?.[1] ?? ""}
          </a>
        );
      }
      return <span key={i}>{part}</span>;
    }
    return part;
  });
}