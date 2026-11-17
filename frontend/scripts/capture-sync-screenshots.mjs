import { chromium } from "@playwright/test";

const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
const output = new URL("../../betty-docs/sync-notes/screenshots/", import.meta.url);

const user = {
  id: "demo-user",
  email: "demo@example.test",
  full_name: "Demo User",
  is_active: true,
  created_at: "2026-11-10T00:00:00Z",
  onboarding_completed_at: "2026-11-01T00:00:00Z",
};

const permissions = [
  "agents:view",
  "agents:edit",
  "agents:publish",
  "agents:run",
  "workflows:view",
  "workflows:edit",
  "workflows:create",
  "workflows:run",
  "collections:view",
  "collections:edit",
  "skills:view",
  "skills:edit",
  "context:view",
  "context:edit",
  "artifacts:view",
  "artifacts:edit",
  "projects:view",
  "projects:use",
  "projects:edit",
  "connections:view",
  "connections:manage",
  "secrets:view",
  "secrets:edit",
  "mcp:manage",
  "channels:manage",
  "members:manage",
  "roles:manage",
  "org:settings",
  "runs:view",
  "tables:view",
  "betty:view",
  "tables:edit",
  "tables:create",
  "api_keys:create",
  "api_keys:manage",
  "personal:consent",
];

const agent = {
  id: "demo-agent",
  slug: "demo-agent",
  name: "Demo Agent",
  description: "A local screenshot fixture.",
  status: "draft",
  visibility: "organization",
  owner_user_id: user.id,
  current_version_id: null,
  can_run: true,
  has_avatar: false,
  draft_spec: {
    name: "Demo Agent",
    instructions: "Be helpful.",
    model_profile_id: null,
    model_settings: {},
    capabilities: [],
    collection_ids: [],
    skill_ids: [],
    context_ids: [],
    mcp_servers: [],
    subagents: [],
  },
};

const providers = [
  {
    id: "bedrock",
    name: "AWS Bedrock",
    secret_kind: "aws_credentials",
    supports_base_url: false,
    keyless: false,
    ambient: true,
    apis: [],
    native_api: null,
    regions: ["eu", "global"],
  },
  {
    id: "openai",
    name: "OpenAI",
    secret_kind: "api_key",
    supports_base_url: true,
    keyless: true,
    apis: ["chat", "responses"],
    native_api: "responses",
  },
];

const appCatalog = {
  configured: true,
  catalog_available: true,
  next_cursor: null,
  apps: [
    {
      key: "googlecalendar",
      toolkit: "googlecalendar",
      name: "Google Calendar",
      description: "Read upcoming events and meeting details.",
      category: "productivity",
      configured: true,
      availability: "ready",
      approval_required: true,
      action_count: 4,
      actions: [
        { name: "list_events", label: "List events", read_only: true },
        { name: "get_event", label: "Get event", read_only: true },
      ],
    },
    {
      key: "gmail",
      toolkit: "gmail",
      name: "Gmail",
      description: "Find and read messages relevant to your request.",
      category: "productivity",
      configured: true,
      availability: "ready",
      approval_required: true,
      action_count: 5,
      actions: [{ name: "list_messages", label: "List messages", read_only: true }],
    },
  ],
};

