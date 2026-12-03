"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, Loader2, MinusCircle, Rocket, X } from "lucide-react";
import { dismissSetupAction, finishSetupAction, saveProfileAction, setupStepAction, type ActionResult } from "@/app/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import type { ChecklistItem, SetupStepKey } from "@/lib/setup";
import { cn } from "@/lib/utils";

const stepHref = (key: string) => `/setup?step=${key}`;

function StepIcon({ item }: { item: Pick<ChecklistItem, "done" | "skipped"> }) {
  if (item.done) return <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />;
  if (item.skipped) return <MinusCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
  return <Circle className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />;
}

/** On the queue until setup is finished or hidden. */
export function SetupChecklist({ items, sampleBids }: { items: ChecklistItem[]; sampleBids: number }) {
  const [pending, start] = useTransition();
  const steps = items.filter((i) => i.key !== "finish");
  const done = steps.filter((i) => i.done).length;
  const next = steps.find((i) => !i.done && !i.skipped) ?? items[items.length - 1];
  return (
    <Card className="tone-violet tone-wash animate-rise p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="group flex items-center gap-2.5 font-semibold"><span className="tone-icon grid size-8 place-items-center rounded-xl"><Rocket className="size-4" aria-hidden /></span> Finish setting up</h2>
          <p className="text-sm text-muted-foreground">
            {done} of {steps.length} done.{sampleBids > 0 ? ` The ${sampleBids} sample bids below are for practice and are cleared at the last step.` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Link href={stepHref(next.key)} className={buttonVariants({ size: "sm" })}>
            {done === 0 ? "Start setup" : "Continue setup"} <ArrowRight className="hover-nudge" aria-hidden />
          </Link>
          <Button variant="ghost" size="icon" aria-label="Hide the setup checklist" disabled={pending} onClick={() => start(async () => void (await dismissSetupAction()))}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
          </Button>
        </div>
      </div>
      <Progress value={(done / steps.length) * 100} className="mt-3" label="Setup progress" />
      <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((i) => (
          <li key={i.key}>
            <Link href={stepHref(i.key)} className="flex items-center gap-2 rounded-full px-2 py-1 transition-all duration-200 hover:translate-x-1 hover:bg-foreground/[0.06]">
              <StepIcon item={i} />
              <span className={cn(i.done && "text-muted-foreground")}>{i.title}</span>
              {i.optional && !i.done && <span className="text-xs text-muted-foreground">optional</span>}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The side list of steps in the guide. */
export function SetupStepper({ items, current }: { items: ChecklistItem[]; current: string }) {
  return (
    <ol className="glass flex items-center rounded-full p-1">
      {items.map((i, n) => {
        const here = i.key === current;
        return (
          <li key={i.key} className={cn("flex items-center", n < items.length - 1 && "flex-1 after:mx-1 after:h-px after:min-w-1 after:flex-1 after:bg-foreground/15")}>
            <Link
              href={stepHref(i.key)}
              aria-current={here ? "step" : undefined}
              title={i.optional ? `${i.title} (optional)` : i.title}
              className={cn(
                "flex h-9 min-w-9 shrink-0 items-center justify-center gap-2 rounded-full border border-transparent text-sm transition-colors duration-200",
                here ? "tone-violet tone-chip px-2 font-medium shadow-sm md:px-3.5" : "text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
              )}
            >
              <span className="grid size-5 shrink-0 place-items-center">{i.done || i.skipped ? <StepIcon item={i} /> : <span className="text-xs font-semibold tabular-nums">{n + 1}</span>}</span>
              <span className={here ? "hidden whitespace-nowrap md:inline" : "sr-only"}>{i.title}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function Message({ result }: { result: ActionResult | null }) {
  return (
    <span role="status" aria-live="polite" className="text-sm">
      {result && !result.ok && <span className="text-destructive">{result.error}</span>}
    </span>
  );
}

/** A profile step: saves just these fields, then moves on. */
export function StepForm({ step, next, back, children }: { step: SetupStepKey; next: string; back: string | null; children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => {
          const r = await saveProfileAction(data);
          setResult(r);
          if (r.ok) router.push(next);
        });
      }}
    >
      <input type="hidden" name="setupStep" value={step} />
      {children}
      <StepBar back={back} pending={pending} message={<Message result={result} />}>
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" aria-hidden /> : null} Save and continue <ArrowRight aria-hidden /></Button>
      </StepBar>
    </form>
  );
}

function StepBar({ back, pending, message, children }: { back: string | null; pending?: boolean; message?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="glass-strong sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-full px-3 py-2.5">
      {back ? (
        <Link href={back} className={buttonVariants({ variant: "ghost" })} aria-disabled={pending}><ArrowLeft aria-hidden /> Back</Link>
      ) : <span />}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {message}
        {children}
      </div>
    </div>
  );
}

/** For steps whose cards save themselves (documents, connections): mark the step and move on. */
export function ContinueBar({ step, next, back, complete, skipLabel = "Skip for now" }: { step: SetupStepKey; next: string; back: string | null; complete: boolean; skipLabel?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (outcome: "done" | "skipped") =>
    start(async () => {
      await setupStepAction(step, outcome);
      router.push(next);
    });
  return (
    <StepBar back={back} pending={pending}>
      {!complete && <Button type="button" variant="ghost" disabled={pending} onClick={() => go("skipped")}>{skipLabel}</Button>}
      <Button type="button" disabled={pending} onClick={() => go(complete ? "done" : "skipped")} variant={complete ? "default" : "outline"}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Continue <ArrowRight aria-hidden />
      </Button>
    </StepBar>
  );
}

export function FinishForm({ sampleBids, back }: { sampleBids: number; back: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [removeSamples, setRemoveSamples] = useState(sampleBids > 0);
  const [check, setCheck] = useState(true);
  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-5">
        {sampleBids > 0 && (
          <label className="flex items-start gap-3 text-sm">
            <Checkbox checked={removeSamples} onChange={(e) => setRemoveSamples(e.target.checked)} className="mt-0.5" />
            <span><strong>Remove the {sampleBids} sample bids</strong> and turn off the sample source, so the queue only holds real tenders.</span>
          </label>
        )}
        <label className="flex items-start gap-3 text-sm">
          <Checkbox checked={check} onChange={(e) => setCheck(e.target.checked)} className="mt-0.5" />
          <span><strong>Check for new bids now.</strong> You can watch each source being read on the queue.</span>
        </label>
      </Card>
      <StepBar back={back} pending={pending} message={<Message result={result} />}>
        <Button
          type="button"
          size="lg"
          disabled={pending}
          onClick={() => start(async () => setResult(await finishSetupAction({ removeSamples, check })))}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Rocket aria-hidden />} Finish and open the queue
        </Button>
      </StepBar>
    </div>
  );
}
