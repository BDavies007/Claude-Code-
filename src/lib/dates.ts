/**
 * Calendar maths in the owner's time zone. Servers run in UTC, so "today" and
 * anything typed into a form must be resolved against APP_TIMEZONE explicitly.
 * Dates are plain `YYYY-MM-DD` strings; only timestamps carry a time zone.
 */
export const APP_TIMEZONE =
  process.env.NEXT_PUBLIC_APP_TIMEZONE || "Europe/London";

const DAY_MS = 86_400_000;

/** The calendar date at `now` in the app's time zone. */
export function todayISO(now: Date = new Date(), tz = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** True for a real `YYYY-MM-DD` calendar date (rejects 2026-02-30). */
export function isISODate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Add calendar months, clamping to the last day (31 Jan + 1 = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** The Monday-to-Sunday week containing `date`. */
export function weekOf(date: string): { start: string; end: string } {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const start = addDays(date, -((day + 6) % 7));
  return { start, end: addDays(start, 6) };
}

/** Milliseconds the zone is ahead of UTC at a given instant. */
function zoneOffset(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second,
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** `datetime-local` value (`YYYY-MM-DDTHH:mm`, wall clock) → UTC ISO string. */
export function localToUtc(local: string, tz = APP_TIMEZONE): string {
  const naive = Date.parse(`${local.slice(0, 16)}:00Z`);
  if (Number.isNaN(naive)) throw new Error("That date and time isn't valid.");
  // Two passes settle the offset either side of a clock change.
  let utc = naive - zoneOffset(new Date(naive), tz);
  utc = naive - zoneOffset(new Date(utc), tz);
  return new Date(utc).toISOString();
}

/** UTC timestamp → `datetime-local` value in the app's time zone. */
export function utcToLocal(iso: string | null, tz = APP_TIMEZONE): string {
  if (!iso) return "";
  const at = new Date(iso);
  return new Date(at.getTime() + zoneOffset(at, tz)).toISOString().slice(0, 16);
}

export function hourNow(now: Date = new Date(), tz = APP_TIMEZONE): number {
  return Number(utcToLocal(now.toISOString(), tz).slice(11, 13));
}
