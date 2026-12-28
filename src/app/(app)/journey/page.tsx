import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { PaceBadge, ProgressBar } from "@/components/life/pace";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/actions/helpers";
import { todayISO, weekOf } from "@/lib/dates";
import {
  HORIZONS,
  formatValue,
  goalProgress,
  horizonOf,
  isDailyCommitment,
  streak,
  weekResult,
} from "@/lib/life/progress";
import { loadLife } from "@/lib/life/store";
import type { Measure, MeasureEntry } from "@/lib/types/database";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function JourneyPage() {
  const { supabase, user } = await requireUser();
  const life = await loadLife(supabase, user.id);
  const today = todayISO();
  const active = life.goals.filter((g) => g.status === "active");
  const measure = new Map(life.measures.map((m) => [m.id, m]));

  return (
    <>
      <PageHeader title="Your journey">
        <Button asChild variant="outline" size="sm"><Link href="/journey/goals">Goals</Link></Button>
        <Button asChild variant="outline" size="sm"><Link href="/journey/measures">Measures</Link></Button>
        <Button asChild variant="outline" size="sm"><Link href="/journey/log">Log</Link></Button>
      </PageHeader>

      {life.vision && (
        <blockquote className="mb-8 max-w-3xl whitespace-pre-wrap text-lg leading-relaxed text-foreground/90">
          {life.vision}
        </blockquote>
      )}

      {!life.areas.length && (
        <Card className="mb-8">
          <CardContent className="flex flex-col items-start gap-4 p-6">
            <p className="max-w-prose text-sm text-muted-foreground">
              Nothing here yet. Tell it who you want to be and what you want to work
              on, and your areas and goals will appear here.
            </p>
            <Button asChild>
              <Link href="/talk"><MessageCircle className="h-4 w-4" /> Start talking</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {life.areas.map((area) => {
          const goals = active.filter((g) => g.area_id === area.id);
          const measures = life.measures.filter((m) => m.is_active && m.area_id === area.id);
          return (
            <Card key={area.id}>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{area.name}</CardTitle>
                {area.description && (
                  <p className="text-sm text-muted-foreground">{area.description}</p>
                )}
              </CardHeader>
              <CardContent className="space-y-5">
                {goals.map((g) => {
                  const p = goalProgress(
                    g,
                    g.measure_id ? measure.get(g.measure_id) : undefined,
                    life.entries,
                    today,
                  );
                  return (
                    <div key={g.id} className="space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 text-sm font-medium">{g.title}</p>
                        <PaceBadge value={p.pace} />
                      </div>
                      {p.fraction !== null && <ProgressBar fraction={p.fraction} label={g.title} />}
                      <p className="text-xs text-muted-foreground">
                        {p.text}. By {formatDate(g.target_date)}
                      </p>
                    </div>
                  );
                })}
                {measures.length > 0 && (
                  <dl className="space-y-1.5 border-t border-border pt-3">
                    {measures.map((m) => (
                      <div key={m.id} className="flex justify-between gap-3 text-sm">
                        <dt className="min-w-0 text-muted-foreground">{m.name}</dt>
                        <dd className="shrink-0 tabular-nums">{thisWeek(m, life.entries, today)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {!goals.length && !measures.length && (
                  <p className="text-sm text-muted-foreground">Nothing set here yet.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {active.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold">What&apos;s ahead</h2>
          <ol className="divide-y divide-border border-y border-border">
            {HORIZONS.map((h) => {
              const due = active.filter((g) => horizonOf(g.target_date, today) === h);
              return (
                <li key={h} className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr]">
                  <p className="text-sm font-medium">Within {h} months</p>
                  {due.length ? (
                    <ul className="space-y-1">
                      {due.map((g) => (
                        <li key={g.id} className="flex justify-between gap-3 text-sm">
                          <span className="min-w-0">{g.title}</span>
                          <span className="shrink-0 text-muted-foreground">{formatDate(g.target_date)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No goal set</p>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {life.journal.length > 0 && (
        <section className="mt-10 max-w-3xl">
          <h2 className="mb-4 text-lg font-semibold">Journal</h2>
          <ul className="space-y-4">
            {life.journal.slice(0, 10).map((j) => (
              <li key={j.id}>
                <p className="text-xs text-muted-foreground">{formatDate(j.entry_date)}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">{j.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function thisWeek(m: Measure, entries: MeasureEntry[], today: string): string {
  if (isDailyCommitment(m)) {
    const { days } = streak(m, entries, today);
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  const r = weekResult(m, entries, weekOf(today));
  if (m.weekly_target) {
    const show = (n: number) =>
      m.summary === "total" && m.kind !== "yes_no" ? formatValue(m, n) : String(n);
    return `${show(r.done)} of ${show(m.weekly_target)} this week`;
  }
  const latest = [...entries].reverse().find((e) => e.measure_id === m.id);
  return latest ? formatValue(m, latest.value) : "Nothing yet";
}
