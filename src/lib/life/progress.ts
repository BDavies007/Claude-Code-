import type { Goal, Measure, MeasureEntry } from "@/lib/types/database";
import { addMonths, daysBetween } from "@/lib/dates";

/** The planning horizons, in months. */
export const HORIZONS = [3, 6, 9, 12, 18, 24] as const;

// ── Values ──────────────────────────────────────────────────────────

/** "31:20" → 1880, "1:02:03" → 3723. A bare number is read as minutes. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  const m = t.match(/^(?:(\d+):)?(\d{1,3}):([0-5]\d)$/);
  if (!m) return null;
  if (m[1] !== undefined && Number(m[2]) > 59) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

export function formatValue(
  measure: Pick<Measure, "kind" | "unit">,
  value: number,
): string {
  if (measure.kind === "duration") return formatDuration(value);
  if (measure.kind === "yes_no") return value ? "Yes" : "No";
  const n = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(
    value,
  );
  if (!measure.unit) return n;
  return /^[£$€]$/.test(measure.unit) ? `${measure.unit}${n}` : `${n} ${measure.unit}`;
}

// ── Reading a measure ───────────────────────────────────────────────

/** Oldest first; ties settle by when they were recorded. */
function ordered(entries: MeasureEntry[]): MeasureEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.entry_date.localeCompare(b.entry_date) ||
      a.created_at.localeCompare(b.created_at),
  );
}

/** Entries of one measure dated within [from, to]. */
export function entriesFor(
  measure: Measure,
  entries: MeasureEntry[],
  from: string | null,
  to: string,
): MeasureEntry[] {
  return ordered(
    entries.filter(
      (e) =>
        e.measure_id === measure.id &&
        e.entry_date <= to &&
        (!from || e.entry_date >= from),
    ),
  );
}

/** Combine entries the way the measure asks for. Null when there are none. */
export function summarise(
  measure: Pick<Measure, "summary" | "direction">,
  entries: MeasureEntry[],
): number | null {
  if (!entries.length) return null;
  const values = entries.map((e) => e.value);
  if (measure.summary === "total") return values.reduce((a, b) => a + b, 0);
  if (measure.summary === "best") {
    return measure.direction === "down"
      ? values.reduce((a, b) => Math.min(a, b))
      : values.reduce((a, b) => Math.max(a, b));
  }
  return ordered(entries)[entries.length - 1].value;
}

/** A yes/no measure with no weekly target is a commitment kept every day. */
export function isDailyCommitment(m: Measure): boolean {
  return m.kind === "yes_no" && !m.weekly_target;
}

export interface Streak {
  /** Days since the start, or since the last "no". The start day is day 1. */
  days: number;
  /** How many of those days have a "yes" recorded. */
  confirmed: number;
  lastSlip: string | null;
}

export function streak(
  measure: Measure,
  entries: MeasureEntry[],
  today: string,
): Streak {
  const mine = entriesFor(measure, entries, measure.started_on, today);
  // The last entry of a day wins, so a correction replaces an earlier answer.
  const byDay = new Map(mine.map((e) => [e.entry_date, e.value]));
  const slips = [...byDay].filter(([, v]) => v === 0).map(([d]) => d);
  const lastSlip = slips.length ? slips[slips.length - 1] : null;
  const days = lastSlip
    ? daysBetween(lastSlip, today)
    : Math.max(0, daysBetween(measure.started_on, today) + 1);
  const confirmed = [...byDay].filter(
    ([d, v]) => v > 0 && (!lastSlip || d > lastSlip),
  ).length;
  return { days, confirmed, lastSlip };
}

export interface WeekResult {
  count: number;
  value: number | null;
  /** Progress against weekly_target, when there is one. */
  done: number;
  met: boolean | null;
}

