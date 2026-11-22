/**
 * What's new: how many updates the dropdown shows, and how the page groups the full list.
 *
 * Entries come from `whats-new.json`. The copy for each id lives in `messages/en.json`
 * under `betty.whatsNew.updates`.
 */

/** One entry of `whats-new.json`. */
export type WhatsNewUpdate = { id: number; kind: string; date: string };

/** The dropdown's Updates tab shows this many; the page shows all. */
export const DROPDOWN_UPDATE_COUNT = 5;

const newestFirst = (a: WhatsNewUpdate, b: WhatsNewUpdate) =>
  b.date.localeCompare(a.date) || b.id - a.id;

export function latestUpdates(updates: readonly WhatsNewUpdate[], count: number): WhatsNewUpdate[] {
  return [...updates].sort(newestFirst).slice(0, Math.max(0, count));
}

/** The UTC midnight that a `YYYY-MM-DD` date names, or null when it names no real day. */
export function parseUpdateDate(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** One month of updates. `key` is `YYYY-MM`, or null for entries without a usable date. */
export type UpdateMonth = { key: string | null; updates: WhatsNewUpdate[] };

/**
 * Months newest first, each with its updates newest first. Entries without a usable date
 * form a last group with `key: null`, ordered by id, because their dates say nothing about
 * when they shipped.
 */
export function groupUpdatesByMonth(updates: readonly WhatsNewUpdate[]): UpdateMonth[] {
  const months: UpdateMonth[] = [];
  const byKey = new Map<string, UpdateMonth>();
  const undated: WhatsNewUpdate[] = [];
  for (const update of [...updates].sort(newestFirst)) {
    const parsed = parseUpdateDate(update.date);
    if (parsed === null) {
      undated.push(update);
      continue;
    }
    const key = parsed.toISOString().slice(0, 7);
    let month = byKey.get(key);
    if (month === undefined) {
      month = { key, updates: [] };
      byKey.set(key, month);
      months.push(month);
    }
    month.updates.push(update);
  }
  if (undated.length > 0) {
    months.push({ key: null, updates: undated.sort((a, b) => b.id - a.id) });
  }
  return months;
}
