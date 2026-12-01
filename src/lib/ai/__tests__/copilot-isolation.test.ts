import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isOwner } from "@/lib/copilot/ownership";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
} from "@/lib/copilot/conversations";

/**
 * Copilot QA matrix — Test G (persistence) and Test H (security),
 * at unit / code level only. No live services, no real credentials.
 *
 * These are GUARD tests: they pin the invariants the Groq migration
 * (Gemini -> Groq provider swap) must not break, so a future provider
 * change cannot silently drop message persistence, leak the provider
 * key into client code, or open one user's conversations to another.
 *
 * What this file CANNOT prove without a live Supabase project:
 * that RLS actually enforces the ownership at the database layer,
 * or that two signed-in accounts see disjoint conversation lists
 * end to end. Those still need the live two-account check.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const routePath = join(repoRoot, "src", "app", "api", "copilot", "route.ts");
const conversationsPath = join(repoRoot, "src", "lib", "copilot", "conversations.ts");
const geminiPath = join(repoRoot, "src", "lib", "ai", "gemini.ts");
const groqPath = join(repoRoot, "src", "lib", "ai", "providers", "groq.ts");

/** Recursively collect files under `dir` for which `pick(file)` is true. */
function walk(dir: string, pick: (file: string) => boolean, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      // Skip test files and node_modules-style noise if ever nested here.
      if (entry === "__tests__" || entry === "node_modules") continue;
      walk(full, pick, out);
    } else if (pick(full)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Provider-module references that must never appear in client code.
 * A client bundle containing any of these would ship the provider
 * import (and, for the key strings, risk leaking the secret) to the
 * browser. The provider is server-only: only the /api/copilot route
 * and server components may touch it.
 */
const FORBIDDEN_CLIENT_REFERENCES = [
  "@/lib/ai/groq",
  "@/lib/ai/gemini",
  "@/lib/ai/providers",
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
];

describe("Test H — no client component imports a provider module", () => {
  it("client components under src/components and src/app/**/page.tsx never reference a provider module or key", () => {
    const componentFiles = walk(join(repoRoot, "src", "components"), (f) =>
      f.endsWith(".ts") || f.endsWith(".tsx")
    );
    const pageFiles = walk(join(repoRoot, "src", "app"), (f) => f.endsWith("page.tsx"));
    const files = [...componentFiles, ...pageFiles];
    expect(files.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      // Only client components are in scope: a server component may
      // legitimately import a provider helper (e.g. the tutor page
      // calls isCopilotConnected() server-side to render the
      // not-connected state). The rule is about the client bundle.
      if (!source.includes('"use client"') && !source.includes("'use client'")) continue;
      for (const ref of FORBIDDEN_CLIENT_REFERENCES) {
        if (source.includes(ref)) offenders.push(`${file} contains ${JSON.stringify(ref)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the tutor page's provider import stays server-side (no \"use client\" directive)", () => {
    // src/app/(dashboard)/tutor/page.tsx imports isCopilotConnected
    // from @/lib/ai/providers (provider-aware: Groq by default,
    // Gemini on rollback). That is only safe while the page is a
    // server component; if someone adds "use client" to it, the
    // provider module would enter the client bundle.
    const tutorPage = join(repoRoot, "src", "app", "(dashboard)", "tutor", "page.tsx");
    const source = readFileSync(tutorPage, "utf8");
    expect(source).toContain("@/lib/ai/providers");
    expect(source).not.toContain('"use client"');
    expect(source).not.toContain("'use client'");
  });

  it("provider modules contain no \"use client\" directive", () => {
    expect(readFileSync(geminiPath, "utf8")).not.toContain("use client");
    // The Groq provider module is being written by a parallel worker
    // and does not exist yet at the time this test was written — skip
    // its assertion gracefully until the file lands, then it must
    // satisfy the same rule.
    if (existsSync(groqPath)) {
      expect(readFileSync(groqPath, "utf8")).not.toContain("use client");
    }
  });
});

describe("Test H — two-account isolation at the code level", () => {
  it("the copilot route scopes its ai_conversations queries by the signed-in user id", () => {
    const routeSrc = readFileSync(routePath, "utf8");
    // The load path (existing conversation) and the touch path
    // (updated_at bump) both filter .eq("user_id", userId); the
    // create path inserts user_id: userId. A conversation row can
    // therefore only ever be loaded or touched by its owner.
    expect(routeSrc).toContain('.eq("user_id", userId)');
    const userIdFilters = routeSrc.split('.eq("user_id", userId)').length - 1;
    expect(userIdFilters).toBeGreaterThanOrEqual(2);
    expect(routeSrc).toContain("user_id: userId,");
  });

  it("every ai_messages access in the route is tied to the owned conversation id", () => {
    const routeSrc = readFileSync(routePath, "utf8");
    // ai_messages has no user_id column of its own in the route's
    // queries: it is reached only through conversationRowId, which
    // comes from the user_id-scoped conversation load/create above,
    // so a caller can never address another user's messages.
    const messageSites = routeSrc.split('from("ai_messages")').length - 1;
    expect(messageSites).toBeGreaterThanOrEqual(2);
    const conversationScoped =
      routeSrc.split("conversation_id: conversationRowId").length - 1;
    const conversationFiltered =
      routeSrc.split('.eq("conversation_id", conversationRowId)').length - 1;
    expect(conversationScoped + conversationFiltered).toBeGreaterThanOrEqual(messageSites);
  });

  it("isOwner rejects a mismatched user id (fabricated two-account case)", () => {
    const userA = "14a23016-480a-4672-96ee-831b0e98c223";
    const userB = "4cceed50-4205-4ad3-ace1-832fe2979b5d";
    expect(isOwner(userA, userA)).toBe(true);
    expect(isOwner(userB, userA)).toBe(false);
    expect(isOwner(userA, userB)).toBe(false);
    expect(isOwner(null, userA)).toBe(false);
  });
});

describe("Test G — persistence code paths unchanged by the provider migration", () => {
  it("conversations.ts still exports the conversation CRUD helpers", () => {
    expect(typeof listConversations).toBe("function");
    expect(typeof getConversation).toBe("function");
    expect(typeof createConversation).toBe("function");
    expect(typeof renameConversation).toBe("function");
    expect(typeof deleteConversation).toBe("function");
  });

  it("conversations.ts source still scopes every query by user_id and checks isOwner", () => {
    const source = readFileSync(conversationsPath, "utf8");
    expect(source).toContain('.eq("user_id", userId)');
    expect(source).toContain("isOwner(userId");
  });

  it("the route persists the user message before the provider call and the assistant message after it", () => {
    const routeSrc = readFileSync(routePath, "utf8");
    // Two ai_messages inserts: the first must be the user's message,
    // the second the assistant's reply. The provider call sits
    // between them, so a provider failure can never produce a stored
    // assistant message, and a user message is never lost when the
    // provider fails.
    const insertMarker = '.from("ai_messages").insert({';
    const firstInsert = routeSrc.indexOf(insertMarker);
    const secondInsert = routeSrc.indexOf(insertMarker, firstInsert + 1);
    expect(firstInsert).toBeGreaterThan(-1);
    expect(secondInsert).toBeGreaterThan(firstInsert);

    const firstBlock = routeSrc.slice(firstInsert, secondInsert);
    const secondBlock = routeSrc.slice(secondInsert);
    expect(firstBlock).toContain('role: "user"');
    expect(secondBlock).toContain('role: "assistant"');

    const providerCall = routeSrc.indexOf("await runProviderTurn(");
    expect(providerCall).toBeGreaterThan(-1);
    expect(firstInsert).toBeLessThan(providerCall);
    expect(providerCall).toBeLessThan(secondInsert);
  });
});
