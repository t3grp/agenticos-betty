import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { BettyShell } from "@/components/betty/betty-shell";
import { BettyMarket } from "@/components/betty/betty-market";
import messages from "../../../frontend/messages/en.json";
import "@/app/globals.css";
import "@/app/[locale]/(dashboard)/betty/betty.css";

const moduleId = window.location.pathname.includes("clients")
  ? "clients"
  : "pipeline";
createRoot(document.getElementById("root")!).render(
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
      SYNTHETIC DATA — {moduleId === "clients" ? "Clients" : "Pipeline"} native
      preview. Invented aggregates only.
    </div>
    <BettyShell>
      <BettyMarket moduleId={moduleId} />
    </BettyShell>
  </NextIntlClientProvider>,
);
