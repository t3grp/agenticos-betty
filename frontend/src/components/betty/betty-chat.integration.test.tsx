import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, expect, it, vi } from "vitest";

import { initialCall } from "@/lib/voice/call-reducer";
import { useAgentSelectionStore, useConversationStore } from "@/stores";

import { BettyChat } from "./betty-chat";

/**
 * Ask Betty through the real agent and conversation hooks and the real chat
 * container. Only the network is replaced, so what is under test is whether the
 * page itself opens the thread its address names. The sidebar that opens `?id=`
 * on the other chat pages is not mounted here, and nothing else on this page
 * would open it.
 */

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  apiClient: { get, post, upload: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  ApiError: class extends Error {},
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The address is the page's own URL, so a test sets it with `history.replaceState`
// and the search params follow it, as they do in the app.
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/betty/chat",
  useParams: () => ({}),
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));
vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({
    isConnected: true,
    connect: vi.fn(),
    disconnect: vi.fn(),
    sendMessage: vi.fn(),
  }),
}));
vi.mock("@/hooks/use-voice-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-voice-session")>()),
  useVoiceSession: () => ({
    call: initialCall,
    localStream: null,
    remoteStream: null,
    start: vi.fn(),
    end: vi.fn(),
    setMuted: vi.fn(),
    pressToTalk: vi.fn(),
    decide: vi.fn(),
    dismissUnavailable: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("@/components/ui/voice-glow", () => ({
  useMicrophone: () => ({
    stream: null,
    state: "idle",
    error: null,
    supported: true,
    start: vi.fn(),
    stop: vi.fn(),
  }),
}));

const SIGNED_IN = { id: "u-1", email: "reviewer@example.test", full_name: "Test reviewer" };
const BETTY = {
  id: "b2",
  name: "Betty",
  slug: "betty",
  status: "published",
  has_avatar: false,
  is_archived: false,
  categories: [],
  tags: [],
};
const CONVERSATION = {
  id: "c9",
  title: "Headcount question",
  created_at: "2026-11-21T00:00:00Z",
  updated_at: "2026-11-21T00:05:00Z",
  is_archived: false,
  agents: [{ id: "b2", slug: "betty", name: "Betty", has_avatar: false }],
};
const ANSWER = {
  id: "m-1",
  conversation_id: "c9",
  role: "assistant",
  content: "Headcount in the Singapore scope rose 3% between the two dated snapshots.",
  created_at: "2026-11-21T00:05:00Z",
  agent_id: "b2",
};
const TRANSCRIPT = "/conversations/c9/messages?latest=true&limit=101&top_level_only=true";

/** What the platform answers for the endpoints this page reads; anything else is empty. */
function answer(url: string): Promise<unknown> {
  if (url.startsWith("/auth/me")) return Promise.resolve({ ...SIGNED_IN, access_token: "t-1" });
  if (url === "/me/permissions") {
    return Promise.resolve({
      organization_id: "org-1",
      role: "member",
      is_app_admin: false,
      permissions: [],
    });
  }
  if (url === "/conversations/background-tasks") return Promise.resolve([]);
  if (url === "/agents") return Promise.resolve({ items: [BETTY], total: 1 });
  if (url.startsWith("/conversations?")) {
    return Promise.resolve({ items: [CONVERSATION], total: 1 });
  }
  if (url === TRANSCRIPT) return Promise.resolve({ items: [ANSWER], cost: null });
  return Promise.resolve({ items: [], total: 0 });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      {/* ChatContainer now mounts CurrentBrowserAdmissionProvider, which reads
          the clock through next-intl; the upstream chat tests wrap the same way. */}
      <NextIntlClientProvider locale="en" messages={{}}>
        <BettyChat />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation((url: string) => answer(url));
  post.mockResolvedValue(undefined);
  window.history.replaceState(null, "", "/");
  useAgentSelectionStore.setState({ selectedAgentId: null });
  useConversationStore.setState({ currentConversationId: null, currentMessages: [] });
});

it("opens the addressed thread and its transcript on a refresh of ?id=", async () => {
  window.history.replaceState(null, "", "/betty/chat?country=SG&sector=all&id=c9");

  renderPage();

  expect(await screen.findByText(ANSWER.content)).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith(TRANSCRIPT, expect.anything());
  expect(useConversationStore.getState().currentConversationId).toBe("c9");
  expect(post).not.toHaveBeenCalledWith("/conversations", expect.anything());
});

it("says the agent list could not be read, and retries it, when the lookup is refused", async () => {
  const user = userEvent.setup();
  let refused = true;
  get.mockImplementation((url: string) =>
    url === "/agents" && refused
      ? Promise.reject(new Error("Access could not be checked"))
      : answer(url),
  );

  renderPage();

  expect(
    await screen.findByRole("heading", { name: "Ask Betty could not be loaded" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Ask Betty isn't set up on this deployment yet" }),
  ).not.toBeInTheDocument();

  refused = false;
  await user.click(screen.getByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("button", { name: "New chat" })).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Ask Betty could not be loaded" }),
  ).not.toBeInTheDocument();
});

it("says Betty is not set up only when the list answers without a Betty agent", async () => {
  get.mockImplementation((url: string) =>
    url === "/agents" ? Promise.resolve({ items: [], total: 0 }) : answer(url),
  );

  renderPage();

  expect(
    await screen.findByRole("heading", { name: "Betty's assistant isn't set up yet" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Ask an administrator to set it up.")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("scripts/");
  expect(
    screen.queryByRole("heading", { name: "Ask Betty could not be loaded" }),
  ).not.toBeInTheDocument();
});
