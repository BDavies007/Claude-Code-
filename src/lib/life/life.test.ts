import { describe, expect, it } from "vitest";
import type { Goal, LifeArea, Measure, MeasureEntry } from "@/lib/types/database";
import { readValue } from "./ops";
import {
  formatDuration,
  formatValue,
  goalProgress,
  horizonOf,
  parseDuration,
  streak,
  weekResult,
} from "./progress";
import { buildWeeklyReport } from "./report";

// Invented examples throughout.
const START = "2026-03-02"; // a Monday
const stamps = { user_id: "u", created_at: "2026-03-02T08:00:00Z", updated_at: "" };

const measure = (over: Partial<Measure>): Measure => ({
  ...stamps,
  id: "m",
  area_id: "a",
  name: "Measure",
  kind: "number",
  unit: null,
  direction: "up",
  summary: "latest",
  weekly_target: null,
  started_on: START,
  is_active: true,
  ...over,
});
const goal = (over: Partial<Goal>): Goal => ({
  ...stamps,
  id: "g",
  area_id: "a",
  measure_id: "m",
  title: "Goal",
  why: null,
  start_date: START,
  target_date: "2026-06-02",
  baseline_value: null,
  target_value: null,
  status: "active",
  status_note: null,
  ...over,
});
let n = 0;
const entry = (entry_date: string, value: number, measure_id = "m"): MeasureEntry => ({
  ...stamps,
  id: `e${++n}`,
  created_at: `2026-03-02T08:00:${String(n % 60).padStart(2, "0")}Z`,
  measure_id,
  entry_date,
  value,
  note: null,
});

describe("values", () => {
  it("reads and writes times", () => {
    expect(parseDuration("27:05")).toBe(1625);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("27:75")).toBeNull();
    expect(formatDuration(1625)).toBe("27:05");
    expect(formatDuration(3723)).toBe("1:02:03");
  });

  it("refuses values that don't fit the measure rather than guessing", () => {
    expect(() => readValue({ kind: "duration", name: "Run" }, 1625)).toThrow("m:ss");
    expect(() => readValue({ kind: "number", name: "Weight" }, "about ten")).toThrow();
    expect(() => readValue({ kind: "number", name: "Weight" }, "")).toThrow();
    expect(() => readValue({ kind: "yes_no", name: "Read" }, "maybe")).toThrow();
    expect(readValue({ kind: "number", name: "Saved" }, "£1,250.50")).toBe(1250.5);
    expect(readValue({ kind: "yes_no", name: "Read" }, "no")).toBe(0);
  });

  it("puts currency before the number and other units after", () => {
    expect(formatValue({ kind: "number", unit: "£" }, 1250)).toBe("£1,250");
    expect(formatValue({ kind: "number", unit: "kg" }, 80.5)).toBe("80.5 kg");
  });
});

describe("daily commitments", () => {
  const m = measure({ kind: "yes_no" });

  it("counts the first day as day 1 and says how many are confirmed", () => {
    expect(streak(m, [], START)).toEqual({ days: 1, confirmed: 0, lastSlip: null });
    expect(streak(m, [entry(START, 1)], "2026-03-08")).toMatchObject({ days: 7, confirmed: 1 });
  });

  it("restarts after a slip, and lets a correction undo one", () => {
    const slip = entry("2026-03-05", 0);
    expect(streak(m, [slip], "2026-03-08")).toEqual({
      days: 3,
      confirmed: 0,
      lastSlip: "2026-03-05",
    });
    expect(streak(m, [slip, entry("2026-03-05", 1)], "2026-03-08").days).toBe(7);
  });

  it("marks the goal behind after a slip, and met if it ends clean", () => {
    const g = goal({});
    expect(goalProgress(g, m, [], "2026-03-08").pace).toBe("on_track");
    expect(goalProgress(g, m, [entry("2026-03-05", 0)], "2026-03-08").pace).toBe("behind");
    expect(goalProgress(g, m, [], "2026-06-03").pace).toBe("met");
  });
});

