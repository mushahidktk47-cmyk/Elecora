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

export const GEMINI_MODEL = "gemini-2.0-flash";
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

/** 503 Response carrying the not-connected payload. */
export function notConnectedResponse(): Response {
  return Response.json(NOT_CONNECTED_PAYLOAD, { status: 503 });
}

export interface GeminiContent {
  role: "user" | "model" | "function";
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
}

interface GeminiApiResponse {
  candidates?: {
    content?: {
      parts?: {
        text?: string;
        functionCall?: { name: string; args?: unknown };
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
  const apiKey = process.env.GEMINI_API_KEY;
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
    throw new Error(`Gemini request failed with HTTP ${response.status}.`);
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

  return { text, functionCalls };
}
