import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Migration 0005 guard — regression test for the QA failure of
 * 30 Nov 2026: "Mark as complete" failed on every click because
 * markLessonComplete upserts lesson_progress, and migration 0004
 * granted that table only select, insert, delete. Postgres runs
 * an upsert's ON CONFLICT DO UPDATE branch as an UPDATE, so the
 * statement needs the UPDATE privilege and an UPDATE policy even
 * for the first mark of a fresh lesson. Without both, every
 * upsert fails with 42501.
 */
describe("0005_lesson_progress_update migration", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/0005_lesson_progress_update.sql"),
    "utf-8"
  );

  it("grants UPDATE on lesson_progress to authenticated", () => {
    expect(sql).toMatch(/grant update on public\.lesson_progress to authenticated;/i);
  });

  it("adds an UPDATE policy scoped to the row owner", () => {
    expect(sql).toMatch(
      /create policy "Users can update their own lesson progress"\s+on public\.lesson_progress for update\s+using \(auth\.uid\(\) = user_id\)\s+with check \(auth\.uid\(\) = user_id\);/i
    );
  });
});
