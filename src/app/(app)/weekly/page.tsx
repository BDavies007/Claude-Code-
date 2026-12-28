import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PaceBadge } from "@/components/life/pace";
import { WeeklyForm } from "@/components/life/weekly-form";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/actions/helpers";
import { addDays, isISODate, todayISO, weekOf } from "@/lib/dates";
import type { WeeklyReport } from "@/lib/life/report";
import { makeWeeklyReport, maybe } from "@/lib/life/store";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function WeeklyPage({
  searchParams,
}: {
  searchParams: { week?: string };
}) {
  const { supabase, user } = await requireUser();
  const today = todayISO();
  const asked = searchParams.week;
  const week = weekOf(isISODate(asked) && asked <= today ? asked : today);
  const saved = maybe(
    await supabase
      .from("weekly_updates")
      .select("*")
      .eq("user_id", user.id)
      .eq("week_start", week.start)
      .maybeSingle(),
  );
  // A finished update shows exactly what was recorded then; others are live.
  const report = saved?.finalised_at
    ? (saved.report as WeeklyReport)
    : await makeWeeklyReport(supabase, user.id, week, today);
  const isCurrent = week.end >= today;

  return (
    <article className="max-w-3xl">
      <PageHeader title={`${formatDate(week.start)} to ${formatDate(week.end)}`} description={report.headline}>
        <Button asChild variant="outline" size="icon" aria-label="Previous week">
          <Link href={`/weekly?week=${addDays(week.start, -7)}`}><ChevronLeft className="h-4 w-4" /></Link>
        </Button>
        {!isCurrent && (
          <Button asChild variant="outline" size="icon" aria-label="Next week">
            <Link href={`/weekly?week=${addDays(week.start, 7)}`}><ChevronRight className="h-4 w-4" /></Link>
          </Button>
        )}
      </PageHeader>

      <div className="mb-8 text-sm text-muted-foreground">
        {saved?.finalised_at ? (
          <Badge variant="success">Finished {formatDate(saved.finalised_at)}</Badge>
        ) : report.as_of < report.week_end ? (
          `Week in progress. Figures run to ${formatDate(report.as_of)}.`
        ) : (
          "Not finished yet."
        )}
      </div>

      <div className="space-y-8">
        <List title="Wins" items={report.wins} empty="None recorded." />
        <List title="Needs attention" items={report.attention} empty="Nothing is behind." />

        {report.areas.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">By area</h2>
            <div className="divide-y divide-border border-y border-border">
              {report.areas.map((a) => (
                <div key={a.name} className="grid gap-2 py-4 sm:grid-cols-[9rem_1fr]">
                  <h3 className="text-sm font-semibold">{a.name}</h3>
                  <ul className="space-y-2 text-sm">
                    {a.goals.map((g, i) => (
                      <li key={`g${i}`} className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          {g.title}
                          <span className="block text-muted-foreground">{g.text}</span>
                        </span>
                        <PaceBadge value={g.pace} />
                      </li>
                    ))}
                    {a.measures.map((m, i) => (
                      <li key={`m${i}`} className="flex justify-between gap-3">
                        <span className="min-w-0 text-muted-foreground">{m.name}</span>
                        <span className="text-right tabular-nums">{m.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {report.gaps.length > 0 && (
          <section>
            <h2 className="mb-2 text-lg font-semibold">Not recorded this week</h2>
            <p className="text-sm text-muted-foreground">{report.gaps.join(", ")}</p>
          </section>
        )}
        {report.tasks_done.length > 0 && <List title="Tasks finished" items={report.tasks_done} />}
        {report.decisions.length > 0 && <List title="Decisions made" items={report.decisions} />}
        {report.coming_up.length > 0 && <List title="Coming up" items={report.coming_up} />}

        <section className="border-t border-border pt-6">
          {saved?.finalised_at ? (
            <div className="space-y-5">
              <Note title="What this week taught me" text={saved.reflection} />
              <Note title="My focus for next week" text={saved.next_focus} />
            </div>
          ) : (
            <WeeklyForm
              key={week.start}
              weekStart={week.start}
              reflection={saved?.reflection ?? ""}
              nextFocus={saved?.next_focus ?? ""}
              canFinish={today >= week.end}
            />
          )}
        </section>
      </div>
    </article>
  );
}

function List({ title, items, empty }: { title: string; items: string[]; empty?: string }) {
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {items.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function Note({ title, text }: { title: string; text: string | null }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
        {text ?? "Left blank."}
      </p>
    </div>
  );
}
