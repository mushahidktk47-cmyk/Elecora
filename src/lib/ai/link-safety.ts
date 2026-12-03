/**
 * Server-side link safety for Copilot answers (P3).
 *
 * The model ignored the real `/calculators/[slug]` and
 * `/learn/[slug]` links the tools return and wrote
 * `https://elecora.com/calculator/ohms-law` from memory instead.
 * Two layers stop that:
 * 1. A prompt rule (src/lib/ai/prompts/modes.ts) telling the model
 *    never to write a URL itself.
 * 2. This module — the enforcement that does not depend on the
 *    model cooperating. `sanitizeMessageLinks` runs on the server
 *    in the /api/copilot route, AFTER the provider turn (so after
 *    the budget reserve/reconcile) and BEFORE the answer is stored
 *    or returned. It only rewrites the answer TEXT; the stored
 *    tool calls are untouched, so the verified-calculation badges
 *    (derived from toolCalls, never from text) are unaffected.
 *
 * Rules:
 * - An internal path is allowed only if it is a real registered
 *   App Router route (static list below, or a dynamic route whose
 *   slug exists in the real registry / Learn topics). Anything
 *   else is dropped to its plain link text.
 * - A full web address on Elecora's own domains (elecora.com,
 *   elecora.vercel.app) is a fabricated link: the tools only ever
 *   return site paths, never absolute URLs. Dropped the same way.
 * - Genuine external links (for example wikipedia.org) are left
 *   alone; the renderer marks them as external links.
 * - Unsafe schemes (javascript:, data:, vbscript:) are dropped.
 * - URLs inside fenced code blocks and inline `code` spans are
 *   never touched — they are examples, not links.
 *
 * The same allowlist is used by the message renderer
 * (src/components/copilot/chat-message-content.tsx) as a second
 * layer, so a bad link is never clickable even if it somehow
 * reaches stored text.
 */

import { calculatorRegistry } from "@/calculations/registry";
import { learnTopics } from "@/content/learn/topics";
import { transformOutsideCode } from "@/lib/text/code-spans";

/** Full web addresses on these hosts are fabricated Elecora links. */
export const OWN_HOSTS = new Set(["elecora.com", "www.elecora.com", "elecora.vercel.app"]);

/**
 * Real Elecora page routes, from the App Router structure
 * (src/app). /api/* and /auth/* are deliberately absent: they are
 * not pages a student should be linked to. /quizzes/[slug] is
 * absent too — that directory holds only a .gitkeep; quiz links
 * go to /learn/[slug]/practice.
 */
const STATIC_ROUTES = new Set([
  "/",
  "/dashboard",
  "/calculators",
  "/learn",
  "/quizzes",
  "/saved",
  "/blocks",
  "/student",
  "/workspace",
  "/tutor",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
]);

const CALCULATOR_SLUGS = new Set(calculatorRegistry.map((c) => c.slug));
const LEARN_SLUGS = new Set(learnTopics.map((t) => t.slug));

function stripQueryAndFragment(path: string): string {
  const cut = path.split(/[?#]/, 1)[0];
  return cut.length > 1 ? cut.replace(/\/+$/, "") : cut;
}

/**
 * True when `path` is a real Elecora page route. Query strings
 * and fragments are ignored; a trailing slash is ignored.
 */
export function isAllowedInternalPath(path: string): boolean {
  if (typeof path !== "string" || path === "") return false;
  const clean = stripQueryAndFragment(path);
  if (STATIC_ROUTES.has(clean)) return true;
  const segments = clean.split("/").filter(Boolean);
  if (segments.length === 2 && segments[0] === "calculators") {
    return CALCULATOR_SLUGS.has(segments[1]);
  }
  if (segments.length === 2 && segments[0] === "learn") {
    return LEARN_SLUGS.has(segments[1]);
  }
  if (segments.length === 3 && segments[0] === "learn" && segments[2] === "practice") {
    return LEARN_SLUGS.has(segments[1]);
  }
  // /saved/[id] and /blocks/[id] take an opaque id — the page
  // itself 404s for an unknown id, as it does today.
  if (segments.length === 2 && (segments[0] === "saved" || segments[0] === "blocks")) {
    return segments[1].length > 0;
  }
  return false;
}

export type LinkKind =
  | "allowed-internal"
  | "dropped-internal"
  | "own-domain"
  | "external"
  | "unsafe";

/** Classify a link target the way the sanitizer and renderer do. */
export function classifyLink(href: string): LinkKind {
  if (typeof href !== "string" || href === "") return "unsafe";
  if (href.startsWith("#")) return "allowed-internal";
  if (href.startsWith("/")) {
    return isAllowedInternalPath(href) ? "allowed-internal" : "dropped-internal";
  }
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    // A relative path without a leading slash would resolve
    // against the current page (/tutor/...) and break.
    return "dropped-internal";
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme === "http:" || scheme === "https:") {
    return OWN_HOSTS.has(url.hostname.toLowerCase()) ? "own-domain" : "external";
  }
  if (scheme === "mailto:") return "external";
  return "unsafe";
}

// [text](url) — the optional title in quotes is part of the match.
// The URL allows one level of balanced parentheses, so a
// javascript:alert(1) link is matched whole instead of leaving a
// stray ")" behind.
const MARKDOWN_LINK_RE = /\[([^\]]*)\]\(((?:[^()\s]|\([^()]*\))+)(?:\s+"[^"]*")?\)/g;
const AUTOLINK_RE = /<https?:\/\/[^<>\s]+>/g;
const BARE_URL_RE = /https?:\/\/[^\s<>\])]+/g;

/** Replace one markdown link: keep it, or drop it to its text. */
function sanitizeMarkdownLink(match: string, text: string, url: string): string {
  const kind = classifyLink(url);
  if (kind === "allowed-internal" || kind === "external") return match;
  return text;
}

/** Remove a bare or autolinked URL that must not survive. */
function sanitizeBareUrl(match: string): string {
  const url = match.startsWith("<") ? match.slice(1, -1) : match;
  const kind = classifyLink(url);
  if (kind === "allowed-internal" || kind === "external") return match;
  return "";
}

function sanitizePlainText(text: string): string {
  return text
    .replace(MARKDOWN_LINK_RE, sanitizeMarkdownLink)
    .replace(AUTOLINK_RE, sanitizeBareUrl)
    .replace(BARE_URL_RE, sanitizeBareUrl);
}

/**
 * Drop every fabricated or unsafe link in an assistant reply.
 * Markdown links become their plain text; bare fabricated URLs
 * are removed. Allowed internal links and genuine external links
 * pass through unchanged, and a message with no links is returned
 * unchanged. Code blocks and inline code are never touched.
 *
 * Never blanks a reply: if the whole message was dropped links,
 * the original is returned — the renderer is the second layer and
 * shows it as non-clickable text.
 */
export function sanitizeMessageLinks(content: string): string {
  if (typeof content !== "string" || content === "") return content;
  const sanitized = transformOutsideCode(content, sanitizePlainText);
  return sanitized.trim() === "" ? content : sanitized;
}
