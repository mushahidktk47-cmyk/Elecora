/**
 * AI Copilot feature flag (27 Dec 2026).
 *
 * Mushahid's decision: hide/disable the AI Copilot for now — it slows
 * down progress — but keep all of its code for later. Nothing is
 * deleted; this one flag gates every Copilot surface:
 *
 * - the `/tutor` page (404 while disabled),
 * - the `/api/copilot` route (404 before auth, DB or provider call),
 * - navbar/footer links, the dashboard module card, homepage copy
 *   and in-app Copilot links.
 *
 * The Copilot is enabled ONLY when the environment variable is
 * exactly "true". Unset or any other value means disabled — the safe
 * default, so a fresh deploy never exposes the AI by accident.
 *
 * Re-enable in one step: set `NEXT_PUBLIC_AI_COPILOT_ENABLED=true`
 * in Vercel (Production + Preview) and redeploy. `NEXT_PUBLIC_`
 * values are baked in at build time, so flipping always needs that
 * redeploy. Note that re-enabling also revives the Groq budget/limit
 * and privacy obligations that are dormant while it is off.
 */
export function isCopilotEnabled(): boolean {
  return process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED === "true";
}
