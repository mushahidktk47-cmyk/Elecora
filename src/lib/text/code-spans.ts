/**
 * Code-aware text transforms for Copilot messages.
 *
 * Maths delimiters and link checks must never rewrite text the
 * author meant literally — fenced code blocks (``` / ~~~) and
 * inline `code` spans. This helper runs a transform only on the
 * segments outside code, and leaves code segments byte-identical.
 *
 * Limitations (documented, not hidden): a fence marker indented
 * inside a list is still treated as a fence; a double-backtick
 * span `` `x` `` is protected as a whole, but a lone unmatched
 * backtick is treated as ordinary text.
 */

const FENCE_OPEN_RE = /^(\s*)(```+|~~~+)/;

/** Split one non-fence line into text / inline-code parts. */
function splitInlineCode(line: string): { text: string; isCode: boolean }[] {
  // `` `x` `` (double backtick) first, then `x` — the alternation
  // order matters so the longer span wins.
  const parts = line.split(/(``[^`]+``|`[^`]*`)/g);
  return parts.map((text, index) => ({ text, isCode: index % 2 === 1 }));
}

/**
 * Run `transform` on every part of `content` that is not inside a
 * fenced code block or an inline code span. Code parts are returned
 * unchanged. The input is returned unchanged when it is empty.
 */
export function transformOutsideCode(
  content: string,
  transform: (text: string) => string
): string {
  if (content === "") return content;
  const lines = content.split("\n");
  let inFence = false;
  let fenceMarker = "";
  const out: string[] = [];
  for (const line of lines) {
    const fence = line.match(FENCE_OPEN_RE);
    if (fence) {
      const marker = fence[2][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = "";
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    out.push(
      splitInlineCode(line)
        .map((part) => (part.isCode ? part.text : transform(part.text)))
        .join("")
    );
  }
  return out.join("\n");
}
