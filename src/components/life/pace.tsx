import { Badge, type BadgeProps } from "@/components/ui/badge";
import { PACE_LABEL, type Pace } from "@/lib/life/progress";

const variant: Record<Pace, BadgeProps["variant"]> = {
  met: "success",
  on_track: "success",
  behind: "warning",
  missed: "danger",
  no_data: "neutral",
  not_measured: "neutral",
};

export function PaceBadge({ value }: { value: Pace }) {
  return (
    <Badge variant={variant[value]} className="shrink-0 whitespace-nowrap">
      {PACE_LABEL[value]}
    </Badge>
  );
}

export function ProgressBar({ fraction, label }: { fraction: number; label: string }) {
  const percent = Math.round(fraction * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-white/10"
    >
      <div className="h-full rounded-full bg-electric-500" style={{ width: `${percent}%` }} />
    </div>
  );
}
