import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import enMessages from "../../../messages/en.json";
import { BettyChat } from "./betty-chat";

const state = vi.hoisted(() => ({ search: "country=SG&sector=all" }));
// Switched on by the real-catalog test below: the translator then resolves
// keys against the real `betty` messages instead of echoing the key, so a
// wrong key path (e.g. `scope.countries.SG`, which does not exist) fails
// instead of passing silently as it would under the identity mock.
const i18nState = vi.hoisted(() => ({
  real: false,
  catalog: null as Record<string, unknown> | null,
}));
i18nState.catalog = (enMessages as { betty: Record<string, unknown> }).betty;
const agentsHook = vi.hoisted(() => vi.fn());
const conversationsHook = vi.hoisted(() => vi.fn());
const selection = vi.hoisted(() => ({
  selectedAgentId: null as string | null,
  select: vi.fn(),
}));
const picked = vi.hoisted(() => [] as string[]);
const captured = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock("@/hooks/use-agents", () => ({ useAgents: agentsHook }));
vi.mock("@/hooks/use-conversations", () => ({ useConversations: conversationsHook }));
vi.mock("@/stores", () => ({
  useAgentSelectionStore: (
    selector: (state: { selectedAgentId: string | null; select: (id: string) => void }) => unknown,
  ) => selector(selection),
}));
vi.mock("@/components/chat", () => ({
  ChatContainer: (props: {
    emptyState?: (onPick: (prompt: string) => void) => React.ReactNode;
    agentFixed?: boolean;
  }) => {
    captured.props = props as unknown as Record<string, unknown>;
    return (
      <div data-testid="chat-container" data-agent-fixed={props.agentFixed ? "true" : "false"}>
        {props.emptyState?.((prompt: string) => {
          picked.push(prompt);
        })}
      </div>
    );
  },
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.search) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => {
    if (!i18nState.real || !i18nState.catalog) return key;
    let node: unknown = i18nState.catalog;
    for (const part of key.split(".")) {
      if (node && typeof node === "object") node = (node as Record<string, unknown>)[part];
      else return key;
    }
    if (typeof node !== "string") return key;
    return Object.entries(values ?? {}).reduce(
      (acc, [name, value]) => acc.replaceAll(`{${name}}`, value),
      node,
    );
  },
}));

const betty = { id: "b2", name: "Betty" };
const selectConversation = vi.fn();
const startNewChat = vi.fn().mockResolvedValue(undefined);
const fetchConversations = vi.fn();

function conversationsReturn(overrides: Record<string, unknown> = {}) {
  return {
    conversations: [],
    currentConversationId: null,
    isLoading: false,
    selectConversation,
    startNewChat,
    fetchConversations,
    ...overrides,
  };
}

beforeEach(() => {
  state.search = "country=SG&sector=all";
  i18nState.real = false;
  agentsHook.mockReset();
  conversationsHook.mockReset();
  selection.selectedAgentId = null;
  selection.select.mockReset();
  selectConversation.mockReset();
  startNewChat.mockReset();
  fetchConversations.mockReset();
  picked.length = 0;
  captured.props = null;
  agentsHook.mockReturnValue({ agents: [betty], isLoading: false, error: null });
  conversationsHook.mockReturnValue(conversationsReturn());
});

it("shows the loading state while the agent list loads", () => {
  agentsHook.mockReturnValue({ agents: [], isLoading: true, error: null });
  render(<BettyChat />);
  expect(screen.getByRole("status").textContent).toBe("loading");
});

it("shows the not-seeded panel when no Betty agent exists", () => {
  agentsHook.mockReturnValue({ agents: [], isLoading: false, error: null });
  render(<BettyChat />);
  expect(screen.getByRole("heading", { name: "chat.notSeeded.title" })).toBeTruthy();
  expect(screen.queryByTestId("chat-container")).toBeNull();
});

it("names no repo path in the not-seeded panel's visible copy", () => {
  i18nState.real = true;
  agentsHook.mockReturnValue({ agents: [], isLoading: false, error: null });
  render(<BettyChat />);
  expect(screen.getByRole("heading", { name: "Betty's assistant isn't set up yet" })).toBeTruthy();
  expect(screen.getByText("Ask an administrator to set it up.")).toBeTruthy();
  expect(document.body.textContent).not.toContain("scripts/");
});

it("shows a lookup error with a retry, not the not-seeded panel, when the agent list fails", async () => {
  const user = userEvent.setup();
  const refetchAgents = vi.fn();
  agentsHook.mockReturnValue({
    agents: [],
    isLoading: false,
    error: new Error("refused"),
    refetch: refetchAgents,
  });
  render(<BettyChat />);
  expect(screen.getByRole("heading", { name: "chat.lookupError.title" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "chat.notSeeded.title" })).toBeNull();
  expect(screen.queryByTestId("chat-container")).toBeNull();
  await user.click(screen.getByRole("button", { name: "chat.lookupError.retry" }));
  expect(refetchAgents).toHaveBeenCalledTimes(1);
});

