"use client";

import { useSyncExternalStore } from "react";

export type AppTheme = "light" | "dark";

/** Calls back when the light or dark class changes; returns the unsubscribe. */
export function subscribeToAppTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const readTheme = (): AppTheme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";
const serverTheme = (): AppTheme | null => null;

// Betty's dark mode is the `dark` class on <html>. Null on the server, so callers render a placeholder first.
export function useAppTheme(): AppTheme | null {
  return useSyncExternalStore(subscribeToAppTheme, readTheme, serverTheme);
}
