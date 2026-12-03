"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/app/actions";
import { Button, type ButtonProps } from "@/components/ui/button";

/** A button that runs a server action and shows its result next to it. */
export function ActionButton({ action, children, pendingLabel, showMessage = true, ...props }: Omit<ButtonProps, "onClick" | "action"> & { action: () => Promise<ActionResult>; pendingLabel?: string; showMessage?: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button {...props} disabled={pending || props.disabled} onClick={() => start(async () => setResult(await action()))}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {pending && pendingLabel ? pendingLabel : children}
      </Button>
      <span role="status" aria-live="polite" className="text-xs">
        {showMessage && result && !result.ok && <span className="text-destructive">{result.error}</span>}
        {showMessage && result?.ok && result.message && <span className="text-muted-foreground">{result.message}</span>}
      </span>
    </span>
  );
}
