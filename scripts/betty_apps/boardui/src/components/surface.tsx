import type { HTMLAttributes } from "react";
import { cx } from "./cx";

export type SurfaceVariant = "default" | "subtle" | "elevated" | "glass" | "decision" | "inset" | "planned" | "muted";
export type SurfacePadding = "sm" | "md" | "lg";

const PADDING_CLASS: Record<SurfacePadding, string> = {
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
};

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  padding?: SurfacePadding;
  tone?: "brand";
}

/** BoardUI Surface with the Betty Next data attributes and standalone class. */
export function Surface({ variant = "default", padding, tone, className, children, ...props }: SurfaceProps) {
  return (
    <div
      {...props}
      data-slot="surface"
      data-variant={variant}
      data-boardui-surface={variant}
      data-tone={tone}
      className={cx("bui-surface", padding && PADDING_CLASS[padding], className)}
    >
      {children}
    </div>
  );
}
