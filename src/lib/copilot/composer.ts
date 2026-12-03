/**
 * The Tutor's question composer (P4, post-Groq polish).
 *
 * The first-character-drop bug, 1 Dec 2026: "Two 6 Ω resistors"
 * was sent as "wo 6 Ω resistors" when the student clicked
 * "New chat" and typed in the same step. Root cause, proven by
 * reproducing the exact event order (see
 * src/components/copilot/__tests__/new-chat-race.test.ts):
 * `startNewConversation` awaited the server round-trip and only
 * THEN cleared the input box, so a character typed during the
 * wait was wiped by the late `setInput("")`. The fix is ordering,
 * not speed: clear the box synchronously BEFORE the await, and
 * never touch it after the await returns.
 *
 * The second half of the fix is here: the question sent is the
 * text currently in the box (the textarea's live DOM value), not
 * the React state snapshot, which can lag the box by one
 * keystroke when the student types fast and hits Enter. The state
 * value is only a fallback for when the textarea is not mounted.
 */

/** The question to send: the live box text wins over stale state. */
export function questionAtSendTime(
  liveValue: string | undefined,
  stateValue: string
): string {
  return (liveValue ?? stateValue).trim();
}
