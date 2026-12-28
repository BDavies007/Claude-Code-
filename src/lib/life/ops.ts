import { z } from "zod";
import type { Goal, LifeArea, Measure, MeasureEntry } from "@/lib/types/database";
import { addMonths, isISODate, todayISO } from "@/lib/dates";
import { formatValue, parseDuration } from "./progress";
import { maybe, must } from "./store";
import type { Recorder } from "./recorder";
import { formatDate } from "@/lib/utils";

/**
 * Everything that can be recorded about the owner's life, used by both the
 * conversation and the forms so the two can't drift apart.
 */

const isoDate = z.string().refine(isISODate, "Use a real date as YYYY-MM-DD.");
const rawValue = z.union([z.string(), z.number(), z.boolean()]);
type RawValue = z.infer<typeof rawValue>;

// ── Lookups ─────────────────────────────────────────────────────────

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

async function areaByName(rec: Recorder, name: string): Promise<LifeArea> {
  const areas = must(
    await rec.db.from("life_areas").select("*").eq("user_id", rec.userId),
  );
  return (
    areas.find((a) => same(a.name, name)) ??
    rec.insert(
      "life_areas",
      { name: name.trim(), sort_order: areas.length },
      `New area: ${name.trim()}`,
    )
  );
}

async function measures(rec: Recorder): Promise<Measure[]> {
  return must(await rec.db.from("measures").select("*").eq("user_id", rec.userId));
}

async function measureByName(rec: Recorder, name: string): Promise<Measure> {
  const active = (await measures(rec)).filter((m) => m.is_active);
  const found = active.find((m) => same(m.name, name) || m.id === name);
  if (!found) {
    throw new Error(
      `There is no active measure called "${name}". Existing: ${active.map((m) => m.name).join("; ") || "none"}.`,
    );
  }
  return found;
}

/** Turn what was typed or said into the stored number for this measure. */
export function readValue(
  m: Pick<Measure, "kind" | "name">,
  raw: RawValue,
): number {
  if (m.kind === "yes_no") {
    if (typeof raw === "boolean") return raw ? 1 : 0;
    const t = String(raw).trim().toLowerCase();
    if (["yes", "y", "true", "1"].includes(t)) return 1;
    if (["no", "n", "false", "0"].includes(t)) return 0;
    throw new Error(`"${m.name}" needs yes or no.`);
  }
  if (m.kind === "duration") {
    // A bare JSON number could mean seconds or minutes, so don't guess.
    const parsed = typeof raw === "string" ? parseDuration(raw) : null;
    if (parsed === null) {
      throw new Error(`"${m.name}" is a time: write it as m:ss or h:mm:ss.`);
    }
    return parsed;
  }
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[,£$€\s]/g, "") || NaN);
  if (typeof raw === "boolean" || !Number.isFinite(n)) {
    throw new Error(`"${m.name}" needs a number.`);
  }
  return n;
}

// ── Schemas ─────────────────────────────────────────────────────────

export const visionInput = z.object({ text: z.string().trim().min(1).max(2000) });

export const areaInput = z.object({
  name: z.string().trim().min(1).max(80),
  new_name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).nullable().optional(),
  remove: z.boolean().optional().describe("Only works when nothing uses the area"),
});

export const measureInput = z.object({
  id: z.string().optional().describe("Only when changing an existing measure"),
  area: z.string().min(1).max(80).optional().describe("Area of life; created if new"),
  name: z.string().trim().min(1).max(120).optional(),
  kind: z
    .enum(["number", "duration", "yes_no"])
    .optional()
    .describe("duration for times; yes_no for something done or kept on a day"),
  unit: z.string().max(20).nullable().optional().describe("e.g. kg, £, followers. Not for duration or yes_no"),
  direction: z.enum(["up", "down"]).optional().describe("Which way is better"),
  summary: z
    .enum(["latest", "best", "total"])
    .optional()
    .describe("latest for a running level, best for a personal best, total for amounts that add up"),
  weekly_target: rawValue
    .nullable()
    .optional()
    .describe("Times a week, or the weekly total if summary is total. Leave out for a yes_no kept every day"),
  started_on: isoDate.optional().describe("Defaults to today"),
  is_active: z.boolean().optional().describe("false retires it and keeps its history"),
});

