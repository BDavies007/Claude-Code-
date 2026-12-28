import type Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { ChatMessage } from "@/lib/types/database";
import { anthropic, claudeDefaults, finalText } from "@/lib/ai/claude";
import { APP_TIMEZONE, addDays, todayISO } from "@/lib/dates";
import {
  addJournal,
  addTask,
  areaInput,
  changeEntry,
  entryChangeInput,
  entryInput,
  goalInput,
  journalInput,
  logEntry,
  measureInput,
  removeInput,
  removeRecord,
  saveArea,
  saveGoal,
  saveMeasure,
  saveVision,
  taskInput,
  visionInput,
} from "./ops";
import { formatValue, goalProgress } from "./progress";
import type { Recorder } from "./recorder";
import type { LifeData } from "./report";

const SYSTEM = `You keep one person's life operating system. They talk to you to set goals and to log how things are going, and you turn what they say into records with the tools. They see your reply with a list of what was recorded and an undo button beneath it.

Recording
- Record what they tell you straight away; undo makes it safe, so don't ask permission first. One message often holds several things: record each.
- Record only what they said. Never invent a value, a date or a result. If they don't give a date, use today.
- Anything can be tracked. When something new comes up, create the area, the measure and the goal it needs, reusing existing ones when they mean the same thing.
- To make a goal measurable, create its measure first, then the goal linked to it. If a target is vague, save the goal in their words, then ask the one question that would make it measurable.
- A starting value they mention is both the goal's baseline and, if they say when it was, an entry.
- Commitments like "no sugar" are yes_no measures with no weekly target, where yes means kept. Habits like "gym three times a week" are yes_no with a weekly target.
- Correct a wrong entry by changing it. Stop tracking by retiring a measure or dropping a goal, so history is kept.
- Say something is recorded only after its tool has succeeded. If a tool fails and you can't fix it, say what wasn't saved.

Talking
- British English, warm and direct, usually one to three short sentences. No lists of what you recorded: they can already see that.
- Ask at most one question at a time, and only if the answer would change something.
- When they ask how they're doing, answer from the figures you have, including what's behind or not recorded. Be honest rather than flattering, and never shame a slip: record it and look forward.
- You are not a doctor or a financial adviser. If they describe withdrawal from alcohol or medication, tell them stopping suddenly can be dangerous and to contact their GP or 111, or 999 in an emergency. If they may harm themselves, respond with care first and give Samaritans, 116 123, and 999 for immediate danger.`;

/** A compact picture of everything on record, for Claude to read. */
export function describeLife(life: LifeData, today: string): string {
  const area = new Map(life.areas.map((a) => [a.id, a.name]));
  const measure = new Map(life.measures.map((m) => [m.id, m]));
  const lines: string[] = [
    `Today is ${new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })} ${today} (${APP_TIMEZONE}).`,
    `Who they want to be: ${life.vision ?? "(not said yet)"}`,
    `Areas: ${life.areas.map((a) => a.name).join("; ") || "(none)"}`,
    "",
    "Measures:",
    ...life.measures
      .filter((m) => m.is_active)
      .map((m) =>
        [
          `- ${m.name} [id ${m.id}] area ${area.get(m.area_id)}; ${m.kind}`,
          m.unit && `unit ${m.unit}`,
          `${m.direction} is better`,
          m.summary,
          m.weekly_target &&
            `weekly target ${m.kind === "duration" && m.summary === "total" ? formatValue(m, m.weekly_target) : m.weekly_target}`,
          `since ${m.started_on}`,
        ]
          .filter(Boolean)
          .join(", "),
      ),
    "",
    "Goals:",
    ...life.goals
      .filter((g) => g.status !== "dropped")
      .map((g) => {
        const m = g.measure_id ? measure.get(g.measure_id) : undefined;
        const p = goalProgress(g, m, life.entries, today);
        return `- ${g.title} [id ${g.id}] area ${area.get(g.area_id)}; ${g.status}; ${g.start_date} to ${g.target_date}; measure ${m?.name ?? "none"}; ${p.pace}: ${p.text}`;
      }),
    "",
    "Entries in the last 21 days, newest first:",
    ...life.entries
      .filter((e) => e.entry_date >= addDays(today, -21))
      .reverse()
      .slice(0, 150)
      .map((e) => {
        const m = measure.get(e.measure_id);
        return `- ${e.entry_date} ${m?.name}: ${m ? formatValue(m, e.value) : e.value}${e.note ? ` (${e.note})` : ""} [id ${e.id}]`;
      }),
    "",
    "Latest journal entries:",
    ...life.journal.slice(0, 5).map((j) => `- ${j.entry_date} [id ${j.id}] ${j.body.slice(0, 500)}`),
  ];
  return lines.join("\n");
}

