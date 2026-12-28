import { ListChecks } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { type Column, type Field, ResourceManager } from "@/components/shared/resource-manager";
import { requireUser } from "@/lib/actions/helpers";
import { createEntry, deleteEntry, updateEntry } from "@/lib/actions/life";
import { todayISO } from "@/lib/dates";
import { formatValue } from "@/lib/life/progress";
import { loadLife } from "@/lib/life/store";
import type { MeasureEntry } from "@/lib/types/database";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

const SHOWN = 200;

export default async function LogPage() {
  const { supabase, user } = await requireUser();
  const life = await loadLife(supabase, user.id);
  const measure = new Map(life.measures.map((m) => [m.id, m]));
  const value = (e: MeasureEntry) => formatValue(measure.get(e.measure_id)!, e.value);

  const fields: Field[] = [
    {
      name: "measure",
      label: "Measure",
      type: "select",
      required: true,
      full: true,
      options: life.measures.map((m) => ({
        value: m.id,
        label: m.is_active ? m.name : `${m.name} (stopped)`,
      })),
    },
    { name: "value", label: "Value", type: "text", required: true, helpText: "A number, yes or no, or a time as m:ss." },
    { name: "date", label: "Date", type: "date", defaultValue: todayISO() },
    { name: "note", label: "Note", type: "textarea" },
  ];

  const columns: Column<MeasureEntry>[] = [
    { header: "Date", cell: (e) => <span className="whitespace-nowrap">{formatDate(e.entry_date)}</span> },
    { header: "Measure", cell: (e) => <p className="font-medium">{measure.get(e.measure_id)?.name}</p> },
    { header: "Value", cell: (e) => <span className="tabular-nums">{value(e)}</span> },
    { header: "Note", cell: (e) => e.note },
  ];

  return (
    <>
      <PageHeader
        title="Log"
        description={
          life.entries.length > SHOWN
            ? `The latest ${SHOWN} of ${life.entries.length} entries.`
            : "Everything you've recorded."
        }
      />
      <ResourceManager<MeasureEntry>
        resourceName="Entry"
        rows={[...life.entries]
          .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
          .slice(0, SHOWN)}
        fields={fields}
        columns={columns}
        getId={(e) => e.id}
        toValues={(e) => {
          const m = measure.get(e.measure_id)!;
          return {
            measure: e.measure_id,
            value: m.kind === "number" ? String(e.value) : value(e),
            date: e.entry_date,
            note: e.note ?? "",
          };
        }}
        createAction={createEntry}
        updateAction={updateEntry}
        deleteAction={deleteEntry}
        emptyIcon={ListChecks}
        emptyTitle="Nothing recorded yet"
        emptyDescription="Add an entry here, or say how today went on the Talk page."
      />
    </>
  );
}
