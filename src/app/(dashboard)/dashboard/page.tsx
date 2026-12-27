import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { listSavedCalculations } from "@/lib/workspace/actions";
import { listVerifiedBlocks } from "@/lib/workspace/blocks";
import { getCalculatorBySlug, calculatorRegistry } from "@/calculations/registry";
import { platformModules } from "@/lib/platform/modules";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { UniversalSearch } from "@/components/dashboard/universal-search";
import { CalculatorPreviewCard } from "@/components/marketing/calculator-preview-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Unified dashboard (Stage 1).
 *
 * Server component. Signed-in users see their real workspace:
 * counts and recent items from their own saved calculations and
 * Verified Blocks (queried with the same server actions the /saved
 * and /blocks pages use — RLS still applies, and both return [] when
 * there is no session). Signed-out visitors see a guest view with
 * real links and a sign-in call to action — never fabricated user
 * data, and never a redirect: the dashboard is useful without an
 * account.
 */
export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);

  const calculations = isSignedIn ? await listSavedCalculations() : [];
  const blocks = isSignedIn ? await listVerifiedBlocks() : [];
  const recentCalculations = calculations.slice(0, 5);
  const recentBlocks = blocks.slice(0, 5);

  // While the AI Copilot feature flag is off, its module card is not
  // shown at all (the registry entry itself is unchanged, so
  // re-enabling restores it). See src/lib/ai/feature-flag.ts.
  const visibleModules = platformModules.filter(
    (platformModule) => isCopilotEnabled() || platformModule.slug !== "ai-copilot"
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-12 sm:px-6 lg:px-8">
      {/* Greeting + universal search */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {isSignedIn ? "Welcome back" : "Welcome to Elecora"}
          </h1>
          <p className="text-muted-foreground">
            {isSignedIn
              ? "Your engineering workspace — calculators, saved work, and lessons in one place."
              : "The digital workspace for electrical engineering. Browse the tools and lessons below, or sign in to save your work."}
          </p>
        </div>
        <UniversalSearch />
        {!isSignedIn ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/login" className={cn(buttonVariants({ size: "sm" }))}>
              Sign in
            </Link>
            <Link href="/signup" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Create an account
            </Link>
          </div>
        ) : null}
      </section>

      {/* Your spaces — Workspace and Student Hub (Stage 2) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link href="/workspace" className="group block">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <CardTitle className="text-base">My Workspace</CardTitle>
              <p className="text-sm text-muted-foreground">
                Collections, notes, favorites, saved lessons and recent activity.
              </p>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/student" className="group block">
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader>
              <CardTitle className="text-base">Student Hub</CardTitle>
              <p className="text-sm text-muted-foreground">
                Courses, assignments, study tasks, flashcards and learning progress.
              </p>
            </CardHeader>
          </Card>
        </Link>
      </section>

      {/* Workspace counts — signed-in users only; guests have no data to count */}
      {isSignedIn ? (
        <section aria-label="Your workspace" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link href="/saved" className="group block">
            <Card className="transition-colors group-hover:border-primary/50">
              <CardHeader>
                <CardTitle className="text-base">Saved calculations</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tracking-tight">{calculations.length}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {calculations.length === 0
                    ? "Nothing saved yet — open a calculator and save your first result."
                    : "View all saved calculations"}
                </p>
              </CardContent>
            </Card>
          </Link>
          <Link href="/blocks" className="group block">
            <Card className="transition-colors group-hover:border-primary/50">
              <CardHeader>
                <CardTitle className="text-base">Verified Blocks</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tracking-tight">{blocks.length}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {blocks.length === 0
                    ? "No blocks yet — promote a saved calculation to make it reusable."
                    : "View all Verified Blocks"}
                </p>
              </CardContent>
            </Card>
          </Link>
        </section>
      ) : null}

      {/* Recent work — signed-in users only */}
      {isSignedIn ? (
        <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Recent calculations</h2>
              <Link href="/saved" className="text-sm font-medium text-primary hover:underline">
                View all
              </Link>
            </div>
            {recentCalculations.length === 0 ? (
              <Card>
                <CardContent className="p-6 text-sm text-muted-foreground">
                  No saved calculations yet. Open any calculator below, enter your values, and
                  select &ldquo;Save to Workspace&rdquo;.
                </CardContent>
              </Card>
            ) : (
              <div className="flex flex-col gap-3">
                {recentCalculations.map((calculation) => {
                  const definition = getCalculatorBySlug(calculation.calculatorSlug);
                  return (
                    <Link key={calculation.id} href={`/saved/${calculation.id}`} className="block">
                      <Card className="transition-colors hover:border-primary/50">
                        <CardContent className="flex items-center justify-between gap-4 p-4">
                          <div className="flex flex-col gap-0.5">
                            <p className="font-medium">{calculation.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {definition?.name ?? calculation.calculatorSlug}
                            </p>
                          </div>
                          <p className="shrink-0 text-xs text-muted-foreground">
                            {new Date(calculation.createdAt).toLocaleDateString(undefined, {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}
                          </p>
                        </CardContent>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Recent Verified Blocks</h2>
              <Link href="/blocks" className="text-sm font-medium text-primary hover:underline">
                View all
              </Link>
            </div>
            {recentBlocks.length === 0 ? (
              <Card>
                <CardContent className="p-6 text-sm text-muted-foreground">
                  No Verified Blocks yet. A block is a saved calculation promoted to a reusable
                  unit — frozen numbers, with a parent link when it builds on another block.
                </CardContent>
              </Card>
            ) : (
              <div className="flex flex-col gap-3">
                {recentBlocks.map((block) => {
                  const definition = getCalculatorBySlug(block.calculatorSlug);
                  return (
                    <Link key={block.id} href={`/blocks/${block.id}`} className="block">
                      <Card className="transition-colors hover:border-primary/50">
                        <CardContent className="flex items-center justify-between gap-4 p-4">
                          <div className="flex flex-col gap-0.5">
                            <p className="flex flex-wrap items-center gap-2 font-medium">
                              {block.title}
                              {block.superseded ? (
                                <Badge variant="outline">Superseded</Badge>
                              ) : null}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {definition?.name ?? block.calculatorSlug}
                            </p>
                          </div>
                          <p className="shrink-0 text-xs text-muted-foreground">
                            {new Date(block.createdAt).toLocaleDateString(undefined, {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}
                          </p>
                        </CardContent>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {/* Quick access to every calculator */}
      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Engineering Toolbox</h2>
          <Link href="/calculators" className="text-sm font-medium text-primary hover:underline">
            View all calculators
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {calculatorRegistry.map((calculator) => (
            <CalculatorPreviewCard key={calculator.slug} calculator={calculator} />
          ))}
        </div>
      </section>

      {/* Module overview — rendered from the platform registry */}
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Platform modules</h2>
        <p className="-mt-2 text-sm text-muted-foreground">
          Elecora is growing into {visibleModules.length} connected modules.{" "}
          {visibleModules.filter((m) => m.status === "live").length} are live today; the rest
          are planned and shown honestly as such — no dead links.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleModules.map((platformModule) => {
            const card = (
              <Card
                className={cn(
                  "h-full",
                  platformModule.status === "live" ? "transition-colors group-hover:border-primary/50" : ""
                )}
              >
                <CardHeader className="gap-2">
                  <Badge
                    variant={platformModule.status === "live" ? "default" : "secondary"}
                    className="w-fit"
                  >
                    {platformModule.status === "live" ? "Live" : "Planned"}
                  </Badge>
                  <CardTitle className="text-base">{platformModule.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">{platformModule.description}</p>
                </CardHeader>
              </Card>
            );
            // Live modules are real links; planned modules are plain
            // cards with no link and no button that pretends to work.
            return platformModule.status === "live" && platformModule.href ? (
              <Link key={platformModule.slug} href={platformModule.href} className="group block">
                {card}
              </Link>
            ) : (
              <div key={platformModule.slug}>{card}</div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
