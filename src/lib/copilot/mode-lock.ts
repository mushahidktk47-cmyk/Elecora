import { getCopilotMode, isCopilotModeId, type CopilotModeId } from "@/lib/ai/prompts/modes";

/**
 * P4 — Copilot mode lock: one mode per conversation.
 *
 * The mode is fixed when a conversation is created, and the mode
 * stored on the conversation row is the mode used for that
 * conversation thereafter. Pure helpers, shared by the API route
 * (server-side enforcement) and the Tutor workspace (so the mode
 * the UI sends always equals the stored mode).
 */

/**
 * The rejection message when a request asks for a different mode
 * than the one stored on an existing conversation, or null when
 * the requested mode may be used: it matches the stored mode,
 * or there is no stored mode yet (a new conversation, which keeps
 * free mode choice). An unrecognised stored mode cannot be named,
 * so it does not lock anything.
 */
export function modeMismatchMessage(
  storedMode: unknown,
  requestedMode: CopilotModeId
): string | null {
  if (!isCopilotModeId(storedMode)) return null;
  if (storedMode === requestedMode) return null;
  const storedName = getCopilotMode(storedMode)?.name ?? storedMode;
  return `This conversation is in ${storedName} mode. Start a new chat to use another mode.`;
}

/**
 * The mode the UI must send for a message: the stored mode when
 * the message belongs to an existing conversation, otherwise the
 * mode currently picked in the UI (a brand-new conversation, where
 * the picker is still free). This is what keeps the interface and
 * the stored data in agreement even if the picker was changed on
 * an empty conversation whose row was already created.
 */
export function resolveModeToSend(
  selectedId: string | null,
  storedMode: CopilotModeId | undefined,
  localMode: CopilotModeId
): CopilotModeId {
  if (selectedId && storedMode) return storedMode;
  return localMode;
}
