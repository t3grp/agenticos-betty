import type { ReactNode } from "react";

import "./betty.css";
import { BettyAccessGate } from "@/components/betty/betty-access-gate";
import { BettyShell } from "@/components/betty/betty-shell";

export default function BettyLayout({ children }: { children: ReactNode }) {
  return (
    <BettyAccessGate>
      <BettyShell>{children}</BettyShell>
    </BettyAccessGate>
  );
}
