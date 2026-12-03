import { cn } from "@/lib/utils";

export function Progress({ value, className, indicatorClassName, active = false, label = "Progress" }: { value: number; className?: string; indicatorClassName?: string; active?: boolean; label?: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} className={cn("relative h-2 w-full overflow-hidden rounded-full bg-foreground/10", className)}>
      <div className={cn("relative h-full overflow-hidden rounded-full bg-linear-to-r from-primary to-primary-2 transition-[width] duration-700 ease-out", indicatorClassName)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }}>
        {active && <span className="shimmer absolute inset-0" />}
      </div>
    </div>
  );
}
