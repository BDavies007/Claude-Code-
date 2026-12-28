import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, MeasureEntry } from "@/lib/types/database";
import { addDays, localToUtc } from "@/lib/dates";
import { buildWeeklyReport, type LifeData, type WeeklyReport } from "./report";

export type Db = SupabaseClient<Database>;

type Result = { data: unknown; error: { message: string } | null };

/** The rows of a Supabase result; its error becomes an exception. */
export function must<R extends Result>(result: R): NonNullable<R["data"]> {
  if (result.error) throw new Error(result.error.message);
  return result.data as NonNullable<R["data"]>;
}

/** The same for `.maybeSingle()`, where no row is a normal answer. */
export function maybe<R extends Result>(result: R): NonNullable<R["data"]> | null {
  return must(result) ?? null;
}

const PAGE = 1000; // Supabase returns at most this many rows per request.

async function allEntries(db: Db, userId: string): Promise<MeasureEntry[]> {
  const rows: MeasureEntry[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = must(
      await db
        .from("measure_entries")
        .select("*")
        .eq("user_id", userId)
        .order("entry_date")
        .order("id")
        .range(from, from + PAGE - 1),
    );
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** Everything about the owner's life areas. Filters by user explicitly. */
export async function loadLife(db: Db, userId: string): Promise<LifeData> {
  const [profile, areas, measures, goals, journal, entries] = await Promise.all([
    db.from("profiles").select("vision").eq("id", userId).maybeSingle(),
    db.from("life_areas").select("*").eq("user_id", userId).order("sort_order").order("created_at"),
    db.from("measures").select("*").eq("user_id", userId).order("created_at"),
    db.from("goals").select("*").eq("user_id", userId).order("target_date").order("created_at"),
    db
      .from("journal_entries")
      .select("*")
      .eq("user_id", userId)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(60),
    allEntries(db, userId),
  ]);
  return {
    vision: maybe(profile)?.vision ?? null,
    areas: must(areas),
    measures: must(measures),
    goals: must(goals),
    journal: must(journal),
    entries,
  };
}

export async function makeWeeklyReport(
  db: Db,
  userId: string,
  week: { start: string; end: string },
  today: string,
): Promise<WeeklyReport> {
  const from = localToUtc(`${week.start}T00:00`);
  const to = localToUtc(`${addDays(week.end, 1)}T00:00`);
  const [life, open, done, decisions, journal] = await Promise.all([
    loadLife(db, userId),
    db.from("tasks").select("*").eq("user_id", userId).neq("status", "done").order("due_date"),
    db
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "done")
      .gte("updated_at", from)
      .lt("updated_at", to),
    db
      .from("decisions")
      .select("*")
      .eq("user_id", userId)
      .gte("decided_at", week.start)
      .lte("decided_at", week.end),
    db
      .from("journal_entries")
      .select("*")
      .eq("user_id", userId)
      .gte("entry_date", week.start)
      .lte("entry_date", week.end),
  ]);
  return buildWeeklyReport(
    {
      ...life,
      journal: must(journal),
      tasks: must(open),
      tasksDone: must(done),
      decisions: must(decisions),
    },
    week,
    today,
  );
}
