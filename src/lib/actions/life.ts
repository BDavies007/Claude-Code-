"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { isISODate, todayISO, weekOf } from "@/lib/dates";
import {
  changeEntry,
  entryInput,
  goalInput,
  logEntry,
  measureInput,
  saveGoal,
  saveMeasure,
} from "@/lib/life/ops";
import { type Change, Recorder, undoChange } from "@/lib/life/recorder";
import { makeWeeklyReport, maybe, must } from "@/lib/life/store";
import { guard, requireUser, str, type Values } from "./helpers";

function revalidate() {
  revalidatePath("/journey", "layout");
  revalidatePath("/weekly");
  revalidatePath("/talk");
  revalidatePath("/dashboard");
}

function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`${issue.path.join(".") || "Form"}: ${issue.message}`);
  }
  return result.data;
}

async function recorder() {
  const { supabase, user } = await requireUser();
  return new Recorder(supabase, user.id);
}

/** Blank optional fields are left out; blank clearable ones become null. */
function clean(v: Values, clearable: string[]) {
  return Object.fromEntries(
    Object.entries(v)
      .map(([k, raw]) => [k, str(raw) ?? (clearable.includes(k) ? null : undefined)] as const)
      .filter(([, value]) => value !== undefined),
  );
}

// ── Goals ───────────────────────────────────────────────────────────
const goalForm = (v: Values) =>
  parse(goalInput, clean(v, ["why", "measure", "baseline_value", "target_value", "status_note"]));

export async function createGoal(values: Values) {
  return guard(async () => {
    await saveGoal(await recorder(), goalForm(values));
    revalidate();
  });
}

export async function updateGoal(id: string, values: Values) {
  return guard(async () => {
    await saveGoal(await recorder(), { ...goalForm(values), id });
    revalidate();
  });
}

export async function deleteGoal(id: string) {
  return guard(async () => {
    await (await recorder()).remove("goals", id, "Removed a goal");
    revalidate();
  });
}

// ── Measures ────────────────────────────────────────────────────────
const measureForm = (v: Values) =>
  parse(measureInput, {
    ...clean(v, ["unit", "weekly_target"]),
    is_active: v.is_active !== "no",
  });

export async function createMeasure(values: Values) {
  return guard(async () => {
    await saveMeasure(await recorder(), measureForm(values));
    revalidate();
  });
}

export async function updateMeasure(id: string, values: Values) {
  return guard(async () => {
    await saveMeasure(await recorder(), { ...measureForm(values), id });
    revalidate();
  });
}

export async function deleteMeasure(id: string) {
  return guard(async () => {
    await (await recorder()).remove("measures", id, "Removed a measure");
    revalidate();
  });
}

// ── Entries ─────────────────────────────────────────────────────────
const entryForm = (v: Values) => parse(entryInput, clean(v, ["note"]));

export async function createEntry(values: Values) {
  return guard(async () => {
    await logEntry(await recorder(), entryForm(values));
    revalidate();
  });
}

export async function updateEntry(id: string, values: Values) {
  return guard(async () => {
    const rec = await recorder();
    const { measure, ...rest } = entryForm(values);
    const entry = maybe(
      await rec.db.from("measure_entries").select("measure_id").eq("id", id).maybeSingle(),
    );
    if (entry && entry.measure_id !== measure) {
      throw new Error("To move an entry to another measure, delete it and add it there.");
    }
    await changeEntry(rec, { ...rest, id });
    revalidate();
  });
}

export async function deleteEntry(id: string) {
  return guard(async () => {
    await (await recorder()).remove("measure_entries", id, "Removed an entry");
    revalidate();
  });
}

// ── Conversation ────────────────────────────────────────────────────
/** Undo everything one reply recorded, newest first. */
export async function undoReply(messageId: string) {
  return guard(async () => {
    const { supabase, user } = await requireUser();
    const message = maybe(
      await supabase
        .from("chat_messages")
        .select("*")
        .eq("user_id", user.id)
        .eq("id", messageId)
        .maybeSingle(),
    );
    if (!message) throw new Error("That message no longer exists.");
    const changes = message.changes as Change[];
    const problems: string[] = [];
    for (const change of [...changes].reverse()) {
      if (change.undone) continue;
      try {
        await undoChange(supabase, user.id, change);
        change.undone = true;
      } catch (err) {
        problems.push(err instanceof Error ? err.message : "One change couldn't be undone.");
      }
    }
    must(
      await supabase
        .from("chat_messages")
        .update({ changes })
        .eq("id", messageId)
        .select("id")
        .single(),
    );
    revalidate();
    if (problems.length) throw new Error(problems.join(" "));
  });
}

// ── Weekly updates ──────────────────────────────────────────────────
export async function saveWeekly(weekStart: string, values: Values, finalise: boolean) {
  return guard(async () => {
    const { supabase, user } = await requireUser();
    const today = todayISO();
    if (!isISODate(weekStart) || weekOf(weekStart).start !== weekStart || weekStart > today) {
      throw new Error("That isn't a week you can update.");
    }
    const week = weekOf(weekStart);
    if (finalise && today < week.end) {
      throw new Error("You can finish this update from Sunday.");
    }
    const old = maybe(
      await supabase
        .from("weekly_updates")
        .select("finalised_at")
        .eq("user_id", user.id)
        .eq("week_start", weekStart)
        .maybeSingle(),
    );
    if (old?.finalised_at) throw new Error("This update is finished and can't be changed.");

    must(
      await supabase
        .from("weekly_updates")
        .upsert(
          {
            user_id: user.id,
            week_start: weekStart,
            report: await makeWeeklyReport(supabase, user.id, week, today),
            reflection: str(values.reflection),
            next_focus: str(values.next_focus),
            finalised_at: finalise ? new Date().toISOString() : null,
          },
          { onConflict: "user_id,week_start" },
        )
        .select("id")
        .single(),
    );
    revalidate();
  });
}