describe("goal progress", () => {
  const run = measure({ kind: "duration", direction: "down", summary: "best" });
  const sub25 = goal({ baseline_value: 1800, target_value: 1500 });

  it("works towards lower targets", () => {
    expect(goalProgress(sub25, run, [entry("2026-03-10", 1650)], "2026-03-10")).toEqual({
      pace: "on_track",
      fraction: 0.5,
      text: "27:30 against 25:00",
    });
    expect(goalProgress(sub25, run, [entry("2026-03-10", 1499)], "2026-03-10").pace).toBe("met");
  });

  it("is behind when time has run ahead of progress, and missed after the date", () => {
    const e = [entry("2026-03-10", 1770)];
    expect(goalProgress(sub25, run, e, "2026-05-20").pace).toBe("behind");
    expect(goalProgress(sub25, run, e, "2026-06-03").pace).toBe("missed");
  });

  it("ignores bests from before the goal and entries dated after today", () => {
    const e = [entry("2026-02-01", 1400), entry("2026-04-01", 1400)];
    expect(goalProgress(sub25, run, e, "2026-03-10").pace).toBe("no_data");
  });

  it("adds up totals from zero", () => {
    const saved = measure({ summary: "total", unit: "£" });
    const g = goal({ target_value: 1000 });
    expect(
      goalProgress(g, saved, [entry("2026-03-03", 200), entry("2026-03-04", 50)], "2026-03-05"),
    ).toMatchObject({ fraction: 0.25, text: "£250 against £1,000" });
  });

  it("never claims progress that wasn't measured", () => {
    expect(goalProgress(goal({ measure_id: null }), undefined, [], "2026-03-10")).toEqual({
      pace: "not_measured",
      fraction: null,
      text: "No measure yet",
    });
  });

  it("files goals under the first horizon that reaches them", () => {
    expect(horizonOf("2026-06-02", START)).toBe(3);
    expect(horizonOf("2026-06-03", START)).toBe(6);
    expect(horizonOf("2029-01-01", START)).toBeNull();
  });
});

describe("weekly update", () => {
  const area: LifeArea = {
    ...stamps,
    id: "a",
    name: "Fitness",
    description: null,
    sort_order: 0,
  };
  const gym = measure({ id: "gym", name: "Gym", kind: "yes_no", weekly_target: 3 });
  const run = measure({
    id: "run",
    name: "10 km",
    kind: "duration",
    direction: "down",
    summary: "best",
  });
  const week = { start: "2026-03-09", end: "2026-03-15" };
  const build = (entries: MeasureEntry[], today: string) =>
    buildWeeklyReport(
      {
        vision: null,
        areas: [area],
        measures: [gym, run],
        entries,
        goals: [],
        journal: [],
        tasks: [],
        tasksDone: [],
        decisions: [],
      },
      week,
      today,
    );

  it("counts distinct days and compares with the week before", () => {
    const entries = [
      entry("2026-03-04", 3300, "run"),
      entry("2026-03-10", 3200, "run"),
      ...["2026-03-09", "2026-03-11", "2026-03-11", "2026-03-14"].map((d) => entry(d, 1, "gym")),
    ];
    expect(weekResult(gym, entries, week)).toMatchObject({ done: 3, met: true });
    const report = build(entries, "2026-03-20");
    expect(report.wins).toEqual(["Gym: 3 of 3"]);
    expect(report.areas[0].measures[1].text).toBe("best 53:20, was 55:00");
  });

  it("lists gaps instead of reporting them as failures", () => {
    const report = build([], "2026-03-20");
    expect(report.gaps).toEqual(["Gym", "10 km"]);
    expect(report.attention).toEqual([]);
  });

  it("doesn't call a weekly target missed until the week is over", () => {
    const entries = [entry("2026-03-09", 1, "gym")];
    expect(build(entries, "2026-03-12")).toMatchObject({ as_of: "2026-03-12", attention: [] });
    expect(build(entries, "2026-03-15").attention).toEqual(["Gym: 1 of 3"]);
  });
});
