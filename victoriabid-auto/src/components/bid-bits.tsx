"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Circular 0–100 fit score. Colour follows the go / review / no-go bands. */
export function ScoreRing({ score, decision, size = 56 }: { score: number | null; decision: string; size?: number }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const value = score ?? 0;
  const tone = decision === "go" ? "text-success" : decision === "review" ? "text-warning" : "text-destructive";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Fit score ${score ?? "not scored"} out of 100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={5} className="stroke-muted" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={5} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className={cn("stroke-current", tone)} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums">{score ?? "–"}</span>
    </div>
  );
}

function remaining(ms: number): string {
  if (ms <= 0) return "Closed";
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  if (d >= 2) return `${d} days ${h % 24} h left`;
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${h} h ${m} min left`;
}

/** Live deadline countdown; turns amber inside 5 days and red inside 48 hours. */
export function Countdown({ closingAt, className }: { closingAt: string | null; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!closingAt) return <Badge variant="outline" className={className}><Clock aria-hidden /> Closing not stated</Badge>;
  const ms = new Date(closingAt).getTime() - (now ?? new Date(closingAt).getTime() - 1);
  const label = now === null ? "…" : remaining(ms);
  const variant = now === null ? "outline" : ms < 48 * 3_600_000 ? "destructive" : ms < 5 * 86_400_000 ? "warning" : "secondary";
  return (
    <Badge variant={variant} className={className}>
      <Clock aria-hidden /> <span suppressHydrationWarning>{label}</span>
    </Badge>
  );
}

export function DecisionBadge({ decision }: { decision: string }) {
  if (decision === "go") return <Badge variant="success">Go</Badge>;
  if (decision === "review") return <Badge variant="warning">Review</Badge>;
  if (decision === "nogo") return <Badge variant="destructive">No-go</Badge>;
  return <Badge variant="outline">Pending</Badge>;
}
