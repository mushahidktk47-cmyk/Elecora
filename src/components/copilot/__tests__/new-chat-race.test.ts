import { describe, expect, it } from "vitest";

/**
 * P4 — first-character-drop reproduction and fix verification.
 *
 * The bug (1 Dec 2026): "Two 6 Ω resistors" was sent as
 * "wo 6 Ω resistors" when the student clicked "New chat" and
 * typed in the same step. The cause is the ORDER of two
 * operations in `startNewConversation` (tutor-workspace.tsx):
 * the old code awaited the server round-trip (`createConversation`,
 * a server action) and only THEN cleared the input box, so a
 * character typed during the wait was wiped by the late
 * `setInput("")`. The fix clears the box synchronously BEFORE the
 * await and never touches it after.
 *
 * There is no jsdom in this repo, so this test replays the exact
 * event order of the component with a deferred promise standing in
 * for the server action: click → type during the wait → server
 * resolves → send. The "old ordering" case proves the harness
 * detects the reported symptom ("wo 6 Ω resistors"); the "new
 * ordering" cases prove the fixed ordering keeps the full text in
 * every typing scenario. The live typing matrix on Preview (P5)
 * re-runs the same scenarios in a real browser.
 */

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Minimal model of the composer's input box: state + live DOM value. */
class ComposerBox {
  /** React state, updated by onChange (lags the DOM by one keystroke). */
  state = "";
  /** The textarea's live DOM value — what the student actually sees. */
  dom = "";

  type(text: string) {
    // A keystroke lands in the DOM immediately; state follows.
    this.dom += text;
    this.state = this.dom;
  }

  /** State lagging the DOM by the last typed character. */
  lagStateByOneChar() {
    this.state = this.dom.slice(0, -1);
  }

  setInput(value: string) {
    this.state = value;
    this.dom = value;
  }
}

/** The OLD startNewConversation ordering: clear AFTER the await. */
async function startNewChatOldOrdering(box: ComposerBox, server: Promise<unknown>) {
  await server;
  box.setInput("");
}

/** The NEW startNewConversation ordering: clear BEFORE the await. */
async function startNewChatNewOrdering(box: ComposerBox, server: Promise<unknown>) {
  box.setInput("");
  await server;
}

describe("new-chat race — reproduction of the 1 Dec 2026 bug", () => {
  it("OLD ordering drops the first character typed during the wait", async () => {
    const box = new ComposerBox();
    const server = deferred<unknown>();
    const started = startNewChatOldOrdering(box, server.promise);
    box.type("T"); // typed while createConversation is in flight
    server.resolve(undefined);
    await started;
    box.type("wo 6 Ω resistors");
    // The sent question is the box content at send time.
    expect(box.dom).toBe("wo 6 Ω resistors");
    expect(box.dom).not.toBe("Two 6 Ω resistors");
  });
});

describe("new-chat race — fixed ordering keeps the full text", () => {
  it("typing slowly: one character during the wait, the rest after", async () => {
    const box = new ComposerBox();
    const server = deferred<unknown>();
    const started = startNewChatNewOrdering(box, server.promise);
    box.type("T");
    server.resolve(undefined);
    await started;
    box.type("wo 6 Ω resistors");
    expect(box.dom).toBe("Two 6 Ω resistors");
  });

  it("typing quickly: the whole question typed during the wait", async () => {
    const box = new ComposerBox();
    const server = deferred<unknown>();
    const started = startNewChatNewOrdering(box, server.promise);
    box.type("Two 6 Ω resistors in parallel — what is the total?");
    server.resolve(undefined);
    await started;
    expect(box.dom).toBe("Two 6 Ω resistors in parallel — what is the total?");
  });

  it("pasting during the wait keeps the pasted text", async () => {
    const box = new ComposerBox();
    const server = deferred<unknown>();
    const started = startNewChatNewOrdering(box, server.promise);
    box.type("A 12 V battery drives 3 A. What is R?");
    server.resolve(undefined);
    await started;
    expect(box.dom).toBe("A 12 V battery drives 3 A. What is R?");
  });

  it("leftover text from the previous conversation is still cleared on click", async () => {
    const box = new ComposerBox();
    box.type("old question from the last chat");
    const server = deferred<unknown>();
    const started = startNewChatNewOrdering(box, server.promise);
    server.resolve(undefined);
    await started;
    expect(box.dom).toBe("");
    box.type("new question");
    expect(box.dom).toBe("new question");
  });

  it("repeated messages: a second New chat keeps text typed during its wait", async () => {
    const box = new ComposerBox();
    const first = deferred<unknown>();
    const startedFirst = startNewChatNewOrdering(box, first.promise);
    box.type("first question");
    first.resolve(undefined);
    await startedFirst;
    expect(box.dom).toBe("first question");
    box.setInput("");
    const second = deferred<unknown>();
    const startedSecond = startNewChatNewOrdering(box, second.promise);
    box.type("second question");
    second.resolve(undefined);
    await startedSecond;
    expect(box.dom).toBe("second question");
  });

  it("send-time read: state lagging by one character still sends the full text", async () => {
    const box = new ComposerBox();
    box.type("Two 6 Ω resistors");
    box.lagStateByOneChar();
    // sendMessage reads the live DOM value, not the lagging state.
    const { questionAtSendTime } = await import("@/lib/copilot/composer");
    expect(questionAtSendTime(box.dom, box.state)).toBe("Two 6 Ω resistors");
  });
});