export function weekResult(
  measure: Measure,
  entries: MeasureEntry[],
  week: { start: string; end: string },
): WeekResult {
  const mine = entriesFor(measure, entries, week.start, week.end);
  const done =
    measure.kind === "yes_no"
      ? new Set(mine.filter((e) => e.value > 0).map((e) => e.entry_date)).size
      : measure.summary === "total"
        ? (summarise(measure, mine) ?? 0)
        : mine.length;
  return {
    count: mine.length,
    value: summarise(measure, mine),
    done,
    met: measure.weekly_target ? done >= measure.weekly_target : null,
  };
}

// ── Goals ───────────────────────────────────────────────────────────

export type Pace =
  | "met"
  | "on_track"
  | "behind"
  | "missed"
  | "no_data"
  | "not_measured";

export interface GoalProgress {
  pace: Pace;
  /** 0–1 towards the target; null when it can't be worked out. */
  fraction: number | null;
  /** Where it stands, in words. */
  text: string;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function goalProgress(
  goal: Goal,
  measure: Measure | undefined,
  entries: MeasureEntry[],
  today: string,
): GoalProgress {
  const span = daysBetween(goal.start_date, goal.target_date);
  const elapsed = span
    ? clamp(daysBetween(goal.start_date, today) / span)
    : 1;
  const overdue = today > goal.target_date;

  if (goal.status === "achieved") {
    return { pace: "met", fraction: 1, text: goal.status_note ?? "Achieved" };
  }
  if (!measure) {
    return {
      pace: overdue ? "missed" : "not_measured",
      fraction: null,
      text: goal.status_note ?? "No measure yet",
    };
  }

  if (isDailyCommitment(measure)) {
    const s = streak(measure, entries, today);
    const slipped = s.lastSlip !== null && s.lastSlip >= goal.start_date;
    const text =
      `Day ${s.days}, ${s.confirmed} confirmed` +
      (slipped ? `. Restarted after ${s.lastSlip}` : "");
    if (goal.target_value) {
      const met = s.days >= goal.target_value;
      return {
        pace: met ? "met" : overdue ? "missed" : "on_track",
        fraction: clamp(s.days / goal.target_value),
        text,
      };
    }
    return {
      pace: slipped ? "behind" : overdue ? "met" : "on_track",
      fraction: elapsed,
      text,
    };
  }

  const all = entriesFor(measure, entries, null, today);
  const since = all.filter((e) => e.entry_date >= goal.start_date);
  // "Latest" carries over from before the goal; "best" and "total" start afresh.
  const pool = measure.summary === "latest" ? all : since;
  const current = summarise(measure, pool);
  if (current === null) {
    return {
      pace: overdue ? "missed" : "no_data",
      fraction: null,
      text:
        goal.target_value === null
          ? "Nothing recorded yet"
          : `Nothing recorded yet. Target ${formatValue(measure, goal.target_value)}`,
    };
  }
  if (goal.target_value === null) {
    return {
      pace: overdue ? "missed" : "not_measured",
      fraction: null,
      text: `Now ${formatValue(measure, current)}, no target set`,
    };
  }

  const target = goal.target_value;
  const down = measure.direction === "down";
  const met = down ? current <= target : current >= target;
  const baseline =
    goal.baseline_value ?? (measure.summary === "total" ? 0 : all[0].value);
  const fraction = met
    ? 1
    : target === baseline
      ? 0
      : clamp((current - baseline) / (target - baseline));
  return {
    pace: met
      ? "met"
      : overdue
        ? "missed"
        : fraction >= elapsed - 0.1
          ? "on_track"
          : "behind",
    fraction,
    text: `${formatValue(measure, current)} against ${formatValue(measure, target)}`,
  };
}

/** The first horizon that reaches the goal's date, or null if beyond them all. */
export function horizonOf(targetDate: string, today: string): number | null {
  return HORIZONS.find((h) => targetDate <= addMonths(today, h)) ?? null;
}

export const PACE_LABEL: Record<Pace, string> = {
  met: "Met",
  on_track: "On track",
  behind: "Behind",
  missed: "Missed",
  no_data: "No entries yet",
  not_measured: "Not measured",
};