export const goalInput = z.object({
  id: z.string().optional().describe("Only when changing an existing goal"),
  area: z.string().min(1).max(80).optional().describe("Area of life; created if new"),
  title: z.string().trim().min(1).max(200).optional(),
  why: z.string().max(1000).nullable().optional(),
  start_date: isoDate.optional().describe("Defaults to today"),
  target_date: isoDate.optional(),
  horizon_months: z
    .number()
    .int()
    .min(1)
    .max(120)
    .optional()
    .describe("Use instead of target_date, e.g. 3, 6, 9, 12, 18 or 24"),
  measure: z.string().nullable().optional().describe("Name of an existing measure that tracks it"),
  baseline_value: rawValue.nullable().optional().describe("Where the measure stands at the start"),
  target_value: rawValue.nullable().optional().describe("Leave out for a commitment kept every day"),
  status: z.enum(["active", "achieved", "paused", "dropped"]).optional(),
  status_note: z.string().max(500).nullable().optional().describe("Progress in words, for a goal with no measure"),
});

export const entryInput = z.object({
  measure: z.string().describe("Name of an existing measure"),
  value: rawValue.describe("Number, yes/no, or a time as m:ss or h:mm:ss"),
  date: isoDate.optional().describe("Defaults to today"),
  note: z.string().max(500).nullable().optional(),
});

export const entryChangeInput = z.object({
  id: z.string(),
  value: rawValue.optional(),
  date: isoDate.optional(),
  note: z.string().max(500).nullable().optional(),
});

export const journalInput = z.object({
  body: z.string().trim().min(1).max(8000),
  date: isoDate.optional().describe("Defaults to today"),
});

export const removeInput = z.object({
  type: z.enum(["entry", "journal"]),
  id: z.string(),
});

export const taskInput = z.object({
  title: z.string().trim().min(1).max(300),
  due_date: isoDate.optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).optional(),
});

// ── Operations ──────────────────────────────────────────────────────

const defined = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

function notFuture(date: string) {
  if (date > todayISO()) throw new Error("That date hasn't happened yet.");
  return date;
}

export async function saveVision(rec: Recorder, i: z.infer<typeof visionInput>) {
  await rec.update("profiles", rec.userId, { vision: i.text }, "Updated who you want to be");
}

export async function saveArea(rec: Recorder, i: z.infer<typeof areaInput>) {
  if (i.remove || i.new_name) {
    const areas = must(
      await rec.db.from("life_areas").select("*").eq("user_id", rec.userId),
    );
    const found = areas.find((a) => same(a.name, i.name));
    if (!found) throw new Error(`There is no area called "${i.name}".`);
    if (i.remove) {
      const uses = await Promise.all(
        (["goals", "measures"] as const).map((t) =>
          rec.db.from(t).select("id").eq("user_id", rec.userId).eq("area_id", found.id).limit(1),
        ),
      );
      if (uses.some((u) => must(u).length)) {
        throw new Error("Goals or measures still use that area. Move them first.");
      }
      return rec.remove("life_areas", found.id, `Removed area: ${found.name}`);
    }
    if (areas.some((a) => a.id !== found.id && same(a.name, i.new_name!))) {
      throw new Error(`There is already an area called "${i.new_name}".`);
    }
    return rec.update(
      "life_areas",
      found.id,
      defined({ name: i.new_name, description: i.description }),
      `Renamed ${found.name} to ${i.new_name}`,
    );
  }
  const area = await areaByName(rec, i.name);
  if (i.description !== undefined) {
    await rec.update("life_areas", area.id, { description: i.description }, `Described area: ${area.name}`);
  }
}

