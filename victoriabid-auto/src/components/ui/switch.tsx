"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

export function Switch({ checked, onCheckedChange, disabled, className, ...rest }: { checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean; className?: string; "aria-label"?: string; id?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "inline-flex h-6 w-10 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        checked ? "bg-linear-to-r from-primary to-primary-2" : "bg-foreground/20",
        className,
      )}
      {...rest}
    >
      <span className={cn("block size-5 rounded-full bg-white shadow-md transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]", checked ? "translate-x-4" : "translate-x-0")} />
    </button>
  );
}
