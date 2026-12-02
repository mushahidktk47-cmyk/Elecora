"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BookmarkPlus, Check, Copy, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ModeSelector } from "@/components/shared/mode-selector";
import { COPILOT_MODES, type CopilotModeId } from "@/lib/ai/prompts/modes";
import {
  getSuggestedFollowUps,
  type CopilotToolName,
} from "@/lib/ai/prompts/suggested-follow-ups";
import {
  deriveCalculationStatus,
  formatCalculationInputs,
} from "@/lib/ai/verified-calculations";
import {
  createConversation,
  deleteConversation,
  getConversation,
  renameConversation,
  type ConversationSummary,
} from "@/lib/copilot/conversations";
import { saveResponseAsNote } from "@/lib/copilot/notes";
import { resolveModeToSend } from "@/lib/copilot/mode-lock";
import { questionAtSendTime } from "@/lib/copilot/composer";
import { ChatMessageContent } from "@/components/copilot/chat-message-content";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolNames: string[];
  /** Raw stored tool calls for this message (drives the verified-calculation badge). */
  toolCalls: unknown;
}

interface TutorWorkspaceProps {
  initialConversations: ConversationSummary[];
  initialMode: CopilotModeId;
  initialQuestion: string;
  /** False when no Gemini API key is configured — chat is disabled but everything else still works. */
  connected: boolean;
  /** Conversation to open on load (from /tutor?conversation=<id>), if it belongs to this user. */
  initialConversationId?: string | null;
}

const MODE_OPTIONS = COPILOT_MODES.map((mode) => ({ id: mode.id, label: mode.name }));

function toolNamesFrom(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => (entry && typeof entry === "object" ? (entry as { name?: unknown }).name : undefined))
    .filter((name): name is string => typeof name === "string");
}

