import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { BettyChat } from "./betty-chat";

const state = vi.hoisted(() => ({ search: "country=SG&sector=all" }));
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
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const betty = { id: "b2", name: "Betty" };
const selectConversation = vi.fn();
const startNewChat = vi.fn().mockResolvedValue(undefined);

function conversationsReturn(overrides: Record<string, unknown> = {}) {
  return {
    conversations: [],
    currentConversationId: null,
    isLoading: false,
    selectConversation,
    startNewChat,
    ...overrides,
  };
}

beforeEach(() => {
  state.search = "country=SG&sector=all";
  agentsHook.mockReset();
  conversationsHook.mockReset();
  selection.selectedAgentId = null;
  selection.select.mockReset();
  selectConversation.mockReset();
  startNewChat.mockReset();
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
  expect(screen.getByText("scripts/betty-agent-seed/seed.py")).toBeTruthy();
  expect(screen.queryByTestId("chat-container")).toBeNull();
});

it("shows the not-seeded panel when the agent list fails", () => {
  agentsHook.mockReturnValue({ agents: [], isLoading: false, error: new Error("refused") });
  render(<BettyChat />);
  expect(screen.getByRole("heading", { name: "chat.notSeeded.title" })).toBeTruthy();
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
