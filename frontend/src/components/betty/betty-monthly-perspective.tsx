import { createElement, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import {
  MONTHLY_PERSPECTIVE_EDITION,
  type MonthlyPerspectiveNode,
  type MonthlyPerspectiveText,
} from "@/lib/betty/monthly-perspective-edition";

type Classes = Record<string, string>;
type Translate = ReturnType<typeof useTranslations>;
// The copy tree holds keys as plain strings, so each one is narrowed to a message key where it is used.
type MessageKey = Parameters<Translate>[0];

/** Parses an inline style string. Custom properties keep their name; other names become camelCase. */
export function parseInlineStyle(style: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const segment of style.split(";")) {
    const colon = segment.indexOf(":");
    if (colon === -1) continue;
    const name = segment.slice(0, colon).trim();
    const prop = name.startsWith("--")
      ? name
      : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[prop] = segment.slice(colon + 1).trim();
  }
  return out as CSSProperties;
}

function mapClassName(className: string | undefined, classes: Classes): string | undefined {
  if (className === undefined) return undefined;
  const mapped = className.split(/\s+/).flatMap((token) => classes[token] ?? []);
  return mapped.length > 0 ? mapped.join(" ") : undefined;
}

function renderChild(
  child: MonthlyPerspectiveNode | MonthlyPerspectiveText,
  t: Translate,
  classes: Classes,
): ReactNode {
  if ("tag" in child) return renderNode(child, t, classes);
  const copy = t.rich(child.key as MessageKey, {
    b: (chunks) => <b>{chunks}</b>,
    span: (chunks) => <span>{chunks}</span>,
    br: () => <br />,
  });
  if (child.spanClassName === undefined) return copy;
  return <span className={mapClassName(child.spanClassName, classes)}>{copy}</span>;
}

function renderNode(node: MonthlyPerspectiveNode, t: Translate, classes: Classes): ReactNode {
  const kids = (node.children ?? []).map((child) => renderChild(child, t, classes));
  return createElement(
    node.tag,
    {
      className: mapClassName(node.className, classes),
      id: node.id,
      href: node.href,
      role: node.role,
      scope: node.scope,
      style: node.style === undefined ? undefined : parseInlineStyle(node.style),
      "aria-hidden": node["aria-hidden"],
      "aria-labelledby": node["aria-labelledby"],
      "aria-label":
        node.ariaLabelKey === undefined ? undefined : t(node.ariaLabelKey as MessageKey),
      "data-tour": node.tag === "h1" ? "betty-monthly-perspective" : undefined,
    },
    ...kids,
  );
}

/** The Monthly perspective body. Its structure comes from the copy tree and its words from the catalog. */
export function BettyMonthlyPerspective({ classes }: { classes: Classes }) {
  const t = useTranslations();
  const kids = (MONTHLY_PERSPECTIVE_EDITION.children ?? []).map((child) =>
    renderChild(child, t, classes),
  );
  const gated = createElement(
    "p",
    { key: "figures-gated" },
    t("betty.monthlyPerspective.figures.gated" as MessageKey),
  );
  return createElement("div", { className: classes.edition }, gated, ...kids);
}
