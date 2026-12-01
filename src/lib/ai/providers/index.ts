/**
 * Provider resolution for the AI Copilot (Groq migration, 1 Dec 2026).
 *
 * Exactly ONE provider serves a request, chosen by the
 * `AI_PROVIDER` env var: "groq" (default) or "gemini" (rollback).
 * The key for the chosen provider must be present — a missing key
 * is an honest `not_connected` error, never a silent fall back to
 * the other provider (a silent fallback would hide a broken
 * deployment and could surprise a user with a different model).
 *
 * Preview-first rollout: set AI_PROVIDER=groq on Preview, verify
 * the live test matrix there, then set it on Production. Gemini
 * stays configured so flipping AI_PROVIDER back to "gemini"
 * restores the old provider with no code change.
 */

import { createGeminiSession, isCopilotConnected as isGeminiConnected, type ProviderHistoryMessage } from "../gemini";
import { createGroqSession, isGroqConfigured } from "./groq";
import type { UsageLoggingContext } from "../usage-logging";
import type { CopilotProviderId, ProviderSession } from "./types";

/** Which provider serves Copilot requests. Defaults to Groq; "gemini" selects the rollback provider. */
export function resolveProviderId(): CopilotProviderId {
  const value = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (value === "gemini") return "gemini";
  return "groq";
}

/** True only when the selected provider has its API key configured. */
export function isCopilotConnected(): boolean {
  return resolveProviderId() === "groq" ? isGroqConfigured() : isGeminiConnected();
}

/** The honest payload the route returns when the selected provider has no key configured. */
export function notConnectedPayload(): { ok: false; error: "not_connected"; message: string } {
  if (resolveProviderId() === "groq") {
    return {
      ok: false,
      error: "not_connected",
      message: "AI Copilot is not connected yet — add a Groq API key to enable it.",
    };
  }
  return {
    ok: false,
    error: "not_connected",
    message: "AI Copilot is not connected yet — add a Gemini API key to enable it.",
  };
}

/** 503 Response carrying the not-connected payload. */
export function notConnectedResponse(): Response {
  return Response.json(notConnectedPayload(), { status: 503 });
}

/** Build a session for the selected provider. History is plain text only (see the session modules). */
export function createProviderSession(
  systemPrompt: string,
  history: ProviderHistoryMessage[],
  userMessage: string,
  /**
   * Usage accounting (P0-3). When given, the session logs every
   * provider call it makes (one row per attempt). Optional, so
   * existing callers and tests that build sessions without it keep
   * working with no logging.
   */
  logging?: UsageLoggingContext
): ProviderSession {
  if (resolveProviderId() === "groq") {
    return createGroqSession(systemPrompt, history, userMessage, logging);
  }
  return createGeminiSession(systemPrompt, history, userMessage, logging);
}
