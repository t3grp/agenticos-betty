import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BettyShell } from "@/components/betty/betty-shell";
import { BettyMarket } from "@/components/betty/betty-market";
import messages from "../../../frontend/messages/en.json";
import "@/app/globals.css";
import "@/app/[locale]/(dashboard)/betty/betty.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <NextIntlClientProvider locale="en" messages={messages}>
      <div style={{ position: "sticky", top: 0, zIndex: 1000, padding: "12px 20px", background: "#fff3cd", color: "#533f03", font: "600 14px system-ui" }}>
        SYNTHETIC DATA — DDSS SEA preview. Invented aggregates only.
      </div>
      <BettyShell><BettyMarket moduleId="ddss-sea" /></BettyShell>
    </NextIntlClientProvider>
  </QueryClientProvider>,
);
