/**
 * Gemini provider for the AI Copilot (Stage 2).
 *
 * Plain fetch, no SDK dependency. The route is the only caller.
 *
 * Honesty rule: the app NEVER invents model text. When no API key is
 * configured, `isCopilotConnected()` is false and the route returns
 * the `not_connected` payload instead of calling anything.
 */

import { copilotToolDeclarations } from "./tools";

/**
 * Model used for every Copilot call. Google shut down
 * `gemini-2.0-flash` on 2026-06-01 — it now answers 404 "model no
 * longer available" for everyone, which is exactly the error the
 * Copilot showed. `gemini-3.5-flash` is Google's own recommended
 * replacement for it and works with a new free AI Studio key.
 * Overridable with a GEMINI_MODEL env var so the next retirement
 * is a setting change, not a code change.
 */
export const GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/** True only when a Gemini API key is configured in the environment. */
export function isCopilotConnected(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** The honest payload the route returns when no key is configured. */
export const NOT_CONNECTED_PAYLOAD = {
  ok: false,
  error: "not_connected",
  message: "AI Copilot is not connected yet — add a Gemini API key to enable it.",
} as const;

/**
 * Error thrown when the Gemini API itself rejects a request. The
 * HTTP status is carried on the error so the route can tell the
 * user what actually went wrong (bad key, quota, missing model)
 * instead of one generic "could not be reached" message.
 */
export class GeminiProviderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GeminiProviderError";
    this.status = status;
  }
}

/** 503 Response carrying the not-connected payload. */
export function notConnectedResponse(): Response {
  return Response.json(NOT_CONNECTED_PAYLOAD, { status: 503 });
}

export interface GeminiContent {
  // Gemini's generateContent only accepts "user" and "model" here.
  // Function responses are sent as "user"-role parts (see
  // appendToolRound in the copilot route) — the old "function"
  // role is rejected with HTTP 400 by current models.
  role: "user" | "model";
  parts: Record<string, unknown>[];
}

export interface GeminiFunctionCall {
  name: string;
  args: unknown;
}

export interface GeminiReply {
  /** Plain-text parts of the model's reply, concatenated (may be empty when it only called tools). */
  text: string;
  functionCalls: GeminiFunctionCall[];
  /**
   * The model's reply parts EXACTLY as Gemini returned them.
   * Gemini 3 models attach an opaque `thoughtSignature` to parts
   * (a sibling of `functionCall`, not a key inside it) and reject
   * the next request with HTTP 400 if a replayed part drops it —
   * so the tool round must send these parts back verbatim instead
   * of rebuilding them from name/args (see appendToolRound).
   * The first attempt at this (commit f32d6950) read the signature
   * from inside `functionCall`, where it never is, so the 400 kept
   * happening; this is the correction.
   */
  modelParts: Record<string, unknown>[];
}

interface GeminiApiResponse {
  candidates?: {
    content?: {
      parts?: {
        text?: string;
        functionCall?: { name: string; args?: unknown };
        // Note: thoughtSignature is a sibling of functionCall on the
        // part itself, not a key inside it — the raw parts are passed
        // through verbatim (see modelParts), so it needs no field here.
      }[];
    };
  }[];
  error?: { message?: string };
}

/**
 * One generateContent call. `contents` is the full conversation so
 * far (history + current message, plus any function-response parts
 * from earlier tool rounds). Returns the model's text and any
 * function calls; throws on transport or provider errors so the
 * route can turn them into a 502.
 */
export async function generateContent(options: {
  systemPrompt: string;
  contents: GeminiContent[];
}): Promise<GeminiReply> {
  // Trimmed: a key pasted into Vercel with a trailing space or
  // newline is otherwise sent verbatim and Gemini rejects it.
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const response = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: options.systemPrompt }] },
      contents: options.contents,
      tools: [{ functionDeclarations: copilotToolDeclarations }],
    }),
  });

  if (!response.ok) {
    // Read Gemini's own error message when it gives one, so the
    // route can report the real cause instead of a bare status.
    let detail = "";
    try {
      const errBody = (await response.json()) as GeminiApiResponse;
      detail = errBody?.error?.message ?? "";
    } catch {
      // Non-JSON error body — the status alone is still useful.
    }
    throw new GeminiProviderError(
      response.status,
      `Gemini request failed with HTTP ${response.status}${detail ? `: ${detail}` : "."}`
    );
  }

  const data = (await response.json()) as GeminiApiResponse;
  if (data.error) {
    throw new Error(`Gemini error: ${data.error.message ?? "unknown error"}`);
  }

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  const functionCalls = parts
    .filter((part) => part.functionCall)
    .map((part) => ({
      name: part.functionCall!.name,
      args: part.functionCall!.args ?? {},
    }));

  // Return the parts verbatim: rebuilding them from name/args
  // drops the part-level thoughtSignature Gemini 3 requires.
  return { text, functionCalls, modelParts: parts as Record<string, unknown>[] };
}
