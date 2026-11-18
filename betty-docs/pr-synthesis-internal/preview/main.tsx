import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BettyShell } from "@/components/betty/betty-shell";
import messages from "@messages";
import "@/app/globals.css";
import "@/app/[locale]/(dashboard)/betty/betty.css";

// "before" renders the base commit's page for these routes; it imports nothing this branch adds.
const moduleId = window.location.pathname.includes("internal")
  ? "internal"
  : "synthesis";
const before = new URLSearchParams(window.location.search).has("before");

async function page() {
  if (before) {
    const { BettyComingSoon } =
      await import("@/components/betty/betty-coming-soon");
    return <BettyComingSoon moduleId={moduleId} />;
  }
  if (moduleId === "internal") {
    const { BettyInternal } = await import("@/components/betty/betty-internal");
    return <BettyInternal />;
  }
  const { BettySynthesis } = await import("@/components/betty/betty-synthesis");
  return <BettySynthesis />;
}

// The shell header reads its data status through a query; with no backend it settles as unavailable.
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <NextIntlClientProvider locale="en" messages={messages}>
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 1000,
          padding: "12px 20px",
          background: "#fff3cd",
          color: "#533f03",
          font: "600 14px system-ui",
        }}
      >
        SYNTHETIC DATA — {moduleId}{" "}
        {before ? "before (base)" : "after (this branch)"} preview. Invented
        aggregates only.
      </div>
      <BettyShell>{await page()}</BettyShell>
    </NextIntlClientProvider>
  </QueryClientProvider>,
);
