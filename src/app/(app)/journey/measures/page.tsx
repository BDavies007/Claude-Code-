import { Gauge } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { type Column, type Field, ResourceManager } from "@/components/shared/resource-manager";
import { requireUser } from "@/lib/actions/helpers";
import { createMeasure, deleteMeasure, updateMeasure } from "@/lib/actions/life";
import { todayISO } from "@/lib/dates";
import { formatValue } from "@/lib/life/progress";
import { loadLife } from "@/lib/life/store";
import type { Measure } from "@/lib/types/database";

export const dynamic = "force-dynamic";

const KIND = { number: "Number", duration: "Time", yes_no: "Yes or no" };

export default async function MeasuresPage() {
  const { supabase, user } = await requireUser();
  const life = await loadLife(supabase, user.id);
  const area = new Map(life.areas.map((a) => [a.id, a.name]));

  const fields: Field[] = [
    { name: "name", label: "What to track", type: "text", required: true, full: true, placeholder: "e.g. 5 km run" },
    { name: "area", label: "Area", type: "text", required: true, helpText: "A new name adds a new area." },
    {
      name: "kind",
      label: "Type",
      type: "select",
      defaultValue: "number",
      options: Object.entries(KIND).map(([value, label]) => ({ value, label })),
    },
    { name: "unit", label: "Unit", type: "text", placeholder: "£, kg, followers" },
    {
      name: "direction",
      label: "Better when",
      type: "select",
      defaultValue: "up",
      options: [
        { value: "up", label: "Higher" },
        { value: "down", label: "Lower" },
      ],
    },
    {
      name: "summary",
      label: "Progress uses",
      type: "select",
      defaultValue: "latest",
      options: [
        { value: "latest", label: "The latest entry" },
        { value: "best", label: "The best entry" },
        { value: "total", label: "The total of all entries" },
      ],
    },
    { name: "weekly_target", label: "Weekly target", type: "text", helpText: "Leave blank for a yes/no you keep every day." },
    { name: "started_on", label: "Tracking since", type: "date", defaultValue: todayISO() },
    {
      name: "is_active",
      label: "Still tracking",
      type: "select",
      defaultValue: "yes",
      options: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No, keep its history" },
      ],
    },
  ];

  const target = (m: Measure) =>
    m.weekly_target === null
      ? ""
      : m.kind === "duration" && m.summary === "total"
        ? formatValue(m, m.weekly_target)
        : String(m.weekly_target);

  const columns: Column<Measure>[] = [
    { header: "Measure", cell: (m) => <p className="font-medium">{m.name}</p> },
    { header: "Area", cell: (m) => area.get(m.area_id) },
    { header: "Type", cell: (m) => KIND[m.kind] },
    { header: "Weekly target", cell: (m) => target(m) || "None" },
    { header: "Tracking", cell: (m) => (m.is_active ? "Yes" : "Stopped") },
  ];

  return (
    <>
      <PageHeader
        title="Measures"
        description="Anything you want to track. Deleting one also deletes its entries."
      />
      <ResourceManager<Measure>
        resourceName="Measure"
        rows={life.measures}
        fields={fields}
        columns={columns}
        getId={(m) => m.id}
        toValues={(m) => ({
          name: m.name,
          area: area.get(m.area_id) ?? "",
          kind: m.kind,
          unit: m.unit ?? "",
          direction: m.direction,
          summary: m.summary,
          weekly_target: target(m),
          started_on: m.started_on,
          is_active: m.is_active ? "yes" : "no",
        })}
        createAction={createMeasure}
        updateAction={updateMeasure}
        deleteAction={deleteMeasure}
        emptyIcon={Gauge}
        emptyTitle="Nothing tracked yet"
        emptyDescription="Add a measure here, or say what you want to track on the Talk page."
      />
    </>
  );
}
