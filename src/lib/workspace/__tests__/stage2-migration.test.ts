import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stage 2 migration guard — the repo's own hard lesson (see
 * ~/workspace/custom-skills/supabase_rls_grants): a migration that
 * creates tables + RLS policies but no GRANTs still 403s for
 * authenticated users (Postgres 42501). Every table this migration
 * creates must ship its grant in the same file, and every table
 * must have RLS enabled.
 */
describe("0004_stage2_workspace migration", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/0004_stage2_workspace.sql"),
    "utf-8"
  );

  const tables = [...sql.matchAll(/create table public\.(\w+) \(/g)].map((m) => m[1]);

  it("creates the expected Stage 2 tables", () => {
    expect(tables).toEqual([
      "collections",
      "collection_items",
      "favorites",
      "courses",
      "notes",
      "saved_calculation_courses",
      "assignments",
      "study_tasks",
      "flashcards",
      "lesson_progress",
      "practice_attempts",
      "ai_conversations",
      "ai_messages",
    ]);
  });

  it("grants access to the authenticated role on every table it creates", () => {
    for (const table of tables) {
      const grant = new RegExp(
        `grant [^;]* on public\\.${table} to authenticated;`,
        "i"
      );
      expect(sql, `missing GRANT for ${table}`).toMatch(grant);
    }
  });

  it("enables row level security on every table it creates", () => {
    for (const table of tables) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  it("scopes every user-owned table to auth.uid() = user_id", () => {
    const userTables = tables.filter(
      (t) => t !== "collection_items" && t !== "ai_messages"
    );
    for (const table of userTables) {
      expect(sql, `${table} has no auth.uid() policy`).toContain("auth.uid() = user_id");
    }
    // The two tables without their own user_id check ownership
    // through their parent row instead.
    expect(sql).toContain("collection_items.collection_id");
    expect(sql).toContain("ai_messages.conversation_id");
  });
});
