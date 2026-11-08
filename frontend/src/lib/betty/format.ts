/**
 * A Betty timestamp in Singapore time, for the page footer.
 *
 * Never throws: a value that is not a date, or a locale Intl rejects, shows the
 * raw text instead of blanking the page.
 */
export function formatBettyTimestamp(locale: string, iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: "Asia/Singapore",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return iso;
  }
}
