/**
 * Chat message rendering for the AI Tutor (P1, post-Groq polish).
 *
 * Assistant replies are stored as plain text (no data change) and
 * rendered here as Markdown + maths. The model writes Markdown
 * (**bold**, numbered steps, tables, code blocks) and LaTeX in all
 * four delimiter forms — $...$, $$...$$, \[...\] and \(...\) —
 * and all four are rendered. User messages are NOT rendered with
 * this component: a student's own text (for example "$5") must
 * never be re-interpreted as maths.
 *
 * Security: react-markdown renders NO raw HTML by default (there
 * is deliberately no rehype-raw), so a `<script>` or
 * `<img onerror>` in a reply is shown as harmless text, never as
 * an element. Links go through the same allowlist as the
 * server-side check (src/lib/ai/link-safety.ts): real Elecora
 * routes stay links, fabricated or unsafe links become plain
 * text, and genuine external links open in a new tab with
 * rel="noopener noreferrer".
 *
 * KaTeX CSS is imported here so the equation fonts and layout
 * ship with the Tutor page that uses this component.
 */

import "katex/dist/katex.min.css";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { classifyLink } from "@/lib/ai/link-safety";
import { transformOutsideCodeSegments } from "@/lib/text/code-spans";
import { cn } from "@/lib/utils";

/**
 * Convert the LaTeX delimiters the model actually writes into the
 * two forms remark-math understands: \[...\] becomes $$...$$
 * (block maths) and \(...\) becomes $...$ (inline maths). Text
 * inside fenced code blocks and inline `code` spans is left
 * untouched. A `\[n\]` that is not maths (for example a reference
 * marker) would be converted too — the model does not write those,
 * and the trade-off is documented, not hidden.
 *
 * The conversion is segment-based, not line-based: the model
 * writes display maths as \[ on its own line, the formula on the
 * next line, and \] on its own line, and a per-line transform
 * never sees both delimiters at once (proven live 3 Dec 2026 —
 * two display formulas showed as raw LaTeX for exactly this
 * reason). Single-line forms still convert as before.
 */
export function normalizeMathDelimiters(content: string): string {
  // [\s\S] instead of the /s flag: the project's tsconfig targets
  // below ES2018, where /s is a type error.
  return transformOutsideCodeSegments(content, (text) =>
    text
      .replace(/\\\[([\s\S]+?)\\\]/g, (_match, body: string) => `$$${body}$$`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_match, body: string) => `$${body}$`)
  );
}

function MessageLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href) return <>{children}</>;
  const kind = classifyLink(href);
  if (kind === "allowed-internal") {
    return (
      <a href={href} className="font-medium text-primary underline decoration-primary/50 underline-offset-2 hover:decoration-primary">
        {children}
      </a>
    );
  }
  if (kind === "external") {
    if (href.startsWith("mailto:")) {
      return (
        <a href={href} className="font-medium text-primary underline decoration-primary/50 underline-offset-2 hover:decoration-primary">
          {children}
        </a>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline decoration-primary/50 underline-offset-2 hover:decoration-primary"
      >
        {children}
      </a>
    );
  }
  // Fabricated, unknown, or unsafe link: plain text, never clickable.
  return <>{children}</>;
}

export function ChatMessageContent({ content }: { content: string }) {
  return (
    <div
      className={cn(
        "min-w-0 break-words text-sm leading-relaxed",
        // Long equations scroll horizontally instead of breaking mobile layout.
        "[&_.katex-display]:my-2 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden",
        "[&_.katex]:text-[1em]"
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: MessageLink,
          h1: ({ children }) => <h1 className="mb-2 mt-3 text-base font-semibold first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mb-2 mt-3 text-base font-semibold first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mb-1 mt-2 text-sm font-semibold first:mt-0">{children}</h3>,
          p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="my-2 list-disc pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="my-2 list-decimal pl-5">{children}</ol>,
          li: ({ children }) => <li className="my-0.5">{children}</li>,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto">
              <table className="w-full border-collapse text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-border bg-background px-2 py-1 text-left font-semibold">{children}</th>
          ),
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
          pre: ({ children }) => (
            <pre className="my-2 overflow-x-auto rounded-md bg-background p-3 text-xs leading-relaxed">{children}</pre>
          ),
          code: ({ children }) => (
            <code className="rounded bg-background px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
          ),
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          hr: () => <hr className="my-3 border-border" />,
        }}
      >
        {normalizeMathDelimiters(content)}
      </ReactMarkdown>
    </div>
  );
}