function responseFor(pathname) {
  if (pathname.endsWith("/auth/me")) return user;
  if (pathname.endsWith("/users/me")) return user;
  if (pathname.endsWith("/orgs")) {
    return { items: [{ id: "org-demo", name: "T3OS Demo", is_default: true }], total: 1 };
  }
  if (pathname.endsWith("/me/permissions")) {
    return {
      organization_id: "org-demo",
      user_id: user.id,
      role: "owner",
      is_app_admin: true,
      permissions: permissions.map((permission) => ({ permission, scope: "all" })),
    };
  }
  if (pathname.endsWith("/agents/ceiling")) return { limit: null, held: 1, at_limit: false };
  if (pathname.endsWith("/triggers")) return [];
  if (pathname.endsWith("/conversations/background-tasks")) return [];
  if (pathname.endsWith("/agents/demo-agent")) return agent;
  if (pathname.endsWith("/agents")) {
    return {
      items: [{ ...agent, draft_spec: undefined }],
      total: 1,
      categories: [],
      tags: [],
    };
  }
  if (pathname.endsWith("/providers/catalog")) {
    return { items: providers, total: providers.length };
  }
  if (pathname.endsWith("/providers/model-profiles")) return { items: [], total: 0 };
  if (pathname.endsWith("/secrets/purposes")) {
    return {
      items: [
        {
          id: "bedrock",
          label: "AWS Bedrock",
          category: "model_provider",
          kind: "aws_credentials",
          help_url: null,
          description: "",
          icon: "",
        },
      ],
      total: 1,
    };
  }
  if (pathname.endsWith("/secrets")) return { items: [], total: 0 };
  if (pathname.endsWith("/me/app-connections/catalog")) return appCatalog;
  if (pathname.endsWith("/me/app-connections")) return { items: [], total: 0 };
  if (pathname.endsWith("/me/mcp-connections")) return { items: [], total: 0 };
  if (pathname.endsWith("/mcp-servers/catalog")) return { items: [], total: 0 };
  if (pathname.endsWith("/roles/catalog")) return { all_permissions: permissions, roles: [] };
  if (pathname.endsWith("/me/dashboard-layout")) return null;
  if (pathname.endsWith("/me/dashboard-layout/presets")) return { items: [], total: 0 };
  return { items: [], total: 0 };
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1700 },
    deviceScaleFactor: 1,
  });
  await context.addInitScript(() => {
    localStorage.setItem(
      "auth-storage",
      JSON.stringify({
        state: {
          user: {
            id: "demo-user",
            email: "demo@example.test",
            full_name: "Demo User",
            is_active: true,
            created_at: "2026-11-10T00:00:00Z",
            onboarding_completed_at: "2026-11-01T00:00:00Z",
          },
          isAuthenticated: true,
          sessionOwnerId: "demo-user",
        },
        version: 0,
      }),
    );
    localStorage.setItem(
      "agenticos.sidebar",
      JSON.stringify({
        state: { isCollapsed: false, openGroups: ["monitoring"], closedGroups: [] },
        version: 0,
      }),
    );
  });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(120_000);
  page.setDefaultTimeout(30_000);
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(responseFor(pathname)),
    });
  });

  await page.goto(`${origin}/en/dashboard`, { waitUntil: "domcontentloaded" });
  const primaryNav = page.getByRole("navigation", { name: "Primary" });
  await primaryNav.waitFor({ state: "visible" });
  await primaryNav.getByRole("link", { name: "Betty", exact: true }).waitFor({ state: "visible" });
  await primaryNav.screenshot({
    path: new URL("betty-nav-mocked-api.png", output).pathname,
  });

  await page.goto(`${origin}/en/agents/demo-agent`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Add model" }).waitFor({ state: "visible" });
  const provider = page.getByRole("combobox", { name: "Provider" });
  await provider.click();
  await page.getByRole("option", { name: "AWS Bedrock" }).click();
  if (!(await provider.textContent())?.includes("AWS Bedrock")) {
    throw new Error("The provider picker did not select AWS Bedrock");
  }
  if (await page.getByRole("combobox", { name: "Key" }).count()) {
    throw new Error("Bedrock add-model form unexpectedly rendered a key field");
  }
  await page.locator('[data-tour="agent-model"]').screenshot({
    path: new URL("bedrock-add-model-mocked-api.png", output).pathname,
  });

  await page.goto(`${origin}/en/connectors`, { waitUntil: "domcontentloaded" });
  await page.getByText("Connect your apps", { exact: true }).waitFor({ state: "visible" });
  await page.screenshot({
    path: new URL("changed-copy-mocked-api.png", output).pathname,
    fullPage: true,
  });
  await context.close();
} finally {
  await browser.close();
}