export async function saveMeasure(
  rec: Recorder,
  i: z.infer<typeof measureInput>,
): Promise<Measure> {
  const all = await measures(rec);
  const old = i.id ? all.find((m) => m.id === i.id) : undefined;
  if (i.id && !old) throw new Error("That measure doesn't exist.");
  if (!old && (!i.name || !i.area)) {
    throw new Error("A new measure needs a name and an area.");
  }

  const name = i.name ?? old!.name;
  const willBeActive = i.is_active ?? old?.is_active ?? true;
  const clash = all.find((m) => m.is_active && m.id !== old?.id && same(m.name, name));
  if (clash && willBeActive) {
    throw new Error(`You already track "${clash.name}" (id ${clash.id}).`);
  }

  const kind = i.kind ?? old?.kind ?? "number";
  if (old && kind !== old.kind) {
    const { count } = await rec.db
      .from("measure_entries")
      .select("id", { count: "exact", head: true })
      .eq("user_id", rec.userId)
      .eq("measure_id", old.id);
    if (count) throw new Error("It already has entries, so its type can't change. Retire it and add a new one.");
  }
  const summary = i.summary ?? old?.summary ?? (kind === "duration" ? "best" : "latest");

  let weekly: number | null | undefined;
  if (i.weekly_target === null || i.weekly_target === "") weekly = null;
  else if (i.weekly_target !== undefined) {
    weekly =
      kind === "duration" && summary === "total"
        ? readValue({ kind, name }, i.weekly_target)
        : readValue({ kind: "number", name: "Weekly target" }, i.weekly_target);
    if (weekly <= 0) throw new Error("A weekly target must be more than zero.");
  }

  const fields = defined({
    name: i.name,
    area_id: i.area ? (await areaByName(rec, i.area)).id : undefined,
    kind: i.kind,
    unit: i.unit,
    direction: i.direction ?? (!old && kind === "duration" ? "down" : undefined),
    summary: old ? i.summary : summary,
    weekly_target: weekly,
    started_on: i.started_on ?? (old ? undefined : todayISO()),
    is_active: i.is_active,
  });
  if (!old) return rec.insert("measures", fields, `Now tracking: ${name}`);
  const verb = i.is_active === false ? "Stopped tracking" : "Changed measure";
  return rec.update("measures", old.id, fields, `${verb}: ${name}`);
}

export async function saveGoal(
  rec: Recorder,
  i: z.infer<typeof goalInput>,
): Promise<Goal> {
  const old = i.id
    ? maybe(
        await rec.db
          .from("goals")
          .select("*")
          .eq("user_id", rec.userId)
          .eq("id", i.id)
          .maybeSingle(),
      )
    : null;
  if (i.id && !old) throw new Error("That goal doesn't exist.");
  if (!old && (!i.title || !i.area)) throw new Error("A new goal needs a title and an area.");

  const start = i.start_date ?? old?.start_date ?? todayISO();
  const target =
    i.target_date ?? (i.horizon_months ? addMonths(start, i.horizon_months) : old?.target_date);
  if (!target) throw new Error("A new goal needs a target date or a horizon in months.");
  if (target < start) throw new Error("The target date is before the start date.");

  let measure: Measure | null | undefined;
  if (i.measure === null || i.measure === "") measure = null;
  else if (i.measure) measure = await measureByName(rec, i.measure);
  const current =
    measure !== undefined
      ? measure
      : old?.measure_id
        ? (await measures(rec)).find((m) => m.id === old.measure_id) ?? null
        : null;

  const read = (raw: RawValue | null | undefined, daysIfYesNo = false) => {
    if (raw === undefined) return undefined;
    if (raw === null || raw === "") return null;
    if (!current) throw new Error("Link a measure before setting a target number.");
    // A yes/no commitment is targeted in days kept, not in yes or no.
    return daysIfYesNo && current.kind === "yes_no"
      ? readValue({ kind: "number", name: current.name }, raw)
      : readValue(current, raw);
  };
  const relinked = old && measure !== undefined && (measure?.id ?? null) !== old.measure_id;

  const fields = defined({
    title: i.title,
    area_id: i.area ? (await areaByName(rec, i.area)).id : undefined,
    why: i.why,
    start_date: start,
    target_date: target,
    measure_id: measure === undefined ? undefined : (measure?.id ?? null),
    // Old numbers mean nothing against a different measure.
    baseline_value: read(i.baseline_value) ?? (relinked || i.baseline_value === null ? null : undefined),
    target_value: read(i.target_value, true) ?? (relinked || i.target_value === null ? null : undefined),
    status: i.status,
    status_note: i.status_note,
  });
  const title = i.title ?? old!.title;
  if (!old) return rec.insert("goals", fields, `New goal: ${title}`);
  const verb =
    i.status && i.status !== old.status
      ? { active: "Reopened", achieved: "Achieved", paused: "Paused", dropped: "Dropped" }[i.status]
      : "Changed goal";
  return rec.update("goals", old.id, fields, `${verb}: ${title}`);
}

