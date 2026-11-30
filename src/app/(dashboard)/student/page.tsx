import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  listCourses,
  listAssignments,
  listStudyTasks,
  listFlashcards,
  getPracticeStats,
} from "@/lib/student/actions";
import { listNotes, listCompletedLessons } from "@/lib/workspace/personal";
import { learnTopics } from "@/content/learn/topics";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CourseForm,
  DeleteCourseButton,
  AssignmentForm,
  AssignmentRow,
  StudyTaskForm,
  StudyTaskRow,
  FlashcardForm,
  DeleteFlashcardButton,
  FlashcardPractice,
} from "@/components/student/student-forms";
import { GpaCalculator, CgpaCalculator } from "@/components/student/gpa-calculator";

/**
 * Student Hub (Stage 2).
 *
 * A real academic workspace: the user's own courses, assignments,
 * study tasks, flashcards, notes and learning progress. Every
 * number on this page comes from the user's own rows — progress is
 * counted from completed lessons and recorded practice attempts,
 * never estimated or manufactured.
 *
 * Guests see what the Hub does and a sign-in call to action; the
 * page does not redirect.
 */
export default async function StudentPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);

  if (!isSignedIn) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">Student Hub</h1>
        <p className="leading-relaxed text-muted-foreground">
          Your academic workspace — courses, assignments, study tasks, flashcards, notes and real
          learning progress, all connected to Elecora&apos;s calculators and lessons.
        </p>
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <p className="text-sm leading-relaxed">
              Sign in to use the Student Hub. Your courses and study data belong to your account
              and are never shared with other users.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/login" className={cn(buttonVariants({ size: "sm" }))}>
                Sign in
              </Link>
              <Link href="/signup" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Create an account
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const [courses, assignments, tasks, flashcards, notes, completedSlugs, practiceStats] =
    await Promise.all([
      listCourses(),
      listAssignments(),
      listStudyTasks(),
      listFlashcards(),
      listNotes(),
      listCompletedLessons(),
      getPracticeStats(),
    ]);

  const courseName = (courseId: string | null) =>
    courses.find((c) => c.id === courseId)?.name ?? null;

  // "Current semester" is derived, not assumed: the semester of the
  // most recently created course. With no courses there is no
  // current semester to show.
  const currentCourse = courses[0] ?? null;
  const upcomingAssignments = assignments
    .filter((a) => !a.done)
    .sort((a, b) => {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    })
    .slice(0, 5);
  const openTasks = tasks.filter((t) => !t.done);
  const recentNotes = notes.slice(0, 3);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-12 sm:px-6 lg:px-8">
      <section className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Student Hub</h1>
        <p className="text-muted-foreground">
          Your courses, assignments, study tasks and learning progress — connected to calculators,
          lessons and the Copilot.
        </p>
      </section>

      {/* Student dashboard summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Current semester</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold leading-snug">
              {currentCourse ? currentCourse.semester : "No courses yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {currentCourse
                ? `${currentCourse.academicYear} · ${courses.length} course${courses.length === 1 ? "" : "s"}`
                : "Add a course below to get started."}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Lessons completed</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold leading-snug">
              {completedSlugs.length} of {learnTopics.length}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <Link href="/learn" className="font-medium text-primary hover:underline">
                Continue learning →
              </Link>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Practice accuracy</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold leading-snug">
              {practiceStats.accuracy === null ? "No attempts yet" : `${practiceStats.accuracy}%`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {practiceStats.total === 0
                ? "Answer practice questions to see your accuracy."
                : `${practiceStats.correct} correct out of ${practiceStats.total} answered.`}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Open study tasks</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold leading-snug">{openTasks.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {upcomingAssignments.length === 0
                ? "No assignments due."
                : `${upcomingAssignments.length} assignment${upcomingAssignments.length === 1 ? "" : "s"} coming up.`}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Upcoming assignments */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Upcoming assignments</h2>
        {upcomingAssignments.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No upcoming assignments. Add one below with its due date and it will show up here,
              soonest first.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              {upcomingAssignments.map((a) => (
                <AssignmentRow
                  key={a.id}
                  id={a.id}
                  title={a.title}
                  courseName={courseName(a.courseId)}
                  dueDate={a.dueDate}
                  done={a.done}
                />
              ))}
            </CardContent>
          </Card>
        )}
      </section>

      {/* Courses */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">My courses</h2>
        <Card>
          <CardContent className="p-6">
            <CourseForm />
          </CardContent>
        </Card>
        {courses.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No courses yet. Add your first course above — any semester and academic year you
              choose, for any university.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {courses.map((course) => {
              const courseAssignments = assignments.filter((a) => a.courseId === course.id);
              const courseTasks = tasks.filter((t) => t.courseId === course.id);
              return (
                <Card key={course.id}>
                  <CardHeader className="gap-2 pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{course.name}</CardTitle>
                      <DeleteCourseButton courseId={course.id} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {course.code ? <Badge variant="outline">{course.code}</Badge> : null}
                      <Badge variant="secondary">{course.semester}</Badge>
                      <Badge variant="outline">{course.academicYear}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 text-sm text-muted-foreground">
                    {courseAssignments.length} assignment{courseAssignments.length === 1 ? "" : "s"} ·{" "}
                    {courseTasks.length} study task{courseTasks.length === 1 ? "" : "s"}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Assignments */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Assignment tracker</h2>
        <Card>
          <CardContent className="p-6">
            <AssignmentForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} />
          </CardContent>
        </Card>
        {assignments.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No assignments yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              {assignments.map((a) => (
                <AssignmentRow
                  key={a.id}
                  id={a.id}
                  title={a.title}
                  courseName={courseName(a.courseId)}
                  dueDate={a.dueDate}
                  done={a.done}
                />
              ))}
            </CardContent>
          </Card>
        )}
      </section>

      {/* Study tasks */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Study tasks</h2>
        <Card>
          <CardContent className="p-6">
            <StudyTaskForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} />
          </CardContent>
        </Card>
        {tasks.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No study tasks yet. Add small tasks — revise a chapter, solve five problems — and
              tick them off as you go.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              {tasks.map((t) => (
                <StudyTaskRow
                  key={t.id}
                  id={t.id}
                  title={t.title}
                  courseName={courseName(t.courseId)}
                  dueDate={t.dueDate}
                  done={t.done}
                />
              ))}
            </CardContent>
          </Card>
        )}
      </section>

      {/* Flashcards */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Flashcards</h2>
        <Card>
          <CardContent className="p-6">
            <FlashcardForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Practice</CardTitle>
          </CardHeader>
          <CardContent>
            <FlashcardPractice cards={flashcards.map((f) => ({ id: f.id, front: f.front, back: f.back }))} />
          </CardContent>
        </Card>
        {flashcards.length === 0 ? null : (
          <Card>
            <CardContent className="flex flex-col gap-2 p-6">
              {flashcards.map((card) => (
                <div key={card.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-medium">{card.front}</span>
                    <span className="text-muted-foreground"> — {card.back}</span>
                  </span>
                  <DeleteFlashcardButton flashcardId={card.id} />
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </section>

      {/* GPA / CGPA calculators */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Semester GPA calculator</CardTitle>
          </CardHeader>
          <CardContent>
            <GpaCalculator />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">CGPA calculator</CardTitle>
          </CardHeader>
          <CardContent>
            <CgpaCalculator />
          </CardContent>
        </Card>
      </section>

      {/* Recent notes + quick access */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent notes</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {recentNotes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No notes yet — write one in your workspace.
              </p>
            ) : (
              recentNotes.map((note) => (
                <p key={note.id} className="text-sm">
                  <span className="font-medium">{note.title}</span>
                  {note.courseId ? (
                    <span className="text-muted-foreground"> · {courseName(note.courseId) ?? ""}</span>
                  ) : null}
                </p>
              ))
            )}
            <Link href="/workspace#notes" className="text-sm font-medium text-primary hover:underline">
              Open workspace →
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quick access</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Link href="/calculators" className="text-sm font-medium text-primary hover:underline">
              Engineering Toolbox →
            </Link>
            <Link href="/learn" className="text-sm font-medium text-primary hover:underline">
              Lessons →
            </Link>
            <Link href="/tutor" className="text-sm font-medium text-primary hover:underline">
              AI Copilot →
            </Link>
            <Link href="/workspace" className="text-sm font-medium text-primary hover:underline">
              My Workspace →
            </Link>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
