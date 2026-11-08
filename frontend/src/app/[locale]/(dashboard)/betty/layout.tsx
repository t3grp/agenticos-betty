import type { ReactNode } from "react";

import "./betty.css";
import { BettyShell } from "@/components/betty/betty-shell";

export default function BettyLayout({ children }: { children: ReactNode }) {
  return <BettyShell>{children}</BettyShell>;
}
