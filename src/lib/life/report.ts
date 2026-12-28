import type {
  Decision,
  Goal,
  JournalEntry,
  LifeArea,
  Measure,
  MeasureEntry,
  Task,
} from "@/lib/types/database";
import { addDays } from "@/lib/dates";
import {
  PACE_LABEL,
  type Pace,
  entriesFor,
  formatValue,
  goalProgress,
  isDailyCommitment,
  streak,
  summarise,
  weekResult,
} from "./progress";

export interface LifeData {
  vision: string | null;
  areas: LifeArea[];
  measures: Measure[];
  entries: MeasureEntry[];
  goals: Goal[];
  journal: JournalEntry[];
}

export interface WeeklyReport {
  week_start: string;
  week_end: string;
  /** Last day the figures cover: earlier than week_end for a part week. */
  as_of: string;
  headline: string;
  areas: Array<{
    name: string;
    goals: Array<{ title: string; target_date: string; pace: Pace; text: string }>;
    measures: Array<{ name: string; text: string; met: boolean | null }>;
  }>;
  wins: string[];
  attention: string[];
  /** Measures with nothing recorded: reported as gaps, never as zero. */
  gaps: string[];
  tasks_done: string[];
  decisions: string[];
  coming_up: string[];
  journal_days: number;
}

function describeWeek(
  m: Measure,
  entries: MeasureEntry[],
  week: { start: string; end: string },
): { text: string; met: boolean | null; empty: boolean } {
  const r = weekResult(m, entries, week);
  if (isDailyCommitment(m)) {
    const s = streak(m, entries, week.end);
    return {
      text: `Day ${s.days}. Confirmed on ${r.done} ${r.done === 1 ? "day" : "days"} this week`,
      met: r.count ? !(s.lastSlip && s.lastSlip >= week.start) : null,
      empty: r.count === 0,
    };
  }
  const parts: string[] = [];
  if (m.weekly_target) {
    const unit = m.summary === "total" && m.unit ? ` ${m.unit}` : "";
    const target =
      m.kind === "duration" && m.summary === "total"
        ? `${formatValue(m, r.done)} of ${formatValue(m, m.weekly_target)}`
        : `${r.done} of ${m.weekly_target}${unit}`;
    parts.push(target);
  }
  if (r.value !== null && m.kind !== "yes_no" && !(m.weekly_target && m.summary === "total")) {
    const word = { latest: "", best: "best ", total: "total " }[m.summary];
    parts.push(`${word}${formatValue(m, r.value)}`);
    // Compare like with like: the last recorded value before this week.
    if (m.summary !== "total") {
      const before = summarise(m, entriesFor(m, entries, null, addDays(week.start, -1)));
      if (before !== null && before !== r.value) {
        parts.push(`was ${formatValue(m, before)}`);
      }
    }
  }
  return {
    text: parts.join(", ") || "Nothing recorded",
    met: r.count ? r.met : null,
    empty: r.count === 0,
  };
}

export function buildWeeklyReport(
  data: LifeData & { tasks: Task[]; tasksDone: Task[]; decisions: Decision[] },
  week: { start: string; end: string },
  today: string,
): WeeklyReport {
  const asOf = today < week.end ? today : week.end;
  const covered = { start: week.start, end: asOf };
  const byId = new Map(data.measures.map((m) => [m.id, m]));
  const live = data.measures.filter((m) => m.is_active && m.started_on <= asOf);
  // Includes goals achieved during or after this week, so wins stay visible.
  const goals = data.goals.filter(
    (g) => (g.status === "active" || g.status === "achieved") && g.start_date <= asOf,
  );

  const wins: string[] = [];
  const attention: string[] = [];
  const gaps: string[] = [];
  let onTrack = 0;
  let judged = 0;

  const areas = data.areas
    .map((area) => ({
      name: area.name,
      goals: goals
        .filter((g) => g.area_id === area.id)
        .map((g) => {
          const p = goalProgress(
            g,
            g.measure_id ? byId.get(g.measure_id) : undefined,
            data.entries,
            asOf,
          );
          if (["met", "on_track", "behind", "missed"].includes(p.pace)) {
            judged += 1;
            if (p.pace === "met" || p.pace === "on_track") onTrack += 1;
          }
          if (p.pace === "met") wins.push(`${g.title}: ${p.text}`);
          if (p.pace === "behind" || p.pace === "missed") {
            attention.push(`${g.title} is ${PACE_LABEL[p.pace].toLowerCase()}: ${p.text}`);
          }
          return { title: g.title, target_date: g.target_date, pace: p.pace, text: p.text };
        }),
      measures: live
        .filter((m) => m.area_id === area.id)
        .map((m) => {
          const d = describeWeek(m, data.entries, covered);
          if (d.empty) gaps.push(m.name);
          else if (d.met) wins.push(`${m.name}: ${d.text}`);
          // Don't call a weekly target missed while the week is still running.
          else if (d.met === false && (asOf === week.end || isDailyCommitment(m))) {
            attention.push(`${m.name}: ${d.text}`);
          }
          return { name: m.name, text: d.text, met: d.met };
        }),
    }))
    .filter((a) => a.goals.length || a.measures.length);

  const soon = addDays(week.end, 30);
  const nextWeekEnd = addDays(week.end, 7);
  const coming_up = [
    ...data.tasks
      .filter((t) => t.due_date && t.due_date <= nextWeekEnd)
      .map((t) => `${t.title} (due ${t.due_date})`),
    ...goals
      .filter((g) => g.status === "active" && g.target_date >= asOf && g.target_date <= soon)
      .map((g) => `Goal date: ${g.title} (${g.target_date})`),
  ];

  const headline = judged
    ? `${onTrack} of ${judged} measurable goals are met or on track.`
    : goals.length
      ? "Goals are set, but nothing has been recorded against them yet."
      : "No goals set yet.";

  return {
    week_start: week.start,
    week_end: week.end,
    as_of: asOf,
    headline,
    areas,
    wins,
    attention,
    gaps,
    tasks_done: data.tasksDone.map((t) => t.title),
    decisions: data.decisions.map((d) => (d.decision ? `${d.title}: ${d.decision}` : d.title)),
    coming_up,
    journal_days: new Set(
      data.journal
        .filter((j) => j.entry_date >= week.start && j.entry_date <= asOf)
        .map((j) => j.entry_date),
    ).size,
  };
}
