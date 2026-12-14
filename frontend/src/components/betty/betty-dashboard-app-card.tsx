"use client";

import Link from "next/link";
import { LayoutDashboard } from "lucide-react";
import { useTranslations } from "next-intl";

import { Card } from "@/components/ui";
import { ROUTES } from "@/lib/constants";

/** Betty's built-in dashboard, listed beside pages published by agents. */
export function BettyDashboardAppCard() {
  const t = useTranslations("artifacts");
  const tc = useTranslations("common");
  const title = t("bettyDashboard.title");

  return (
    <Card className="peek-card group hover:border-foreground/20 relative flex h-full flex-col overflow-hidden">
      <Link
        href={ROUTES.BETTY_APP}
        className="focus-visible:ring-ring absolute inset-0 rounded-2xl outline-none focus-visible:ring-2"
        aria-label={tc("openNamed", { name: title })}
      />
      <div className="bg-muted/40 text-muted-foreground pointer-events-none flex h-40 items-center justify-center">
        <LayoutDashboard className="size-12" aria-hidden />
      </div>
      <div className="pointer-events-none relative flex flex-1 flex-col gap-1.5 p-4 pt-3.5">
        <span className="text-foreground truncate text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{t("bettyDashboard.description")}</span>
      </div>
    </Card>
  );
}
