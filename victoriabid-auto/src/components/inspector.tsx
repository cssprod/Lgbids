"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, CheckCircle2, FileWarning, Download, FileArchive, Loader2, Lock, Mail, RotateCcw, Send, ShieldCheck } from "lucide-react";
import { approveAction, markSubmittedAction, passAction, prepareAnywayAction, savePackageAction, sendApprovedAction, type ActionResult } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Countdown, DecisionBadge, ScoreRing } from "@/components/bid-bits";
import { PricingEditor, type LineEdit } from "@/components/pricing-editor";
import { RfpSummary } from "@/components/rfp-summary";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ComplianceItem, ExtractedRfp, PricingSheet, ScoreResult } from "@/lib/types";
import { cad } from "@/lib/utils";

export interface InspectorProps {
  tender: {
    id: string;
    title: string;
    buyer: string;
    referenceNo: string;
    locality: string;
    url: string;
    status: string;
    isSample: boolean;
    sourceName: string;
    closingAt: string | null;
    submissionMethod: string;
    submissionEmail: string;
    score: number | null;
    decision: string;
    categories: string[];
    categoryKeys: string[];
    extracted: ExtractedRfp;
    breakdown: ScoreResult | null;
    documents: { id: string; kind: string; fileName: string; uploaded: boolean }[];
  };
  pkg: {
    id: string;
    status: string;
    updatedAt: string;
    pricing: PricingSheet | null;
    totalPrice: number;
    totalCost: number;
    marginPct: number;
    letter: string;
    letterEdited: boolean;
    pricingEdited: boolean;
    compliance: ComplianceItem[];
    acknowledged: string[];
    submission: string;
    submissionNote: string;
    approvedAt: string | null;
  } | null;
  smtpReady: boolean;
  companyName: string;
  threshold: number;
}

function LetterEditor({ letter, edited, locked, onSave, onRegenerate }: { letter: string; edited: boolean; locked: boolean; onSave: (text: string) => Promise<void>; onRegenerate: () => void }) {
  const [text, setText] = useState(letter);
  const [state, setState] = useState<"saved" | "dirty" | "saving">("saved");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (state === "saved") setText(letter);
  }, [letter, state]);
  const save = async (value: string) => {
    if (value === letter) return setState("saved");
    setState("saving");
    await onSave(value);
    setState("saved");
  };
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Proposal letter</CardTitle>
            <CardDescription>{edited ? "Edited by you; it no longer updates on its own." : "Written from your profile and this RFP. It updates when the price changes."}</CardDescription>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground" aria-live="polite">{state === "saving" ? "Saving…" : state === "dirty" ? "Unsaved" : "Saved"}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <Textarea
          value={text}
          readOnly={locked}
          aria-label="Proposal letter"
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            setState("dirty");
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void save(v), 1500);
          }}
          onBlur={() => {
            if (timer.current) clearTimeout(timer.current);
            if (state === "dirty") void save(text);
          }}
          className="min-h-[28rem] font-[ui-serif,Georgia,serif] text-[0.95rem] leading-relaxed"
        />
        {edited && !locked && (
          <Button variant="ghost" size="sm" onClick={onRegenerate}><RotateCcw aria-hidden /> Rewrite from template (discards your edits)</Button>
        )}
      </CardContent>
    </Card>
  );
}

