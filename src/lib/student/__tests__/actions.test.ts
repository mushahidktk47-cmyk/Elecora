import { describe, expect, it, vi, beforeEach } from "vitest";
import { clearPracticeHistory, deleteCourse, recordPracticeAttempt } from "@/lib/student/actions";
import { verifyPracticeAnswer } from "@/lib/student/practice-answers";

/**
 * Tests for the Stage 2 QA fixes (30 Nov 2026):
 * - deleteCourse used to leave assignments, study tasks,
 *   flashcards and notes orphaned (course_id SET NULL).
 * - recordPracticeAttempt trusted the client-supplied `correct`
 *   boolean; correctness is now recomputed server-side from the
 *   question bank.
 *
 * The Supabase client is mocked with a small thenable query
 * builder that records every table + method call, so the tests
 * can assert which rows the actions actually touch.
 */

const USER_ID = "user-1";
const COURSE_ID = "course-1";

interface Canned {
  single?: Record<string, Record<string, unknown> | null>;
  rows?: Record<string, { id: string }[]>;
}

let canned: Canned = {};
const calls: { table: string; chain: string[]; inserted?: Record<string, unknown> }[] = [];

type DbResult = { data: unknown; error: unknown };

class Builder {
  table: string;
  chain: string[] = [];
  inserted?: Record<string, unknown>;
  constructor(table: string) {
    this.table = table;
  }
  select(...args: unknown[]) {
    this.chain.push(`select(${args.join(",")})`);
    return this;
  }
  insert(row: Record<string, unknown>) {
    this.chain.push("insert");
    this.inserted = row;
    return this;
  }
  update() {
    this.chain.push("update");
    return this;
  }
  delete() {
    this.chain.push("delete");
    return this;
  }
  eq(column: string, value: unknown) {
    this.chain.push(`eq(${column}=${String(value)})`);
    return this;
  }
  order(...args: unknown[]) {
    this.chain.push(`order(${args.join(",")})`);
    return this;
  }
  limit(n: number) {
    this.chain.push(`limit(${n})`);
    return this;
  }
  single(): Promise<DbResult> {
    calls.push({ table: this.table, chain: [...this.chain], inserted: this.inserted });
    return Promise.resolve({ data: canned.single?.[this.table] ?? null, error: null });
  }
  then<TResult1 = DbResult, TResult2 = never>(
    onfulfilled?: ((value: DbResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    calls.push({ table: this.table, chain: [...this.chain], inserted: this.inserted });
    const value: DbResult = this.chain.some((c) => c.startsWith("select"))
      ? { data: canned.rows?.[this.table] ?? [], error: null }
      : { data: [], error: null };
    return Promise.resolve(value).then(onfulfilled, onrejected);
  }
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: {
      getClaims: () => Promise.resolve({ data: { claims: { sub: USER_ID } } }),
    },
    from: (table: string) => new Builder(table),
  }),
}));

beforeEach(() => {
  calls.length = 0;
  canned = {
    single: {
      courses: { user_id: USER_ID },
      practice_attempts: { id: "attempt-1" },
    },
    rows: { courses: [{ id: COURSE_ID }] },
  };
});

describe("verifyPracticeAnswer — server-side recompute", () => {
  it("marks the bank's correct option correct", () => {
    // ohms-law-1: correctIndex 1 (4 Ω).
    expect(verifyPracticeAnswer("ohms-law", "ohms-law-1", 1)).toEqual({
      ok: true,
      correct: true,
    });
  });

  it("marks any other option incorrect", () => {
    expect(verifyPracticeAnswer("ohms-law", "ohms-law-1", 0)).toEqual({
      ok: true,
      correct: false,
    });
  });

  it("rejects an unknown question", () => {
    expect(verifyPracticeAnswer("ohms-law", "ohms-law-99", 1).ok).toBe(false);
  });

  it("rejects an unknown topic", () => {
    expect(verifyPracticeAnswer("no-such-topic", "ohms-law-1", 1).ok).toBe(false);
  });

  it("rejects an out-of-range option index", () => {
    expect(verifyPracticeAnswer("ohms-law", "ohms-law-1", 7).ok).toBe(false);
  });
});