export function lifeTools(rec: Recorder, life: LifeData) {
  const saved = (row: { id: string }) => `Saved [id ${row.id}]`;
  return [
    betaZodTool({
      name: "save_vision",
      description: "Set who they want to be, in their own words. Replaces what was there.",
      inputSchema: visionInput,
      run: async (i) => (await saveVision(rec, i), "Saved"),
    }),
    betaZodTool({
      name: "save_area",
      description: "Add, describe, rename or remove an area of life.",
      inputSchema: areaInput,
      run: async (i) => (await saveArea(rec, i), "Saved"),
    }),
    betaZodTool({
      name: "save_measure",
      description: "Start tracking something, or change or retire a measure by id.",
      inputSchema: measureInput,
      run: async (i) => saved(await saveMeasure(rec, i)),
    }),
    betaZodTool({
      name: "save_goal",
      description: "Set a goal, or change one by id, including marking it achieved, paused or dropped.",
      inputSchema: goalInput,
      run: async (i) => saved(await saveGoal(rec, i)),
    }),
    betaZodTool({
      name: "log_entry",
      description: "Record one value for an existing measure. Call once per value.",
      inputSchema: entryInput,
      run: async (i) => saved(await logEntry(rec, i)),
    }),
    betaZodTool({
      name: "change_entry",
      description: "Correct an entry by id.",
      inputSchema: entryChangeInput,
      run: async (i) => saved(await changeEntry(rec, i)),
    }),
    betaZodTool({
      name: "add_journal",
      description: "Keep a reflection, feeling or event that isn't a number, close to their own words.",
      inputSchema: journalInput,
      run: async (i) => saved(await addJournal(rec, i)),
    }),
    betaZodTool({
      name: "remove_record",
      description: "Delete an entry or journal entry by id, only when they ask for it to go.",
      inputSchema: removeInput,
      run: async (i) => (await removeRecord(rec, i), "Removed"),
    }),
    betaZodTool({
      name: "add_task",
      description: "Add a one-off to-do to their task list.",
      inputSchema: taskInput,
      run: async (i) => saved(await addTask(rec, i)),
    }),
    betaZodTool({
      name: "read_history",
      description: "Read a measure's older entries, beyond the recent ones you can already see.",
      inputSchema: entryInput.pick({ measure: true }),
      run: async ({ measure: name }) => {
        const m = life.measures.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
        if (!m) throw new Error(`There is no measure called "${name}".`);
        const rows = life.entries.filter((e) => e.measure_id === m.id).slice(-400);
        return rows.map((e) => `${e.entry_date} ${formatValue(m, e.value)}`).join("\n") || "No entries.";
      },
    }),
  ];
}

/** Answer the latest message, recording what it says through `rec`. */
export async function reply(
  rec: Recorder,
  life: LifeData,
  history: Array<Pick<ChatMessage, "role" | "body">>,
): Promise<string> {
  const firstUser = history.findIndex((m) => m.role === "user");
  const messages: Anthropic.Beta.BetaMessageParam[] = history
    .slice(firstUser)
    .map((m) => ({ role: m.role, content: m.body }));

  const final = await anthropic().beta.messages.toolRunner({
    ...claudeDefaults(),
    max_tokens: 16000,
    max_iterations: 12,
    // Send the whole conversation each step: nothing is kept in a server-side
    // thread, and the refusal fallback always applies.
    thread: false,
    system: [
      { type: "text", text: SYSTEM },
      { type: "text", text: `<on_record>\n${describeLife(life, todayISO())}\n</on_record>` },
    ],
    tools: lifeTools(rec, life),
    messages,
  });
  return finalText(final) || "Done.";
}
