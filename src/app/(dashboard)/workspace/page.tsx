import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { listSavedCalculations } from "@/lib/workspace/actions";
import { listVerifiedBlocks } from "@/lib/workspace/blocks";
import {
  listCollections,
  listCollectionItems,
  listNotes,
  listFavorites,
  listCompletedLessons,
} from "@/lib/workspace/personal";
import type { CollectionItemType } from "@/lib/workspace/item-types";
import { listCourses, listRecentPracticeAttempts } from "@/lib/student/actions";
import { getCalculatorBySlug } from "@/calculations/registry";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { getLearnTopicBySlug, learnTopics } from "@/content/learn/topics";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  CollectionForm,
  NoteForm,
  NoteCard,
  DeleteCollectionButton,
  RemoveCollectionItemButton,
  RemoveFavoriteButton,
} from "@/components/workspace/workspace-forms";

/**
 * Personal Engineering Workspace (Stage 2).
 *
 * One place for the user's own material: collections, notes,
 * favorites, saved lessons, and recent activity. Everything here
 * is real data from the user's own rows — a new user sees honest
 * empty states with a next action, never fabricated activity.
 *
 * Guests see the page's purpose and a sign-in call to action; the
 * page does not redirect (no redirect loop for a signed-out
 * visitor following a link here).
 */

interface WorkspacePageProps {
  searchParams: Promise<{ q?: string }>;
}

function itemLabel(itemType: CollectionItemType, itemId: string): { title: string; href: string | null } {
  if (itemType === "lesson") {
    const topic = getLearnTopicBySlug(itemId);
    return { title: topic?.title ?? itemId, href: topic ? `/learn/${topic.slug}` : null };
  }
  return { title: itemId, href: null };
}

