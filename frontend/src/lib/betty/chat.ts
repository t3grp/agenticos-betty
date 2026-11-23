/**
 * Ask Betty in BettyOS: the seeded AgenticOS agent behind /betty/chat.
 *
 * Source: betty-next's Ask Betty (components/betty/views/ask-betty-view.tsx,
 * lib/betty/copilot-suggestions.ts, lib/betty/ask-betty-page-context.ts).
 * Betty Next runs its own streaming turn pipeline (app/api/ask-betty/,
 * runAskBettyTurn) with grounding guardrails (grounding-guardrail.ts) and
 * per-session persistence (chat-sessions.ts). None of that backend exists in
 * agenticos-betty, so this surface wires the platform's own chat instead:
 * the "Betty" agent seeded by scripts/betty-agent-seed/seed.py, whose prompt
 * carries the Ask Betty grounding guardrails, run through the platform's
 * agent-run infrastructure (ChatContainer) with its conversation persistence.
 * No streaming pipeline is invented here; the platform's is the pipeline.
 */

import type { Conversation } from "@/types/conversation";

// i18n-exempt: the seeded agent's name is a data key, matched against the
// agent list, not UI copy.
export const BETTY_AGENT_NAME = "Betty";

/** The seeded Betty agent, matched by name. Nothing else identifies it: the seed script matches by name too. */
export function findBettyAgent(agents: readonly { id: string; name: string }[]):
  | {
      id: string;
      name: string;
    }
  | undefined {
  return agents.find((agent) => agent.name === BETTY_AGENT_NAME);
}

/** A conversation Betty answered in (agents are ordered by latest use). */
export function isBettyConversation(
  conversation: Conversation | undefined,
  bettyAgentId: string,
): boolean {
  return conversation?.agents?.some((agent) => agent.id === bettyAgentId) ?? false;
}

/**
 * Seed prompts, from betty-next's buildExecutiveBettySuggestions
 * (lib/betty/copilot-suggestions.ts). The source gates the plan/market/action
 * prompts on data availability; BettyOS does not establish that availability
 * per module, so only the three prompts answerable from Tables-backed
 * evidence are offered. The messages live in the betty.chat.seeds catalog
 * with a {scope} parameter; this is the list of ids in display order.
 */
export type BettySeedId = "attention" | "gaps" | "evidence";

export const BETTY_SEED_IDS: readonly BettySeedId[] = ["attention", "gaps", "evidence"];