it("keeps the chat when a refresh of the agent list fails after the agent was found", () => {
  agentsHook.mockReturnValue({
    agents: [betty],
    isLoading: false,
    error: new Error("refresh refused"),
    refetch: vi.fn(),
  });
  render(<BettyChat />);
  expect(screen.getByTestId("chat-container")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "chat.lookupError.title" })).toBeNull();
});

it("starts a fresh Betty chat when no Betty thread is open", () => {
  render(<BettyChat />);
  expect(startNewChat).toHaveBeenCalledTimes(1);
  expect(selection.select).toHaveBeenCalledWith("b2");
  const container = screen.getByTestId("chat-container");
  expect(container.dataset.agentFixed).toBe("true");
});

it("keeps an open Betty thread instead of starting a new one", () => {
  conversationsHook.mockReturnValue(
    conversationsReturn({
      conversations: [
        {
          id: "c1",
          created_at: "2026-11-21T00:00:00Z",
          updated_at: null,
          is_archived: false,
          agents: [{ id: "b2", slug: "betty", name: "Betty", has_avatar: false }],
        },
      ],
      currentConversationId: "c1",
    }),
  );
  render(<BettyChat />);
  expect(startNewChat).not.toHaveBeenCalled();
  expect(selection.select).toHaveBeenCalledWith("b2");
});

it("resumes the addressed thread without starting a new chat", () => {
  state.search = "country=SG&sector=all&id=c9";
  render(<BettyChat />);
  expect(startNewChat).not.toHaveBeenCalled();
  expect(selection.select).toHaveBeenCalledWith("b2");
  expect(captured.props?.["requestedConversationId"]).toBe("c9");
  expect(fetchConversations).toHaveBeenCalledTimes(1);
});

it("passes the Betty scope as page context", () => {
  render(<BettyChat />);
  const pageContext = captured.props?.["pageContext"] as () => {
    filters?: Record<string, string>;
  };
  expect(pageContext().filters).toMatchObject({ country: "SG", sector: "all" });
});

it("offers the three seed prompts and picks one into the composer", async () => {
  const user = userEvent.setup();
  render(<BettyChat />);
  const attention = screen.getByRole("button", { name: "chat.seeds.attention.title" });
  const gaps = screen.getByRole("button", { name: "chat.seeds.gaps.title" });
  const evidence = screen.getByRole("button", { name: "chat.seeds.evidence.title" });
  expect(attention).toBeTruthy();
  expect(gaps).toBeTruthy();
  expect(evidence).toBeTruthy();
  await user.click(attention);
  expect(picked).toEqual(["chat.seeds.attention.message"]);
});

it("lists recent Betty threads and opens one on click", async () => {
  const user = userEvent.setup();
  conversationsHook.mockReturnValue(
    conversationsReturn({
      conversations: [
        {
          id: "c1",
          title: "Headcount question",
          created_at: "2026-11-21T00:00:00Z",
          updated_at: null,
          is_archived: false,
        },
        {
          id: "c2",
          title: "",
          created_at: "2026-11-21T00:00:00Z",
          updated_at: null,
          is_archived: false,
        },
      ],
    }),
  );
  render(<BettyChat />);
  await user.click(screen.getByRole("button", { name: "Headcount question" }));
  expect(selectConversation).toHaveBeenCalledWith("c1");
  expect(screen.getByRole("button", { name: "chat.recentUntitled" })).toBeTruthy();
});

it("starts a new chat from the toolbar", async () => {
  const user = userEvent.setup();
  render(<BettyChat />);
  startNewChat.mockClear();
  await user.click(screen.getByRole("button", { name: "chat.newChat" }));
  expect(startNewChat).toHaveBeenCalledTimes(1);
  expect(selection.select).toHaveBeenCalledWith("b2");
});

it("resolves the scope label to real country and sector names", async () => {
  const user = userEvent.setup();
  i18nState.real = true;
  render(<BettyChat />);
  const pageContext = captured.props?.["pageContext"] as () => {
    filters?: Record<string, string>;
  };
  expect(pageContext().filters?.scope).toBe("Singapore workforce scope");
  await user.click(screen.getByRole("button", { name: "What needs attention first?" }));
  expect(picked).toEqual([
    "What needs attention first? For Singapore workforce scope, identify the main workforce issue, the dated evidence, and one practical next step.",
  ]);
});

it("resolves the scoped scope label for a sector scope", async () => {
  const user = userEvent.setup();
  state.search = "country=TH&sector=hps";
  i18nState.real = true;
  render(<BettyChat />);
  const pageContext = captured.props?.["pageContext"] as () => {
    filters?: Record<string, string>;
  };
  expect(pageContext().filters?.scope).toBe("Thailand H&PS workforce scope");
  await user.click(screen.getByRole("button", { name: "Where are our capability gaps?" }));
  expect(picked).toEqual([
    "Where are our capability gaps? For Thailand H&PS workforce scope, identify the best-supported gap and a practical response, with evidence dates and limitations.",
  ]);
});
