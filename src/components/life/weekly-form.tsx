"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveWeekly } from "@/lib/actions/life";

interface Props {
  weekStart: string;
  reflection: string;
  nextFocus: string;
  canFinish: boolean;
}

export function WeeklyForm({ weekStart, reflection, nextFocus, canFinish }: Props) {
  const router = useRouter();
  const [values, setValues] = React.useState({ reflection, next_focus: nextFocus });
  const [busy, setBusy] = React.useState<"save" | "finish" | null>(null);
  const [note, setNote] = React.useState<{ error: boolean; text: string } | null>(null);

  async function submit(finish: boolean) {
    if (finish && !window.confirm("Finish this update? It becomes a permanent record and can't be changed.")) {
      return;
    }
    setBusy(finish ? "finish" : "save");
    const result = await saveWeekly(weekStart, values, finish);
    setBusy(null);
    setNote(result.error ? { error: true, text: result.error } : { error: false, text: "Saved." });
    if (!result.error) router.refresh();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
    >
      {(
        [
          ["reflection", "What this week taught me"],
          ["next_focus", "My focus for next week"],
        ] as const
      ).map(([name, label]) => (
        <div key={name} className="space-y-1.5">
          <Label htmlFor={name}>{label}</Label>
          <Textarea
            id={name}
            rows={3}
            value={values[name]}
            onChange={(e) => {
              setNote(null);
              setValues((v) => ({ ...v, [name]: e.target.value }));
            }}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" disabled={!!busy}>
          {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />} Save notes
        </Button>
        <Button type="button" disabled={!!busy || !canFinish} onClick={() => void submit(true)}>
          {busy === "finish" && <Loader2 className="h-4 w-4 animate-spin" />} Finish update
        </Button>
        {!canFinish && <p className="text-sm text-muted-foreground">You can finish it from Sunday.</p>}
        {note && (
          <p role="status" className={note.error ? "text-sm text-red-400" : "text-sm text-emerald-400"}>
            {note.text}
          </p>
        )}
      </div>
    </form>
  );
}