export function TutorWorkspace({
  initialConversations,
  initialMode,
  initialQuestion,
  connected,
  initialConversationId,
}: TutorWorkspaceProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<CopilotModeId>(initialMode);
  const [input, setInput] = useState(initialQuestion);
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteSavedIds, setNoteSavedIds] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const selectedMode = COPILOT_MODES.find((m) => m.id === mode) ?? COPILOT_MODES[0];

  // Open the conversation named by ?conversation=<id> on first load
  // (e.g. from the Workspace's recent activity). The id must be one
  // of this user's own conversations — anything else is ignored.
  const openedInitialRef = useRef(false);
  useEffect(() => {
    if (openedInitialRef.current) return;
    if (!initialConversationId) return;
    if (!initialConversations.some((c) => c.id === initialConversationId)) return;
    openedInitialRef.current = true;
    void selectConversation(initialConversationId);
    // Runs once on mount by design; selectConversation is stable
    // enough for this — it only reads the id it is given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastTool = useMemo<CopilotToolName>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant" && messages[i].toolNames.length > 0) {
        const name = messages[i].toolNames[messages[i].toolNames.length - 1];
        if (name === "calculate" || name === "open_calculator" || name === "find_lesson") {
          return name;
        }
      }
    }
    return "none";
  }, [messages]);

  const followUps = getSuggestedFollowUps(mode, lastTool);

  async function selectConversation(id: string) {
    if (id === selectedId) return;
    setSelectedId(id);
    setMessages([]);
    setError(null);
    setLoadingMessages(true);
    const detail = await getConversation(id);
    setLoadingMessages(false);
    if (!detail) {
      setError("That conversation could not be opened.");
      return;
    }
    setMode(detail.conversation.mode);
    setMessages(
      detail.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolNames: toolNamesFrom(m.toolCalls),
        toolCalls: m.toolCalls,
      }))
    );
  }

  async function startNewConversation() {
    setError(null);
    // P4 — clear the box BEFORE the server round-trip, never
    // after it. The old code cleared it after `await
    // createConversation(...)` returned, so a character typed
    // during the wait ("T" of "Two...") was wiped by the late
    // setInput("") — the first-character-drop bug. Text typed
    // while the new conversation is being created is now kept.
    // The draft in the box at click time is saved so a failed
    // creation can give it back instead of losing it.
    const draft = inputRef.current?.value ?? input;
    setInput("");
    const result = await createConversation(mode);
    if (!result.success || !result.conversationId) {
      const typedDuringWait = inputRef.current?.value ?? "";
      setInput(draft + typedDuringWait);
      setError(result.error ?? "Could not start a conversation.");
      return;
    }
    const summary: ConversationSummary = {
      id: result.conversationId,
      title: "New conversation",
      mode,
      updatedAt: new Date().toISOString(),
    };
    setConversations((prev) => [summary, ...prev]);
    setSelectedId(summary.id);
    setMessages([]);
    inputRef.current?.focus();
  }

  async function sendMessage() {
    // P4 — read the box's live text at send time, not the React
    // state snapshot: state can lag the box by one keystroke when
    // the student types fast and hits Enter.
    const question = questionAtSendTime(inputRef.current?.value, input);
    if (question === "" || sending) return;
    if (!connected) {
      setError("AI Copilot is not connected yet — add a Gemini API key to enable it.");
      return;
    }
    setError(null);
    setSending(true);
    // P4 — mode lock: for an existing conversation the mode sent is
    // always the mode stored on that conversation, never the picker's
    // local state, so the interface and the stored data agree.
    const storedMode = selectedId
      ? conversations.find((c) => c.id === selectedId)?.mode
      : undefined;
    const modeToSend = resolveModeToSend(selectedId, storedMode, mode);
    if (modeToSend !== mode) setMode(modeToSend);
    const userMessage: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content: question,
      toolNames: [],
      toolCalls: null,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");

    try {
      const response = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedId ?? undefined,
          mode: modeToSend,
          message: question,
        }),
      });
      const data = (await response.json()) as {
        ok: boolean;
        reply?: string;
        conversationId?: string;
        toolCalls?: unknown;
        error?: string;
        message?: string;
      };
      if (!data.ok || !data.reply) {
        setError(data.message ?? "The AI Copilot could not answer. Please try again.");
        return;
      }
      const assistantMessage: ChatMessage = {
        id: `local-assistant-${Date.now()}`,
        role: "assistant",
        content: data.reply,
        toolNames: toolNamesFrom(data.toolCalls),
        toolCalls: data.toolCalls ?? null,
      };
      setMessages((prev) => [...prev, assistantMessage]);
      if (data.conversationId && data.conversationId !== selectedId) {
        const summary: ConversationSummary = {
          id: data.conversationId,
          title: question.slice(0, 80),
          mode: modeToSend,
          updatedAt: new Date().toISOString(),
        };
        setConversations((prev) => [
          summary,
          ...prev.filter((c) => c.id !== data.conversationId),
        ]);
        setSelectedId(data.conversationId);
      }
    } catch {
      setError("Could not reach the AI Copilot. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  async function saveNote(message: ChatMessage) {
    const firstQuestion = messages.find((m) => m.role === "user")?.content ?? "Copilot note";
    const result = await saveResponseAsNote(firstQuestion, message.content);
    if (!result.success) {
      setError(result.error ?? "Could not save this note.");
      return;
    }
    setNoteSavedIds((prev) => new Set(prev).add(message.id));
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 2000);
    } catch {
      setError("Could not copy this response.");
    }
  }

  async function submitRename(id: string) {
    const result = await renameConversation(id, renameValue);
    if (!result.success) {
      setError(result.error ?? "Could not rename this conversation.");
      return;
    }
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: renameValue.trim().slice(0, 80) } : c))
    );
    setRenamingId(null);
  }

  async function confirmDelete(id: string) {
    const result = await deleteConversation(id);
    if (!result.success) {
      setError(result.error ?? "Could not delete this conversation.");
      return;
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
      setMessages([]);
    }
    setConfirmingDeleteId(null);
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">AI Tutor</h1>
        <p className="text-muted-foreground">
          Ask questions, solve problems, and revise — with every number checked by a real
          Elecora calculator.
        </p>
      </div>

      {!connected && (
        <Card>
          <CardContent className="flex flex-col gap-3 p-5">
            <p className="font-medium">AI Copilot is not connected yet</p>
            <p className="text-sm text-muted-foreground">
              Add a Gemini API key to enable the AI Tutor. Until then, you can still browse your
              saved conversations below and use everything else on Elecora.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/calculators" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Browse calculators
              </Link>
              <Link href="/learn" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Read the lessons
              </Link>
              <Link href="/quizzes" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Practise with quizzes
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">Mode</p>
        <ModeSelector
          modes={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          aria-label="Copilot mode"
          disabled={messages.length > 0}
        />
        {messages.length > 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Mode is set for this conversation — start a new chat to use another mode.
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{selectedMode.description}</p>
        )}
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Conversation list */}
        <aside className="w-full shrink-0 lg:w-72">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">Conversations</h2>
            <Button size="sm" variant="outline" onClick={startNewConversation} disabled={!connected}>
              <Plus className="mr-1 h-4 w-4" /> New chat
            </Button>
          </div>
          {conversations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No conversations yet. Ask your first question below.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <Card
                    className={cn(
                      "cursor-pointer transition-colors hover:border-primary/50",
                      selectedId === conversation.id && "border-primary"
                    )}
                    onClick={() => void selectConversation(conversation.id)}
                  >
                    <CardContent className="flex items-start justify-between gap-2 p-3">
                      <div className="min-w-0">
                        {renamingId === conversation.id ? (
                          <Input
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void submitRename(conversation.id);
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            aria-label="Conversation title"
                          />
                        ) : (
                          <>
                            <p className="truncate text-sm font-medium">{conversation.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {COPILOT_MODES.find((m) => m.id === conversation.mode)?.name ??
                                conversation.mode}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
                        {renamingId === conversation.id ? (
                          <Button size="sm" variant="outline" onClick={() => void submitRename(conversation.id)}>
                            Save
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Rename conversation"
                            onClick={() => {
                              setRenamingId(conversation.id);
                              setRenameValue(conversation.title);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {confirmingDeleteId === conversation.id ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => void confirmDelete(conversation.id)}
                          >
                            Delete?
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Delete conversation"
                            onClick={() => setConfirmingDeleteId(conversation.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Chat */}
        <section className="min-w-0 flex-1">
          <Card>
            <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
              {loadingMessages ? (
                <p className="text-sm text-muted-foreground">Loading conversation…</p>
              ) : messages.length === 0 ? (
                <div className="flex flex-col gap-2 py-8 text-center">
                  <p className="font-medium">Ask the {selectedMode.name} anything</p>
                  <p className="text-sm text-muted-foreground">
                    Try a question, a problem with numbers, or a concept you want explained.
                    Numbers are always checked with a real calculator.
                  </p>
                </div>
              ) : (
                <ul className="flex flex-col gap-4">
                  {messages.map((message) => {
                    // The badge is driven by the stored tool-call status,
                    // never by the model's words (P1+P5).
                    const calcStatus =
                      message.role === "assistant"
                        ? deriveCalculationStatus(message.toolCalls)
                        : { verified: [], failed: [] };
                    const otherTools = message.toolNames.filter((tool) => tool !== "calculate");
                    return (
                      <li
                        key={message.id}
                        className={cn(
                          "flex flex-col gap-1 rounded-lg p-3",
                          message.role === "user"
                            ? "self-end bg-primary text-primary-foreground"
                            : "self-start bg-muted"
                        )}
                      >
                        {/* P1 — assistant replies render as Markdown + maths;
                            user messages stay plain text so a student's own
                            "$5" is never re-interpreted as maths. */}
                        {message.role === "assistant" ? (
                          <ChatMessageContent content={message.content} />
                        ) : (
                          <p className="whitespace-pre-wrap break-words text-sm">{message.content}</p>
                        )}
                        {message.role === "assistant" && (
                          <div className="mt-1 flex flex-col gap-2">
                            {calcStatus.verified.map((calc) => (
                              <div key={`${calc.slug}-${calc.value}`} className="flex flex-col gap-0.5">
                                <Badge variant="success">✓ Verified calculation</Badge>
                                <p className="text-sm font-medium">
                                  {calc.label ? `${calc.label}: ` : ""}
                                  {calc.value}
                                  {calc.unit ? ` ${calc.unit}` : ""}
                                  {" — "}
                                  {calc.formula}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {calc.calculator}
                                  {formatCalculationInputs(calc.inputs) !== "" &&
                                    ` · inputs: ${formatCalculationInputs(calc.inputs)}`}
                                </p>
                              </div>
                            ))}
                            {calcStatus.failed.map((failure, index) => (
                              <div key={`failed-${index}`} className="flex flex-col gap-0.5">
                                <Badge variant="destructive">Calculation failed</Badge>
                                <p className="text-xs text-muted-foreground">{failure.error}</p>
                              </div>
                            ))}
                            {calcStatus.verified.length === 0 && calcStatus.failed.length === 0 && (
                              <p className="text-xs text-muted-foreground">
                                AI explanation — not a verified calculation
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {otherTools.length > 0 && (
                                <span className="flex gap-1">
                                  {otherTools.map((tool) => (
                                    <Badge key={tool} variant="secondary">
                                      {tool}
                                    </Badge>
                                  ))}
                                </span>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void copyMessage(message)}
                              >
                                {copiedId === message.id ? (
                                  <Check className="mr-1 h-4 w-4" />
                                ) : (
                                  <Copy className="mr-1 h-4 w-4" />
                                )}
                                {copiedId === message.id ? "Copied" : "Copy"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={noteSavedIds.has(message.id)}
                                onClick={() => void saveNote(message)}
                              >
                                <BookmarkPlus className="mr-1 h-4 w-4" />
                                {noteSavedIds.has(message.id) ? "Saved as note" : "Save as note"}
                              </Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {messages.length > 0 && !sending && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">Suggested follow-ups</p>
                  <div className="flex flex-wrap gap-2">
                    {followUps.map((question) => (
                      <Button
                        key={question}
                        size="sm"
                        variant="outline"
                        disabled={!connected}
                        onClick={() => {
                          setInput(question);
                          inputRef.current?.focus();
                        }}
                      >
                        {question}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                  {error}
                </p>
              )}

              <div className="flex flex-col gap-2">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={3}
                  placeholder={
                    connected
                      ? `Ask the ${selectedMode.name}… (Enter to send, Shift+Enter for a new line)`
                      : "AI Copilot is not connected yet — add a Gemini API key to enable chat."
                  }
                  disabled={!connected || sending}
                  aria-label="Your question"
                  className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <div className="flex justify-end">
                  <Button onClick={() => void sendMessage()} disabled={!connected || sending || input.trim() === ""}>
                    <Send className="mr-2 h-4 w-4" />
                    {sending ? "Thinking…" : "Send"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