export async function logEntry(
  rec: Recorder,
  i: z.infer<typeof entryInput>,
): Promise<MeasureEntry> {
  const m = await measureByName(rec, i.measure);
  const date = notFuture(i.date ?? todayISO());
  const value = readValue(m, i.value);
  const label = `${m.name}: ${formatValue(m, value)} on ${formatDate(date)}`;

  // One yes/no answer per day: a second one is a correction.
  if (m.kind === "yes_no") {
    const [existing] = must(
      await rec.db
        .from("measure_entries")
        .select("*")
        .eq("user_id", rec.userId)
        .eq("measure_id", m.id)
        .eq("entry_date", date)
        .order("created_at", { ascending: false })
        .limit(1),
    );
    if (existing) {
      return rec.update("measure_entries", existing.id, defined({ value, note: i.note }), label);
    }
  }
  return rec.insert(
    "measure_entries",
    { measure_id: m.id, entry_date: date, value, note: i.note || null },
    label,
  );
}

export async function changeEntry(
  rec: Recorder,
  i: z.infer<typeof entryChangeInput>,
): Promise<MeasureEntry> {
  const entry = maybe(
    await rec.db
      .from("measure_entries")
      .select("*")
      .eq("user_id", rec.userId)
      .eq("id", i.id)
      .maybeSingle(),
  );
  if (!entry) throw new Error("That entry doesn't exist.");
  const m = (await measures(rec)).find((x) => x.id === entry.measure_id)!;
  const value = i.value === undefined ? entry.value : readValue(m, i.value);
  const date = notFuture(i.date ?? entry.entry_date);
  return rec.update(
    "measure_entries",
    entry.id,
    defined({ value, entry_date: date, note: i.note }),
    `Corrected ${m.name}: ${formatValue(m, value)} on ${formatDate(date)}`,
  );
}

export async function addJournal(rec: Recorder, i: z.infer<typeof journalInput>) {
  const date = notFuture(i.date ?? todayISO());
  return rec.insert("journal_entries", { body: i.body, entry_date: date }, `Journal for ${formatDate(date)}`);
}

export async function removeRecord(rec: Recorder, i: z.infer<typeof removeInput>) {
  if (i.type === "journal") return rec.remove("journal_entries", i.id, "Removed a journal entry");
  return rec.remove("measure_entries", i.id, "Removed an entry");
}

export async function addTask(rec: Recorder, i: z.infer<typeof taskInput>) {
  return rec.insert(
    "tasks",
    { title: i.title, due_date: i.due_date ?? null, priority: i.priority ?? "medium", status: "todo" },
    `New task: ${i.title}`,
  );
}
