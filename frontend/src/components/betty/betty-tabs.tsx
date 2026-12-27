"use client";

import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";

export type BettyTab<Id extends string = string> = {
  id: Id;
  label: string;
  icon?: LucideIcon;
  /** A total shown as a badge after the label. */
  count?: string;
};

/** betty-next's underlined tab strip: one tab stop, arrow keys move and select, wide strips scroll. */
export function BettyTabs<Id extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly BettyTab<Id>[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !tab) return;
    const right = tab.offsetLeft + tab.offsetWidth;
    if (tab.offsetLeft < list.scrollLeft) list.scrollLeft = tab.offsetLeft - 16;
    else if (right > list.scrollLeft + list.clientWidth)
      list.scrollLeft = right - list.clientWidth + 16;
  }, [value]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next]!.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div
      ref={strip}
      role="tablist"
      tabIndex={-1}
      aria-label={label}
      className="betty-tabs"
      onKeyDown={move}
    >
      {tabs.map(({ id, label: text, icon: Icon, count }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={id === value}
          tabIndex={id === value ? 0 : -1}
          onClick={() => onChange(id)}
        >
          {Icon ? <Icon aria-hidden="true" /> : null}
          {text}
          {count ? <span className="betty-tab-count">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}