export default async function WorkspacePage({ searchParams }: WorkspacePageProps) {
  const { q } = await searchParams;
  const query = (q ?? "").trim().toLowerCase();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);

  if (!isSignedIn) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-semibold tracking-tight">My Workspace</h1>
        <p className="leading-relaxed text-muted-foreground">
          Your personal engineering workspace — collections, notes, favorites, saved lessons and
          recent activity, all in one place.
        </p>
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <p className="text-sm leading-relaxed">
              Sign in to see your workspace. Your saved calculations, notes and collections belong
              to your account and are never shared with other users.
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

  const [collections, notes, favorites, completedSlugs, calculations, blocks, courses, attempts] =
    await Promise.all([
      listCollections(),
      listNotes(),
      listFavorites(),
      listCompletedLessons(),
      listSavedCalculations(),
      listVerifiedBlocks(),
      listCourses(),
      listRecentPracticeAttempts(),
    ]);

  // Recent AI conversations (read directly; the Copilot owns the
  // write actions). A missing table means the migration has not been
  // applied yet — show no conversations, not an error. While the AI
  // Copilot feature flag is off (src/lib/ai/feature-flag.ts) the
  // query is skipped entirely: conversations stay safe in the
  // database, just not shown or linked.
  const copilotEnabled = isCopilotEnabled();
  let conversations: { id: string; title: string; mode: string; updatedAt: string }[] = [];
  try {
    if (copilotEnabled) {
      const { data, error } = await supabase
        .from("ai_conversations")
        .select("id, title, mode, updated_at")
        .order("updated_at", { ascending: false })
        .limit(5);
      if (!error && data) {
        conversations = data.map((row) => ({
          id: row.id as string,
          title: row.title as string,
          mode: row.mode as string,
          updatedAt: row.updated_at as string,
        }));
      }
    }
  } catch {
    conversations = [];
  }

  const itemsByCollection = new Map<string, { id: string; itemType: CollectionItemType; itemId: string; createdAt: string }[]>();
  for (const collection of collections) {
    itemsByCollection.set(collection.id, await listCollectionItems(collection.id));
  }

  const calculationById = new Map(calculations.map((c) => [c.id, c]));
  const blockById = new Map(blocks.map((b) => [b.id, b]));
  const noteById = new Map(notes.map((n) => [n.id, n]));

  const matches = (text: string) => query === "" || text.toLowerCase().includes(query);
  const visibleCollections = collections.filter((c) => matches(c.name));
  const visibleNotes = notes.filter((n) => matches(n.title) || matches(n.body));

  /** Resolve a favorite to its title and link — shared by the list, the search filter and Recent activity. */
  const favoriteLabel = (favorite: (typeof favorites)[number]) => {
    if (favorite.itemType === "calculator") {
      return {
        title: getCalculatorBySlug(favorite.itemId)?.name ?? favorite.itemId,
        href: `/calculators/${favorite.itemId}`,
      };
    }
    if (favorite.itemType === "lesson") {
      return {
        title: getLearnTopicBySlug(favorite.itemId)?.title ?? favorite.itemId,
        href: `/learn/${favorite.itemId}`,
      };
    }
    if (favorite.itemType === "saved_calculation") {
      return {
        title: calculationById.get(favorite.itemId)?.title ?? favorite.itemId,
        href: `/saved/${favorite.itemId}`,
      };
    }
    return {
      title: blockById.get(favorite.itemId)?.title ?? favorite.itemId,
      href: `/blocks/${favorite.itemId}`,
    };
  };
  const visibleFavorites = favorites.filter((f) => matches(favoriteLabel(f).title));

  // Recent activity is a merged, time-ordered list of the user's
  // own recent work — saved calculations, blocks, notes, Copilot
  // conversations, collections, courses, favorites and practice attempts —
  // not a log table. Each source contributes its newest rows.
  const recentActivity = [
    ...calculations.slice(0, 5).map((c) => ({
      kind: "Saved calculation",
      title: c.title,
      href: `/saved/${c.id}`,
      at: c.createdAt,
    })),
    ...blocks.slice(0, 5).map((b) => ({
      kind: "Verified Block",
      title: b.title,
      href: `/blocks/${b.id}`,
      at: b.createdAt,
    })),
    ...notes.slice(0, 5).map((n) => ({
      kind: "Note",
      title: n.title,
      href: "/workspace",
      at: n.updatedAt,
    })),
    ...conversations.map((c) => ({
      kind: `AI Copilot (${c.mode})`,
      title: c.title,
      href: `/tutor?conversation=${c.id}`,
      at: c.updatedAt,
    })),
    ...collections.slice(0, 5).map((c) => ({
      kind: "Collection",
      title: c.name,
      href: "/workspace",
      at: c.createdAt,
    })),
    ...courses.slice(0, 5).map((c) => ({
      kind: "Course",
      title: c.name,
      href: "/student",
      at: c.createdAt,
    })),
    ...favorites.slice(0, 5).map((f) => ({
      kind: "Favorite",
      title: favoriteLabel(f).title,
      href: favoriteLabel(f).href,
      at: f.createdAt,
    })),
    ...attempts.slice(0, 5).map((a) => {
      const topic = getLearnTopicBySlug(a.topicSlug);
      return {
        kind: "Practice attempt",
        title: `${topic?.title ?? a.topicSlug} — ${a.correct ? "answered correctly" : "answered incorrectly"}`,
        href: `/learn/${a.topicSlug}/practice`,
        at: a.createdAt,
      };
    }),
  ]
    .filter((a) => matches(a.title))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 8);

  const completedTopics = completedSlugs
    .map((slug) => getLearnTopicBySlug(slug))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-12 sm:px-6 lg:px-8">
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">My Workspace</h1>
          <p className="text-muted-foreground">
            Your collections, notes, favorites, saved lessons and recent activity.
          </p>
        </div>
        <form method="get" action="/workspace" className="flex gap-2">
          <Input
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search your saved content…"
            aria-label="Search your saved content"
          />
          <button type="submit" className={cn(buttonVariants({ variant: "outline" }))}>
            Search
          </button>
          {query !== "" ? (
            // A plain anchor, not next/link: the client-side Link
            // did not reliably drop the ?q= query in QA (the URL
            // stayed on the search). A full navigation always does.
            <a href="/workspace" className={cn(buttonVariants({ variant: "ghost" }))}>
              Clear
            </a>
          ) : null}
        </form>
      </section>

      {/* Collections */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Collections</h2>
        <Card>
          <CardContent className="p-6">
            <CollectionForm />
          </CardContent>
        </Card>
        {visibleCollections.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {query !== ""
                ? "No collections match your search."
                : "No collections yet. Create one above to group calculations, blocks, lessons and notes — for example one collection per project or per course."}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {visibleCollections.map((collection) => {
              const items = itemsByCollection.get(collection.id) ?? [];
              return (
                <Card key={collection.id}>
                  <CardHeader className="gap-2 pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{collection.name}</CardTitle>
                      <DeleteCollectionButton collectionId={collection.id} />
                    </div>
                    {collection.description ? (
                      <p className="text-sm text-muted-foreground">{collection.description}</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      {items.length === 0 ? "Empty" : `${items.length} item${items.length === 1 ? "" : "s"}`}
                    </p>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2 pt-0">
                    {items.map((item) => {
                      const label =
                        item.itemType === "saved_calculation"
                          ? { title: calculationById.get(item.itemId)?.title ?? item.itemId, href: `/saved/${item.itemId}` }
                          : item.itemType === "verified_block"
                            ? { title: blockById.get(item.itemId)?.title ?? item.itemId, href: `/blocks/${item.itemId}` }
                            : item.itemType === "note"
                              ? { title: noteById.get(item.itemId)?.title ?? item.itemId, href: null }
                              : itemLabel(item.itemType, item.itemId);
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                          {label.href ? (
                            <Link href={label.href} className="font-medium hover:underline">
                              {label.title}
                            </Link>
                          ) : (
                            <span className="font-medium">{label.title}</span>
                          )}
                          <span className="flex items-center gap-2">
                            <Badge variant="outline">{item.itemType.replace("_", " ")}</Badge>
                            <RemoveCollectionItemButton itemId={item.id} />
                          </span>
                        </div>
                      );
                    })}
                    {items.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Add items from a saved calculation, a lesson, or a note.
                      </p>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Notes */}
      <section className="flex flex-col gap-4" id="notes">
        <h2 className="text-lg font-semibold tracking-tight">Notes</h2>
        <Card>
          <CardContent className="p-6">
            <NoteForm courses={courses.map((c) => ({ id: c.id, name: c.name }))} />
          </CardContent>
        </Card>
        {visibleNotes.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {query !== ""
                ? "No notes match your search."
                : copilotEnabled
                  ? "No notes yet. Write one above — notes can link to a lesson or a course, and the Copilot can save its answers here too."
                  : "No notes yet. Write one above — notes can link to a lesson or a course."}
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {visibleNotes.map((note) => {
              const course = courses.find((c) => c.id === note.courseId);
              const lesson = note.lessonSlug ? getLearnTopicBySlug(note.lessonSlug) : null;
              return (
                <NoteCard
                  key={note.id}
                  note={note}
                  courseName={course?.name ?? null}
                  lesson={lesson ? { slug: lesson.slug, title: lesson.title } : null}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* Favorites */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Favorites</h2>
        {visibleFavorites.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {query !== ""
                ? "No favorites match your search."
                : "Nothing favorited yet. Favorite a calculator or a lesson to find it here quickly."}
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {visibleFavorites.map((favorite) => {
              const label = favoriteLabel(favorite);
              return (
                <Card key={favorite.id}>
                  <CardContent className="flex items-center justify-between gap-2 p-4">
                    {label.href ? (
                      <Link href={label.href} className="text-sm font-medium hover:underline">
                        {label.title}
                      </Link>
                    ) : (
                      <span className="text-sm font-medium">{label.title}</span>
                    )}
                    <span className="flex items-center gap-2">
                      <Badge variant="outline">{favorite.itemType.replace("_", " ")}</Badge>
                      <RemoveFavoriteButton itemType={favorite.itemType} itemId={favorite.itemId} />
                    </span>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved lessons */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Saved lessons ({completedTopics.length} of {learnTopics.length} complete)
        </h2>
        {completedTopics.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No lessons completed yet. Open a lesson and mark it complete when you have studied
              it — your progress is counted from what you actually do, not estimated.
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-wrap gap-2">
            {completedTopics.map((topic) => (
              <Link
                key={topic.slug}
                href={`/learn/${topic.slug}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                ✓ {topic.title}
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Recent activity */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Recent activity</h2>
        {recentActivity.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              {query !== ""
                ? "No recent activity matches your search."
                : copilotEnabled
                  ? "Nothing yet. Save a calculation, write a note, or ask the Copilot a question and it will show up here."
                  : "Nothing yet. Save a calculation or write a note and it will show up here."}
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {recentActivity.map((activity, index) => (
              <Card key={`${activity.kind}-${activity.title}-${index}`}>
                <CardContent className="flex items-center justify-between gap-2 p-4">
                  <Link href={activity.href} className="text-sm font-medium hover:underline">
                    {activity.title}
                  </Link>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge variant="outline">{activity.kind}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {new Date(activity.at).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