describe("recordPracticeAttempt — stores the recomputed result", () => {
  it("records correct=true only when the picked option is the bank's answer", async () => {
    const result = await recordPracticeAttempt({
      topicSlug: "ohms-law",
      questionId: "ohms-law-1",
      selectedIndex: 1,
    });
    expect(result.success).toBe(true);
    const insert = calls.find((c) => c.table === "practice_attempts");
    expect(insert?.inserted?.correct).toBe(true);
  });

  it("records correct=false for a wrong pick, even though the client chose it", async () => {
    const result = await recordPracticeAttempt({
      topicSlug: "ohms-law",
      questionId: "ohms-law-1",
      selectedIndex: 0,
    });
    expect(result.success).toBe(true);
    const insert = calls.find((c) => c.table === "practice_attempts");
    expect(insert?.inserted?.correct).toBe(false);
  });

  it("does not insert anything for an unknown question", async () => {
    const result = await recordPracticeAttempt({
      topicSlug: "ohms-law",
      questionId: "ohms-law-99",
      selectedIndex: 1,
    });
    expect(result.success).toBe(false);
    expect(calls.some((c) => c.table === "practice_attempts")).toBe(false);
  });
});

describe("deleteCourse — cascade", () => {
  it("deletes the course's assignments, tasks, flashcards, notes and links before the course", async () => {
    const result = await deleteCourse(COURSE_ID);
    expect(result.success).toBe(true);

    const deletedTables = calls
      .filter((c) => c.chain.includes("delete"))
      .map((c) => c.table);
    expect(deletedTables).toEqual([
      "assignments",
      "study_tasks",
      "flashcards",
      "notes",
      "saved_calculation_courses",
      "courses",
    ]);
    // Every child delete is scoped to the caller and the course.
    for (const call of calls.filter((c) => c.table !== "courses")) {
      expect(call.chain).toContain(`eq(user_id=${USER_ID})`);
      expect(call.chain).toContain(`eq(course_id=${COURSE_ID})`);
    }
  });

  it("reports not found — and deletes nothing — for a course that is not the caller's", async () => {
    canned.single = { courses: null };
    const result = await deleteCourse(COURSE_ID);
    expect(result.success).toBe(false);
    expect(result.error).toContain("could not be found");
    expect(calls.some((c) => c.chain.includes("delete"))).toBe(false);
  });
});

describe("clearPracticeHistory — scoped delete", () => {
  it("deletes only the caller's practice_attempts rows", async () => {
    canned.rows = { ...canned.rows, practice_attempts: [{ id: "attempt-1" }, { id: "attempt-2" }] };
    const result = await clearPracticeHistory();
    expect(result.success).toBe(true);

    const deletes = calls.filter((c) => c.chain.includes("delete"));
    expect(deletes).toHaveLength(1);
    expect(deletes[0].table).toBe("practice_attempts");
    // Scoped to the authenticated user — another user's rows
    // cannot match this filter.
    expect(deletes[0].chain).toContain(`eq(user_id=${USER_ID})`);
    expect(deletes[0].chain.some((c) => c.startsWith("eq(user_id=") && c !== `eq(user_id=${USER_ID})`)).toBe(
      false
    );
  });

  it("does not touch lesson_progress — completed lessons are kept", async () => {
    canned.rows = { ...canned.rows, practice_attempts: [{ id: "attempt-1" }] };
    const result = await clearPracticeHistory();
    expect(result.success).toBe(true);
    expect(calls.some((c) => c.table === "lesson_progress")).toBe(false);
  });

  it("reports not found when there is no practice history", async () => {
    canned.rows = { ...canned.rows, practice_attempts: [] };
    const result = await clearPracticeHistory();
    expect(result.success).toBe(false);
    expect(result.error).toContain("could not be found");
  });
});
