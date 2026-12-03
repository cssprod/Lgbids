import * as React from "react";
import { cn } from "@/lib/utils";

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("flex h-10 w-full rounded-xl border border-input bg-card/65 transition-[box-shadow,background-color,border-color] duration-200 hover:border-ring/50 focus-visible:bg-card px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/25", className)} {...props} />;
}
