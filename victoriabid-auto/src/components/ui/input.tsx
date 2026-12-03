import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-10 w-full rounded-xl border border-input bg-card/65 transition-[box-shadow,background-color,border-color] duration-200 hover:border-ring/50 focus-visible:bg-card px-3 py-1 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50 file:-ml-1 file:mr-3 file:h-7 file:cursor-pointer file:rounded-full file:border-0 file:bg-foreground/[0.08] file:px-3 file:text-xs file:font-medium file:text-foreground hover:file:bg-foreground/[0.12]",
        className,
      )}
      {...props}
    />
  );
}
