import { Target } from "lucide-react";
import { PaceBadge } from "@/components/life/pace";
import { PageHeader } from "@/components/shared/page-header";
import { type Column, type Field, ResourceManager } from "@/components/shared/resource-manager";
import { requireUser } from "@/lib/actions/helpers";
import { createGoal, deleteGoal, updateGoal } from "@/lib/actions/life";
import { addMonths, todayISO } from "@/lib/dates";
import { formatValue, goalProgress } from "@/lib/life/progress";
import { loadLife } from "@/lib/life/store";
import type { Goal } from "@/lib/types/database";
import { formatDate, humanize } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function GoalsPage() {
  const { supabase, user } = await requireUser();
  const life = await loadLife(supabase, user.id);
  const today = todayISO();
  const area = new Map(life.areas.map((a) => [a.id, a.name]));
  const measure = new Map(life.measures.map((m) => [m.id, m]));
  const progress = (g: Goal) =>
    goalProgress(g, g.measure_id ? measure.get(g.measure_id) : undefined, life.entries, today);

  const fields: Field[] = [
    { name: "title", label: "Goal", type: "text", required: true, full: true },
    { name: "area", label: "Area", type: "text", required: true, placeholder: "e.g. Fitness", helpText: "A new name adds a new area." },
    {
      name: "measure",
      label: "Measured by",
      type: "select",
      options: [
        { value: "", label: "Nothing yet" },
        ...life.measures.filter((m) => m.is_active).map((m) => ({ value: m.id, label: m.name })),
      ],
    },
    { name: "baseline_value", label: "Starting value", type: "text", helpText: "Times as m:ss, e.g. 28:30." },
    { name: "target_value", label: "Target value", type: "text", helpText: "For a yes/no measure, the number of days." },
    { name: "start_date", label: "Starts", type: "date", defaultValue: today },
    { name: "target_date", label: "By", type: "date", required: true, defaultValue: addMonths(today, 3) },
    {
      name: "status",
      label: "Status",
      type: "select",
      defaultValue: "active",
      options: ["active", "achieved", "paused", "dropped"].map((v) => ({ value: v, label: humanize(v) })),
    },
    { name: "why", label: "Why it matters", type: "textarea" },
    { name: "status_note", label: "Progress in words", type: "textarea" },
  ];

  const columns: Column<Goal>[] = [
    { header: "Goal", cell: (g) => <p className="font-medium">{g.title}</p> },
    { header: "Area", cell: (g) => area.get(g.area_id) },
    {
      header: "Progress",
      cell: (g) =>
        g.status === "active" || g.status === "achieved" ? (
          <div className="space-y-1">
            <PaceBadge value={progress(g).pace} />
            <p className="text-xs text-muted-foreground">{progress(g).text}</p>
          </div>
        ) : (
          humanize(g.status)
        ),
    },
    { header: "By", cell: (g) => <span className="whitespace-nowrap">{formatDate(g.target_date)}</span> },
  ];

  const toValues = (g: Goal) => {
    const m = g.measure_id ? measure.get(g.measure_id) : undefined;
    const show = (v: number | null) =>
      v === null ? "" : m?.kind === "duration" ? formatValue(m, v) : String(v);
    return {
      title: g.title,
      area: area.get(g.area_id) ?? "",
      measure: g.measure_id ?? "",
      baseline_value: show(g.baseline_value),
      target_value: show(g.target_value),
      start_date: g.start_date,
      target_date: g.target_date,
      status: g.status,
      why: g.why ?? "",
      status_note: g.status_note ?? "",
    };
  };

  return (
    <>
      <PageHeader title="Goals" description="You can also set and change these by talking." />
      <ResourceManager<Goal>
        resourceName="Goal"
        rows={life.goals}
        fields={fields}
        columns={columns}
        getId={(g) => g.id}
        toValues={toValues}
        createAction={createGoal}
        updateAction={updateGoal}
        deleteAction={deleteGoal}
        emptyIcon={Target}
        emptyTitle="No goals yet"
        emptyDescription="Add one here, or say it on the Talk page."
      />
    </>
  );
}
