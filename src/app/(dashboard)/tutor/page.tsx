import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { isCopilotConnected } from "@/lib/ai/providers";
import { isCopilotModeId } from "@/lib/ai/prompts/modes";
import { listConversations } from "@/lib/copilot/conversations";
import { TutorWorkspace } from "@/components/copilot/tutor-workspace";

/**
 * AI Tutor page (Stage 2).
 *
 * Server component: verifies the student is signed in (redirecting
 * to /login otherwise), reads the ?mode=<id>&q=<text> query params
 * (Next.js 16: searchParams is a Promise — await it) to prefill the
 * mode picker and question box, loads the student's saved
 * conversations, and hands everything to the client workspace.
 * When the Copilot is not connected (no key for the selected
 * provider), the workspace still renders with the not-connected state.
 */
export default async function TutorPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Feature flag (27 Dec 2026): while the AI Copilot is disabled
  // this page does not exist — an honest 404, even for direct or
  // bookmarked links. See src/lib/ai/feature-flag.ts.
  if (!isCopilotEnabled()) {
    notFound();
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();

  if (!claims) {
    redirect("/login?next=/tutor");
  }

  const params = await searchParams;
  const modeParam = params.mode;
  const initialMode = isCopilotModeId(modeParam) ? modeParam : "tutor";
  const qParam = params.q;
  const initialQuestion = typeof qParam === "string" ? qParam : "";

  const conversations = await listConversations();

  // ?conversation=<id> deep-links from the Workspace's recent
  // activity. Only an id from this user's own conversation list is
  // honoured — anything else is ignored, never an error.
  const conversationParam = params.conversation;
  const initialConversationId =
    typeof conversationParam === "string" &&
    conversations.some((c) => c.id === conversationParam)
      ? conversationParam
      : null;

  return (
    <TutorWorkspace
      initialConversations={conversations}
      initialMode={initialMode}
      initialQuestion={initialQuestion}
      connected={isCopilotConnected()}
      initialConversationId={initialConversationId}
    />
  );
}
