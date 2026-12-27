"use client";

import {
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Library, MessageCircle, Network } from "lucide-react";
import { Link, usePathname } from "@/lib/locale-navigation";
import {
  BETTY_SEARCH_MODULES,
  bettyModuleForPath,
  bettyModulePath,
  type BettyModuleId,
} from "@/lib/betty/modules";
import { bettyScopeQuery, parseBettyScope } from "@/lib/betty/scope";
import { useCommandPaletteStore } from "@/stores/command-palette-store";
import { BettyHeader } from "./betty-header";
import { BettyModuleNav } from "./betty-module-nav";

function subscribeToPlatform(notify: () => void) {
  const timer = window.setTimeout(notify, 0);
  return () => window.clearTimeout(timer);
}
function readShortcutHint(): string | null {
  // i18n-exempt: Platform keyboard shortcut notation is fixed.
  return /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
}
const serverShortcutHint = (): null => null;
const openSearch = () => window.dispatchEvent(new Event("command-palette:open"));

/** Pages betty-next shows without its floating Ask Betty button: the chat itself and the admin pages. */
const WITHOUT_LAUNCHER: ReadonlySet<BettyModuleId> = new Set<BettyModuleId>([
  "chat",
  "settings",
  "internal",
  "architecture",
]);

/** betty-next's floating Ask Betty button. The chat is a page here, so it is a link. */
function AskBettyLauncher() {
  const t = useTranslations("betty.shell");
  const query = bettyScopeQuery(parseBettyScope(useSearchParams()));
  return (
    <Link
      href={`${bettyModulePath("chat")}?${query}`}
      className="betty-ask-launcher"
      aria-label={t("openAskBetty")}
    >
      <MessageCircle aria-hidden="true" size={20} />
    </Link>
  );
}

/** Native frame follows the frozen workspace. The existing access gate owns authorization. */
export function BettyShell({
  children,
  researchEnabled = false,
}: {
  children: ReactNode;
  researchEnabled?: boolean;
}) {
  const t = useTranslations("betty");
  const shortcutHint = useSyncExternalStore(
    subscribeToPlatform,
    readShortcutHint,
    serverShortcutHint,
  );
  const pathname = usePathname();
  const currentModule = bettyModuleForPath(pathname);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const setSearchGroup = useCommandPaletteStore((state) => state.setPageGroup);
  // Registered from inside the access gate, so Betty's labels reach only a caller who may read them.
  useEffect(() => {
    setSearchGroup({
      heading: t("sectionLabel"),
      items: BETTY_SEARCH_MODULES.map(({ module, labelKey }) => ({
        label: t(`shell.nav.${labelKey}`),
        href: bettyModulePath(module),
      })),
    });
    return () => setSearchGroup(null);
  }, [setSearchGroup, t]);
  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  return (
    <div className="betty-section betty-workspace">
      <aside
        className="betty-navigation"
        data-boardui-workspace-nav
        aria-label={t("moduleNavLabel")}
      >
        <div className="betty-navigation-inner">
          <div className="betty-brand-row">
            <div className="betty-brand">
              <span className="betty-brand-mark" aria-hidden="true">
                B
              </span>
              <span>
                <strong>{t("sectionLabel")}</strong>
                <span className="betty-brand-description">{t("shell.product")}</span>
              </span>
            </div>
            <button
              ref={toggle}
              type="button"
              className="betty-navigation-toggle"
              aria-label={t("shell.browse")}
              aria-controls={panelId}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                {open ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
          <div
            id={panelId}
            role="presentation"
            className="betty-navigation-panel"
            data-open={open}
            onClick={(event) => {
              if (open && event.target instanceof Element && event.target.closest("a[href]"))
                close();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && open) close();
            }}
          >
            <div className="betty-navigation-search">
              <label className="betty-search">
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  type="search"
                  aria-label={t("shell.search")}
                  placeholder={t("shell.search")}
                  value=""
                  readOnly
                  aria-haspopup="dialog"
                  onClick={openSearch}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      openSearch();
                    }
                  }}
                />
                {shortcutHint ? <kbd>{shortcutHint}</kbd> : null}
              </label>
            </div>
            <Suspense fallback={null}>
              <BettyModuleNav researchEnabled={researchEnabled} />
            </Suspense>
            <div className="betty-navigation-footer">
              <button type="button" disabled className="betty-nav-entry">
                <Library aria-hidden="true" size={20} />
                <span>{t("shell.library")}</span>
              </button>
              <Link
                href={bettyModulePath("data-flow")}
                className="betty-nav-entry"
                aria-current={currentModule === "data-flow" ? "page" : undefined}
              >
                <Network aria-hidden="true" size={20} />
                <span>{t("shell.how")}</span>
              </Link>
            </div>
          </div>
        </div>
      </aside>
      <section className="betty-main-pane">
        {/* betty-next gives this full-height page its own heading and no toolbar. */}
        {currentModule && currentModule !== "data-flow" ? (
          <BettyHeader moduleId={currentModule} />
        ) : null}
        <div id="main-dashboard-content" className="betty-content">
          <Suspense fallback={null}>{children}</Suspense>
        </div>
      </section>
      {currentModule && WITHOUT_LAUNCHER.has(currentModule) ? null : (
        <Suspense fallback={null}>
          <AskBettyLauncher />
        </Suspense>
      )}
    </div>
  );
}
