"use client";
import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Modal built on the native <dialog> element: focus trap, Escape and backdrop come from the browser. */
export function Dialog({ open, onOpenChange, title, description, children, className }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: React.ReactNode; className?: string }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={() => onOpenChange(false)}
      onClick={(e) => e.target === ref.current && onOpenChange(false)}
      aria-labelledby="dialog-title"
      className={cn("m-auto w-[min(32rem,calc(100vw-2rem))] glass-strong animate-pop rounded-3xl p-0 text-card-foreground backdrop:bg-black/30 backdrop:backdrop-blur-sm", className)}
    >
      <div className="flex items-start justify-between gap-4 p-5 pb-2">
        <div>
          <h2 id="dialog-title" className="text-lg font-semibold">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        <button type="button" onClick={() => onOpenChange(false)} className="rounded-full p-1.5 text-muted-foreground transition-all hover:rotate-90 hover:bg-foreground/10 hover:text-foreground" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <div className="p-5 pt-2">{children}</div>
    </dialog>
  );
}
