"use client";
/**
 * A tiny, safe markdown renderer for agent bubbles: **bold**, *italic*, `code`, [links](https://…),
 * "- " / "1. " lists, and line breaks. It builds React elements (never innerHTML), so any HTML in the
 * text shows up as plain text.
 */
import { Fragment, type ReactNode } from "react";

const INLINE = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;

function safeHref(href: string): string | null {
  if (/^https?:\/\//i.test(href)) return href;
  if (/^\/(?!\/)/.test(href)) return href;
  return null;
}

export function inline(text: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${n++}`;
    if (tok.startsWith("**") || tok.startsWith("__")) out.push(<strong key={k} className="font-semibold">{inline(tok.slice(2, -2), k)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={k} className="rounded bg-surface-2 px-1 py-px font-mono text-[0.9em]">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      const href = mm ? safeHref(mm[2]) : null;
      out.push(
        href ? (
          <a key={k} href={href} className="underline underline-offset-2" target={href.startsWith("/") ? undefined : "_blank"} rel="noreferrer noopener">
            {mm![1]}
          </a>
        ) : (
          (mm?.[1] ?? tok)
        ),
      );
    } else out.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

function blocks(src: string): Block[] {
  const out: Block[] = [];
  for (const raw of src.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    const prev = out[out.length - 1];
    if (ul || ol) {
      const kind = ul ? "ul" : "ol";
      const item = (ul ?? ol)![1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (!line.trim()) {
      if (prev && !(prev.kind === "p" && prev.lines.length === 0)) out.push({ kind: "p", lines: [] });
    } else {
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      const text = heading ? `**${heading[1]}**` : line;
      if (prev && prev.kind === "p") prev.lines.push(text);
      else out.push({ kind: "p", lines: [text] });
    }
  }
  return out.filter((b) => (b.kind === "p" ? b.lines.length > 0 : b.items.length > 0));
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const bs = blocks(text);
  return (
    <div className={className} data-markdown>
      {bs.map((b, i) =>
        b.kind === "p" ? (
          <p key={i} className={i > 0 ? "mt-2" : undefined}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l, `${i}-${j}`)}
              </Fragment>
            ))}
          </p>
        ) : b.kind === "ul" ? (
          <ul key={i} className={`${i > 0 ? "mt-2" : ""} flex list-disc flex-col gap-1 pl-5 marker:text-muted`}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it, `${i}-${j}`)}</li>
            ))}
          </ul>
        ) : (
          <ol key={i} className={`${i > 0 ? "mt-2" : ""} flex list-decimal flex-col gap-1 pl-5 marker:text-muted`}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it, `${i}-${j}`)}</li>
            ))}
          </ol>
        ),
      )}
    </div>
  );
}
