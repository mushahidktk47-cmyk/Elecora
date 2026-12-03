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
 *
 * NOTE: the transform sees one LINE at a time here. A construct
 * that spans lines — the model writes display maths as \[ on its
 * own line, the formula on the next line, and \] on its own line —
 * is NOT rewritten by this function. Use
 * `transformOutsideCodeSegments` for transforms that must see
 * whole multi-line runs (maths delimiters).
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

/**
 * Like `transformOutsideCode`, but the transform sees whole runs
 * of consecutive non-code lines at once, so a construct spanning
 * lines is rewritten as one unit. Inline `code` spans are
 * protected with NUL placeholders (they never span lines) and
 * restored after the transform; fenced blocks are skipped whole.
 * The placeholders contain no backslash or bracket, so no maths
 * or link pattern can match inside them.
 */
export function transformOutsideCodeSegments(
  content: string,
  transform: (text: string) => string
): string {
  if (content === "") return content;
  const lines = content.split("\n");
  const out: string[] = [];
  let segment: string[] = [];
  let inFence = false;
  let fenceMarker = "";
  const flush = () => {
    if (segment.length === 0) return;
    const placeholders: string[] = [];
    const guarded = segment.map((line) =>
      splitInlineCode(line)
        .map((part) => {
          if (!part.isCode) return part.text;
          const id = placeholders.length;
          placeholders.push(part.text);
          return `\u0000${id}\u0000`;
        })
        .join("")
    );
    const transformed = transform(guarded.join("\n"));
    out.push(
      transformed.replace(/\u0000(\d+)\u0000/g, (_match, id: string) => placeholders[Number(id)])
    );
    segment = [];
  };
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
      flush();
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    segment.push(line);
  }
  flush();
  return out.join("\n");
}
