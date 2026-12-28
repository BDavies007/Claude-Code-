import type { Db } from "./store";
import { maybe, must } from "./store";

/** Tables a recorder may write, and so the only ones undo may touch. */
const TABLES = [
  "life_areas",
  "measures",
  "measure_entries",
  "goals",
  "journal_entries",
  "tasks",
] as const;
export type RecordTable = (typeof TABLES)[number];

type Fields = Record<string, unknown>;

export interface Change {
  table: RecordTable | "profiles";
  id: string;
  op: "insert" | "update" | "delete";
  /** What happened, in words the owner reads. */
  label: string;
  /** Update: the fields as they were. Delete: the whole row. */
  before?: Fields;
  /** Update: the fields as set, to detect later edits before undoing. */
  after?: Fields;
  undone?: boolean;
}

/**
 * Writes rows for one owner and keeps enough to undo each write. `onChange`
 * runs after every write, so the record survives if the caller is cut short.
 */
export class Recorder {
  readonly changes: Change[] = [];

  constructor(
    readonly db: Db,
    readonly userId: string,
    private readonly onChange?: (changes: Change[]) => Promise<void>,
  ) {}

  private async note(change: Change) {
    this.changes.push(change);
    await this.onChange?.(this.changes);
  }

  // Table names are dynamic here, which the generated types can't follow.
  private table(name: Change["table"]): any {
    return (this.db as any).from(name);
  }

  async insert(table: RecordTable, fields: Fields, label: string): Promise<any> {
    const row = must(
      await this.table(table)
        .insert({ ...fields, user_id: this.userId })
        .select("*")
        .single(),
    );
    await this.note({ table, id: row.id, op: "insert", label });
    return row;
  }

  async update(
    table: Change["table"],
    id: string,
    fields: Fields,
    label: string,
  ): Promise<any> {
    const owner = table === "profiles" ? "id" : "user_id";
    const old = maybe(
      await this.table(table).select("*").eq("id", id).eq(owner, this.userId).maybeSingle(),
    );
    if (!old) throw new Error("That record no longer exists.");
    const row = must(
      await this.table(table)
        .update(fields)
        .eq("id", id)
        .eq(owner, this.userId)
        .select("*")
        .single(),
    );
    const pick = (from: Fields) =>
      Object.fromEntries(Object.keys(fields).map((k) => [k, from[k] ?? null]));
    await this.note({ table, id, op: "update", label, before: pick(old), after: pick(row) });
    return row;
  }

  async remove(table: RecordTable, id: string, label: string): Promise<void> {
    const row = maybe(
      await this.table(table)
        .delete()
        .eq("id", id)
        .eq("user_id", this.userId)
        .select("*")
        .maybeSingle(),
    );
    if (!row) throw new Error("That record no longer exists.");
    await this.note({ table, id, op: "delete", label, before: row });
  }
}

/** Reverse one change. Refuses if the record has moved on since. */
export async function undoChange(db: Db, userId: string, c: Change): Promise<void> {
  const isProfile = c.table === "profiles";
  if (!isProfile && !TABLES.includes(c.table as RecordTable)) {
    throw new Error("That can't be undone.");
  }
  const table = () => (db as any).from(c.table);
  const owner = isProfile ? "id" : "user_id";

  if (c.op === "insert") {
    if (c.table === "measures") {
      // Deleting a measure deletes its entries, so never do that by surprise.
      const { count, error } = await db
        .from("measure_entries")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("measure_id", c.id);
      if (error) throw new Error(error.message);
      if (count) throw new Error(`${c.label}: it has entries now, so it was kept.`);
    }
    const { error } = await table().delete().eq("id", c.id).eq(owner, userId);
    if (error?.code === "23503") {
      throw new Error(`${c.label}: other records use it now, so it was kept.`);
    }
    if (error) throw new Error(error.message);
    return;
  }

  if (c.op === "delete") {
    must(await table().insert({ ...c.before, user_id: userId }).select("id").single());
    return;
  }

  const now = maybe(
    await table().select("*").eq("id", c.id).eq(owner, userId).maybeSingle(),
  );
  if (!now) throw new Error(`${c.label}: the record no longer exists.`);
  const changed = Object.entries(c.after ?? {}).some(
    ([k, v]) => JSON.stringify(now[k] ?? null) !== JSON.stringify(v),
  );
  if (changed) throw new Error(`${c.label}: it has been changed since, so it was kept.`);
  must(await table().update(c.before).eq("id", c.id).eq(owner, userId).select("id").single());
}
