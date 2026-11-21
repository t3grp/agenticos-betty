"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { ChatContainer } from "@/components/chat";
import { useAgentSelectionStore } from "@/stores";
import { useAgents } from "@/hooks/use-agents";
import { useConversations } from "@/hooks/use-conversations";
import type { AssistantPageContext } from "@/lib/assistant-page-context";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  BETTY_SEED_IDS,
  findBettyAgent,
  isBettyConversation,
  type BettySeedId,
} from "@/lib/betty/chat";

/**
 * Ask Betty, wired to the platform's chat: the seeded "Betty" agent
 * (scripts/betty-agent-seed/seed.py, whose prompt carries the Ask Betty
 * grounding guardrails) run through ChatContainer, with its conversation
 * persistence. No streaming pipeline is invented here — the platform's agent
 * run is the pipeline, and sessions are the platform's conversations.
 *
 * The page is Betty-scoped: it keeps an open Betty thread, otherwise starts
 * a fresh one addressed to Betty, and its recent list shows only threads
 * Betty answered in. A ?id= thread the loader opens is taken as addressed;
 * the list never offers a non-Betty thread.
 */
export function BettyChat() {
  const t = useTranslations("betty");
  const searchParams = useSearchParams();
  const scope = parseBettyScope(searchParams);
  const requestedId = searchParams.get("id");

  const { agents, isLoading: agentsLoading, error: agentsError } = useAgents();
  const bettyAgent = findBettyAgent(agents);
  const {
    conversations,
    currentConversationId,
    isLoading: conversationsLoading,
    selectConversation,
    startNewChat,
  } = useConversations({ agentId: bettyAgent?.id ?? null });
  const selectedAgentId = useAgentSelectionStore((state) => state.selectedAgentId);
  const selectAgent = useAgentSelectionStore((state) => state.select);

  const addressedRef = useRef<string | null>(null);
  useEffect(() => {
    if (agentsLoading || !bettyAgent) return;
    const key = `${bettyAgent.id}:${requestedId ?? ""}`;
    if (requestedId) {
      // A resumed thread: the loader in useConversations opens ?id= itself;
      // this only addresses the composer to Betty.
      if (selectedAgentId !== bettyAgent.id) selectAgent(bettyAgent.id);
      return;
    }
    // No thread addressed: keep an open Betty thread, otherwise start fresh.
    // A thread with no answer yet carries no agent, so a Betty thread opened
    // elsewhere reads as Betty when Betty is still the selected agent.
    if (conversationsLoading) return;
    const open = conversations.find((item) => item.id === currentConversationId);
    const openIsBetty =
      currentConversationId !== null &&
      (isBettyConversation(open, bettyAgent.id) || selectedAgentId === bettyAgent.id);
    if (openIsBetty) {
      if (selectedAgentId !== bettyAgent.id) selectAgent(bettyAgent.id);
      return;
    }
    if (addressedRef.current === key) return;
    addressedRef.current = key;
    void startNewChat();
    selectAgent(bettyAgent.id);
  }, [
    agentsLoading,
    bettyAgent,
    requestedId,
    conversations,
    conversationsLoading,
    currentConversationId,
    selectedAgentId,
    selectAgent,
    startNewChat,
  ]);

  const pageContext = useCallback((): AssistantPageContext | null => {
    const country = t(`scope.countries.${scope.country}`);
    const sector = t(`scope.sectors.${scope.sector}`);
    const scopeLabel =
      scope.sector === "all"
        ? t("chat.seeds.scopeAll", { country })
        : t("chat.seeds.scopeSector", { country, sector });
    return {
      path: "/betty/chat",
      title: t("chat.pageContextTitle"),
      captured_at: new Date().toISOString(),
      view: "chat",
      filters: { country: scope.country, sector: scope.sector, scope: scopeLabel },
    };
  }, [scope.country, scope.sector, t]);

  const emptyState = useCallback(
    (onPick: (prompt: string) => void) => {
      const country = t(`scope.countries.${scope.country}`);
      const sector = t(`scope.sectors.${scope.sector}`);
      const scopeLabel =
        scope.sector === "all"
          ? t("chat.seeds.scopeAll", { country })
          : t("chat.seeds.scopeSector", { country, sector });
      return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
          <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
            {t("chat.groundingNote")}
          </p>
          <div className="grid gap-2">
            {BETTY_SEED_IDS.map((id: BettySeedId) => (
              <button
                key={id}
                type="button"
                className="rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] px-4 py-3 text-left text-sm font-medium hover:border-[var(--betty-accent-500)]"
                onClick={() => onPick(t(`chat.seeds.${id}.message`, { scope: scopeLabel }))}
              >
                {t(`chat.seeds.${id}.title`)}
              </button>
            ))}
          </div>
        </div>
      );
    },
    [scope.country, scope.sector, t],
  );

  if (agentsLoading) {
    return (
      <p role="status" className="text-sm text-[var(--betty-text-muted)]">
        {t("loading")}
      </p>
    );
  }

  if (agentsError || !bettyAgent) {
    return (
      <section
        aria-labelledby="betty-chat-pending-title"
        className="grid max-w-2xl gap-3 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6"
      >
        <h1 id="betty-chat-pending-title" className="text-xl font-semibold tracking-tight">
          {t("chat.notSeeded.title")}
        </h1>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {t("chat.notSeeded.body")}
        </p>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
          <code>scripts/betty-agent-seed/seed.py</code>
        </p>
      </section>
    );
  }

  const recent = conversations.slice(0, 5);
  return (
    <div className="flex h-full min-h-[70svh] min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex min-h-9 items-center rounded-lg bg-[var(--betty-accent-500)] px-4 text-sm font-medium text-white"
          onClick={() => {
            addressedRef.current = null;
            void startNewChat();
            selectAgent(bettyAgent.id);
          }}
        >
          {t("chat.newChat")}
        </button>
        {recent.map((item) => (
          <button
            key={item.id}
            type="button"
            className="inline-flex min-h-9 max-w-64 items-center truncate rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-3 text-sm text-[var(--betty-text-muted)]"
            onClick={() => void selectConversation(item.id)}
          >
            {item.title?.trim() ? item.title : t("chat.recentUntitled")}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)]">
        <ChatContainer
          requestedConversationId={requestedId}
          agentFixed
          pageContext={pageContext}
          emptyState={emptyState}
        />
      </div>
    </div>
  );
}
