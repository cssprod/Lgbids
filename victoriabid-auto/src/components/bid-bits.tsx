"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CATEGORY_TONE, DECISION_TONE, METHOD_TONE, urgencyTone } from "@/lib/tones";
import { cn } from "@/lib/utils";

/** Circular 0–100 fit score that draws itself in. Colour follows the go / review / no-go bands. */
export function ScoreRing({ score, decision, size = 56 }: { score: number | null; decision: string; size?: number }) {
  const id = useId();
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const value = score ?? 0;
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(t);
  }, []);
  return (
    <div className={cn("group/ring relative shrink-0 transition-transform duration-300 hover:scale-110", DECISION_TONE[decision] ?? "tone-slate")} style={{ width: size, height: size }} role="img" aria-label={`Fit score ${score ?? "not scored"} out of 100`}>
      <svg width={size} height={size} className="-rotate-90 drop-shadow-[0_3px_6px_color-mix(in_oklch,var(--tone)_45%,transparent)]">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="oklch(0.76 0.16 var(--h, 165))" />
            <stop offset="1" stopColor="oklch(0.54 0.17 calc(var(--h, 165) + 30))" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={5} className="stroke-foreground/10" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={5}
          strokeLinecap="round"
          stroke={decision === "pending" ? "var(--tone)" : `url(#${id})`}
          strokeDasharray={c}
          strokeDashoffset={drawn ? c * (1 - value / 100) : c}
          style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.2, 0.8, 0.2, 1)" }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums">{score ?? "–"}</span>
    </div>
  );
}

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86_400), h: Math.floor((s % 86_400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

function remaining(ms: number): string {
  if (ms <= 0) return "Closed";
  const { d, h, m, s } = parts(ms);
  if (d >= 2) return `${d} days ${h} h left`;
  if (d * 24 + h >= 1) return `${d * 24 + h} h ${m} min left`;
  return `${m} min ${String(s).padStart(2, "0")} s left`;
}

/** The current time, ticking; null until the page is live in the browser (so server and browser agree). */
function useTicker(fastUntil: number | null): number | null {
  const [now, setNow] = useState<number | null>(null);
  const fast = now !== null && fastUntil !== null && fastUntil - now < 3_600_000 && fastUntil > now;
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), fast ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [fast]);
  return now;
}

/** Live deadline countdown, colour coded: calm, amber inside 5 days, red inside 48 hours. Counts seconds in the last hour. */
export function Countdown({ closingAt, className }: { closingAt: string | null; className?: string }) {
  const end = closingAt ? new Date(closingAt).getTime() : null;
  const now = useTicker(end);
  if (end === null) return <Badge variant="outline" className={className}><Clock aria-hidden /> Closing not stated</Badge>;
  const ms = now === null ? null : end - now;
  return (
    <Badge variant="tone" className={cn(urgencyTone(ms), ms !== null && ms > 0 && ms < 48 * 3_600_000 && "font-semibold", className)}>
      <Clock aria-hidden /> <span suppressHydrationWarning>{ms === null ? "…" : remaining(ms)}</span>
    </Badge>
  );
}

/** The next closing time as a ticking days / hours / minutes / seconds clock. */
export function DeadlineClock({ closingAt }: { closingAt: string }) {
  const end = new Date(closingAt).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const p = parts(now === null ? 0 : end - now);
  const cells: [string, number][] = [["d", p.d], ["h", p.h], ["m", p.m], ["s", p.s]];
  return (
    <span className="flex items-baseline gap-1.5 tabular-nums" role="timer" aria-label={now === null ? "Time left" : `${p.d} days ${p.h} hours ${p.m} minutes left`}>
      {cells.map(([unit, v]) => (
        <span key={unit} className="flex items-baseline gap-0.5" aria-hidden>
          <span suppressHydrationWarning className="text-lg font-semibold">{now === null ? "–" : unit === "d" ? v : String(v).padStart(2, "0")}</span>
          <span className="text-xs text-muted-foreground">{unit}</span>
        </span>
      ))}
    </span>
  );
}

export function DecisionBadge({ decision }: { decision: string }) {
  const label = decision === "go" ? "Go" : decision === "review" ? "Review" : decision === "nogo" ? "No-go" : "Pending";
  return <Badge variant="tone" className={DECISION_TONE[decision] ?? "tone-slate"}>{label}</Badge>;
}

/** Type-of-work chip, in that category's colour. */
export function CategoryChip({ category, label }: { category: string; label: string }) {
  return (
    <Badge variant="tone" className={CATEGORY_TONE[category] ?? "tone-slate"}>
      <span className="size-1.5 rounded-full bg-[var(--tone)]" aria-hidden /> {label}
    </Badge>
  );
}

export function MethodChip({ method, children }: { method: string; children: React.ReactNode }) {
  return <Badge variant="tone" className={METHOD_TONE[method] ?? "tone-slate"}>{children}</Badge>;
}

/** A number that counts up to its value when it appears or changes. */
export function CountUp({ value, format = "number" }: { value: number; format?: "number" | "cad" }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  const fmt = (n: number) => (format === "cad" ? n.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }) : Math.round(n).toLocaleString("en-CA"));
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const start = from.current;
    const t0 = performance.now();
    const duration = 900;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = start + (value - start) * eased;
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    setShown(start);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span suppressHydrationWarning>{fmt(shown)}</span>;
}
