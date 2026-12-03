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
        "inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
        className,
      )}
      {...rest}
    >
      <span className={cn("block size-4 rounded-full bg-card shadow transition-transform", checked ? "translate-x-4" : "translate-x-0")} />
    </button>
  );
}