function ApproveDialog({ open, onOpenChange, props }: { open: boolean; onOpenChange: (o: boolean) => void; props: InspectorProps }) {
  const { tender, pkg, smtpReady } = props;
  const router = useRouter();
  const blocking = pkg?.compliance.filter((c) => c.blocking) ?? [];
  const [accept, setAccept] = useState(false);
  const isEmail = tender.submissionMethod === "email" && !!tender.submissionEmail;
  const [send, setSend] = useState(isEmail && smtpReady);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!pkg) return null;
  const confirm = () =>
    start(async () => {
      setError(null);
      const r = await approveAction(pkg.id, tender.id, { send, acceptBlocking: accept });
      if (!r.ok) setError(r.error);
      else {
        onOpenChange(false);
        router.refresh();
      }
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Approve & finalize this bid?" description="The price, letter and attachments are locked and the final PDF and ZIP are produced.">
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-2xl bg-foreground/[0.05] p-3">
          <dt className="text-muted-foreground">Bid</dt><dd className="font-medium">{tender.referenceNo || tender.title}</dd>
          <dt className="text-muted-foreground">Price</dt><dd className="font-medium tabular-nums">{cad(pkg.totalPrice)} (excl. GST)</dd>
          <dt className="text-muted-foreground">Submission</dt>
          <dd>{isEmail ? `E-mail to ${tender.submissionEmail}` : tender.submissionMethod === "hardcopy" ? "Printed and delivered by you" : "Uploaded by you to the buyer's portal"}</dd>
        </dl>
        {blocking.length > 0 && (
          <div className="space-y-2 rounded-lg border border-destructive/40 p-3">
            <p className="font-medium text-destructive">{blocking.length} checklist item{blocking.length > 1 ? "s" : ""} still open:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">{blocking.map((b) => <li key={b.key}>{b.label}</li>)}</ul>
            <label className="flex items-start gap-2"><Checkbox checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5" /> I have dealt with these (or will before submitting).</label>
          </div>
        )}
        {isEmail && (
          <label className="flex items-start gap-2">
            <Checkbox checked={send} disabled={!smtpReady} onChange={(e) => setSend(e.target.checked)} className="mt-0.5" />
            <span>
              Send it now to <strong>{tender.submissionEmail}</strong>, with a copy to you.
              {!smtpReady && <span className="block text-xs text-muted-foreground">E-mail sending is not set up yet (Profile → Connections). You will download the package and send it yourself.</span>}
            </span>
          </label>
        )}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={confirm} disabled={pending || (blocking.length > 0 && !accept)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : send ? <Send aria-hidden /> : <Lock aria-hidden />}
            {send ? "Approve & send" : "Approve & finalize"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function ApprovedPanel({ props }: { props: InspectorProps }) {
  const { pkg, tender, smtpReady } = props;
  if (!pkg) return null;
  const sub = pkg.submission;
  const done = sub === "email_sent" || sub === "submitted";
  const mailto = `mailto:${tender.submissionEmail}?subject=${encodeURIComponent(`${tender.referenceNo ? `${tender.referenceNo} — ` : ""}${tender.title} — Proposal from ${props.companyName}`)}`;
  return (
    <Card className="border-success/40">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2"><CheckCircle2 className="size-5 text-success" aria-hidden /><CardTitle className="text-base">Approved {pkg.approvedAt && new Date(pkg.approvedAt).toLocaleDateString("en-CA", { month: "short", day: "numeric" })} — package locked</CardTitle></div>
        <CardDescription>{pkg.submissionNote}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <a href={`/api/packages/${pkg.id}/pdf`} className={buttonVariants({ variant: "outline" })}><Download aria-hidden /> Final PDF</a>
        <a href={`/api/packages/${pkg.id}/zip`} className={buttonVariants({ variant: "outline" })}><FileArchive aria-hidden /> Full package (ZIP)</a>
        {sub === "email_queued" && smtpReady && <ActionButton action={sendApprovedAction.bind(null, pkg.id, tender.id)}><Send aria-hidden /> Send e-mail now</ActionButton>}
        {sub === "email_queued" && <a href={mailto} className={buttonVariants({ variant: "ghost" })}><Mail aria-hidden /> Open in my e-mail app</a>}
        {!done && <ActionButton action={markSubmittedAction.bind(null, pkg.id, tender.id)} variant="secondary"><ShieldCheck aria-hidden /> Mark as submitted</ActionButton>}
      </CardContent>
    </Card>
  );
}

export function Inspector(props: InspectorProps) {
  const { tender, pkg } = props;
  const router = useRouter();
  const [saving, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const locked = !pkg || pkg.status !== "draft";
  const final = tender.status === "approved" || tender.status === "passed" || tender.status === "expired";

  const save = (edits: Parameters<typeof savePackageAction>[1]) =>
    new Promise<void>((resolve) =>
      start(async () => {
        if (!pkg) return resolve();
        const r: ActionResult = await savePackageAction(pkg.id, edits);
        setError(r.ok ? null : r.error);
        router.refresh();
        resolve();
      }),
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ScoreRing score={tender.score} decision={tender.decision} size={64} />
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Bid Package <span className="text-gradient">Inspector</span></h1>
            <DecisionBadge decision={tender.decision} />
            {tender.status === "passed" && <Badge variant="outline">Passed</Badge>}
            {tender.status === "expired" && <Badge variant="outline">Closed</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">Check the extracted RFP on the left and the price and letter on the right, then approve.</p>
        </div>
        {!final && <Countdown closingAt={tender.closingAt} className="text-sm" />}
      </div>

      {error && <p role="alert" className="glass tone-rose tone-wash rounded-2xl px-4 py-2 text-sm text-destructive">{error}</p>}
      {pkg?.status === "draft" && pkg.submissionNote && (
        <p className="glass tone-amber tone-wash flex gap-2 rounded-2xl px-4 py-3 text-sm"><FileWarning className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /> {pkg.submissionNote}</p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <RfpSummary tender={tender} pkg={pkg} locked={locked} onAcknowledge={(acknowledgedAddenda) => void save({ acknowledgedAddenda })} />
        <div className="space-y-4">
          {pkg?.status === "approved" && <ApprovedPanel props={props} />}
          {pkg?.pricing ? (
            <PricingEditor
              sheet={pkg.pricing}
              locked={locked}
              saving={saving}
              edited={pkg.pricingEdited}
              onEdit={(edit: LineEdit) => void save({ lines: [edit] })}
              onMargin={(marginPct) => void save({ marginPct })}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">No package prepared</CardTitle>
                <CardDescription>
                  {tender.breakdown?.blockers.length
                    ? "This tender is a no-go for the reasons on the left, so nothing was prepared."
                    : `It scored ${tender.score ?? "–"}, below your threshold of ${props.threshold}. You can still have it priced and drafted.`}
                </CardDescription>
              </CardHeader>
              {!tender.breakdown?.blockers.length && !final && (
                <CardContent>
                  <ActionButton action={prepareAnywayAction.bind(null, tender.id)} pendingLabel="Preparing…">Prepare package anyway</ActionButton>
                </CardContent>
              )}
            </Card>
          )}
          {pkg && (
            <LetterEditor
              letter={pkg.letter}
              edited={pkg.letterEdited}
              locked={locked}
              onSave={(letter) => save({ letter })}
              onRegenerate={() => void save({ regenerateLetter: true })}
            />
          )}
          {pkg && pkg.status === "draft" && (
            <p className="text-xs text-muted-foreground">
              Preview: <a className="font-medium text-primary underline underline-offset-4" href={`/api/packages/${pkg.id}/pdf`} target="_blank" rel="noreferrer">draft PDF</a> ·{" "}
              <a className="font-medium text-primary underline underline-offset-4" href={`/api/packages/${pkg.id}/zip`}>draft ZIP</a> (marked DRAFT until approved)
            </p>
          )}
        </div>
      </div>

      {!final && (
        <div className="glass-strong fixed inset-x-2 bottom-2 z-20 rounded-3xl sm:inset-x-6 sm:bottom-3">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
            <div className="text-sm">
              {pkg ? (
                <>
                  <span className="font-semibold tabular-nums">{cad(pkg.totalPrice)}</span>
                  <span className="text-muted-foreground"> · {pkg.marginPct}% margin · {pkg.compliance.filter((c) => c.blocking).length || "no"} open checklist items</span>
                </>
              ) : (
                <span className="text-muted-foreground">No package prepared.</span>
              )}
            </div>
            <div className="flex gap-2">
              <ActionButton action={() => passAction(tender.id)} variant="outline" showMessage={false}>
                <Archive aria-hidden /> <span>Pass<span className="hidden sm:inline"> / Archive</span></span>
              </ActionButton>
              {pkg && (
                <Button onClick={() => setApproveOpen(true)} disabled={saving || pkg.status !== "draft"} size="default">
                  <Lock aria-hidden /> <span>Approve<span className="hidden sm:inline"> &amp; Finalize Bid</span></span>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {pkg && approveOpen && <ApproveDialog open={approveOpen} onOpenChange={setApproveOpen} props={props} />}
    </div>
  );
}
