import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FileCheck2, Mail, RefreshCw, ShieldAlert, Upload } from "lucide-react";
import { prepareAnywayAction, restoreAction, runNowAction } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Countdown, DecisionBadge, ScoreRing } from "@/components/bid-bits";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LOCALITY_BY_KEY } from "@/lib/constants";
import { formatLocal } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { packageView, tenderView } from "@/lib/packages";
import { getProfile, isSampleProfile } from "@/lib/profile";
import { cad, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const METHOD_LABEL: Record<string, string> = { email: "E-mail", bonfire: "Bonfire upload", bcbid: "BC Bid upload", portal: "Portal upload", hardcopy: "Hard copy", unknown: "Method not stated" };

function ago(date: Date): string {
  const min = Math.round((Date.now() - date.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : formatLocal(date);
}

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ passed?: string }> }) {
  const { passed } = await searchParams;
  const profile = await getProfile();
  const [ready, approved, others, passedRows, lastRun, sources, filteredCount] = await Promise.all([
    prisma.tender.findMany({ where: { status: "drafted", bidPackage: { status: "draft" } }, include: { bidPackage: true }, orderBy: [{ score: "desc" }, { closingAt: "asc" }] }),
    prisma.tender.findMany({ where: { status: "approved" }, include: { bidPackage: true }, orderBy: { closingAt: "asc" } }),
    prisma.tender.findMany({ where: { status: "ranked" }, orderBy: [{ score: "desc" }] }),
    prisma.tender.findMany({ where: { status: "passed" }, orderBy: { updatedAt: "desc" }, take: 10 }),
    prisma.ingestRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.source.findMany({ where: { enabled: true } }),
    prisma.tender.count({ where: { status: "filtered" } }),
  ]);
  const passedTender = passed ? passedRows.find((t) => t.id === passed) : undefined;
  const pipelineValue = ready.reduce((s, t) => s + (t.bidPackage?.totalPrice ?? 0), 0);
  const unhealthy = sources.filter((s) => s.lastStatus === "error" || s.lastStatus === "blocked");
  const toSubmit = approved.filter((t) => t.bidPackage && !["email_sent", "submitted"].includes(t.bidPackage.submission));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Approval Queue</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {ready.length === 0 ? "Nothing waiting for you." : `${ready.length} bid package${ready.length === 1 ? " is" : "s are"} priced, written and waiting for your approval.`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <ActionButton action={runNowAction} variant="outline" size="sm" pendingLabel="Checking sources…">
            <RefreshCw aria-hidden /> Check for new bids
          </ActionButton>
          <p className="text-xs text-muted-foreground">
            {lastRun ? <>Last check {ago(lastRun.startedAt)} · {lastRun.status === "running" ? "running now" : `${lastRun.found} notices, ${lastRun.added} new`}</> : "First check starts a few seconds after the server starts."}
          </p>
        </div>
      </div>

      {passedTender && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-sm">
          <span>Passed on <strong>{passedTender.title}</strong>. It will not come back to the queue.</span>
          <ActionButton action={restoreAction.bind(null, passedTender.id)} variant="ghost" size="sm">Undo</ActionButton>
        </div>
      )}

      {isSampleProfile(profile) && (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <p>
            You are looking at <strong>sample tenders and a sample company profile</strong>. Enter your real company details, rates and certifications in{" "}
            <Link href="/profile" className="font-medium text-primary underline-offset-4 hover:underline">Company Profile &amp; Rules</Link>, then turn off the sample source. Letters only ever state what your profile says.
          </p>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Ready for approval", value: String(ready.length) },
          { label: "Value of ready bids", value: cad(pipelineValue) },
          { label: "Approved, to submit", value: String(toSubmit.length) },
          { label: "Sources", value: unhealthy.length ? `${unhealthy.length} need attention` : `${sources.length} healthy`, href: "/profile#sources", warn: unhealthy.length > 0 },
        ].map((s) => (
          <Card key={s.label} className="px-4 py-3">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className={cn("mt-1 text-lg font-semibold tabular-nums", s.warn && "text-warning")}>
              {s.href ? <Link href={s.href} className="hover:underline">{s.value}</Link> : s.value}
            </dd>
          </Card>
        ))}
      </dl>

      <section aria-labelledby="ready-h" className="space-y-3">
        <h2 id="ready-h" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Ready for your approval</h2>
        {ready.length === 0 && (
          <Card className="grid place-items-center gap-2 px-6 py-12 text-center">
            <CheckCircle2 className="size-8 text-success" aria-hidden />
            <p className="font-medium">You are all caught up.</p>
            <p className="max-w-md text-sm text-muted-foreground">New tenders are checked automatically. Anything that scores {profile.scoreThreshold} or more is priced and drafted before it reaches you.</p>
          </Card>
        )}
        <ul className="grid gap-3">
          {ready.map((row) => {
            const t = tenderView(row);
            const pkg = packageView(row.bidPackage!);
            const open = pkg.complianceItems.filter((i) => i.blocking).length;
            const met = pkg.complianceItems.filter((i) => i.status === "met").length;
            const visit = t.siteVisitAt && t.siteVisitMandatory && t.siteVisitAt > new Date();
            const profit = pkg.totalPrice - pkg.totalCost;
            return (
              <li key={t.id}>
                <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div className="flex min-w-0 flex-1 gap-4">
                    <ScoreRing score={t.score} decision={t.decision} />
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/bids/${t.id}`} className="font-semibold leading-snug hover:underline">{t.title}</Link>
                        {t.isSample && <Badge variant="outline">Sample</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {t.buyer}
                        {t.locality && ` · ${LOCALITY_BY_KEY.get(t.locality)?.name}`}
                        {t.referenceNo && ` · ${t.referenceNo}`}
                        {t.breakdown?.driveMinutes != null && ` · ${t.breakdown.driveMinutes} min drive`}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <Countdown closingAt={t.closingAt?.toISOString() ?? null} />
                        {visit && <Badge variant="warning"><CalendarClock aria-hidden /> Site meeting {formatLocal(t.siteVisitAt, false)}</Badge>}
                        <Badge variant={open ? "destructive" : "success"}>{open ? <ShieldAlert aria-hidden /> : <FileCheck2 aria-hidden />} {open ? `${open} to resolve` : `Compliance ${met}/${pkg.complianceItems.length}`}</Badge>
                        <Badge variant="secondary">{t.submissionMethod === "email" ? <Mail aria-hidden /> : <Upload aria-hidden />} {METHOD_LABEL[t.submissionMethod]}</Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-6 border-t pt-3 sm:border-0 sm:pt-0">
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-right">
                      <dt className="text-xs text-muted-foreground">Bid price</dt>
                      <dt className="text-xs text-muted-foreground">Margin</dt>
                      <dd className="font-semibold tabular-nums">{cad(pkg.totalPrice)}</dd>
                      <dd className="font-semibold tabular-nums">{pkg.marginPct}%</dd>
                      <dd className="text-xs text-muted-foreground">{pkg.pricingSheet && pkg.pricingSheet.years > 1 ? `${pkg.pricingSheet.years} yrs · ${cad(pkg.pricingSheet.annualPrice)}/yr` : "single year"}</dd>
                      <dd className="text-xs text-muted-foreground">{cad(profit)} profit</dd>
                    </dl>
                    <Link href={`/bids/${t.id}`} className={buttonVariants({ size: "default" })}>
                      Review &amp; Approve <ArrowRight aria-hidden />
                    </Link>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      {approved.length > 0 && (
        <section aria-labelledby="approved-h" className="space-y-3">
          <h2 id="approved-h" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Approved</h2>
          <Card className="divide-y">
            {approved.map((t) => {
              const sub = t.bidPackage?.submission ?? "none";
              const done = sub === "email_sent" || sub === "submitted";
              return (
                <Link key={t.id} href={`/bids/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-accent/50">
                  <span className="min-w-0 font-medium">{t.title} <span className="font-normal text-muted-foreground">· {t.buyer}</span></span>
                  <span className="flex items-center gap-2">
                    {!done && <Countdown closingAt={t.closingAt?.toISOString() ?? null} />}
                    <Badge variant={done ? "success" : "warning"}>
                      {sub === "email_sent" ? "E-mailed" : sub === "submitted" ? "Submitted" : sub === "email_queued" ? "Ready to e-mail" : sub === "ready_hardcopy" ? "Print & deliver" : "Ready to upload"}
                    </Badge>
                  </span>
                </Link>
              );
            })}
          </Card>
        </section>
      )}

      <section aria-labelledby="others-h">
        <details className="group rounded-xl border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm">
            <span id="others-h" className="font-medium">Scored below your threshold ({others.length})</span>
            <span className="text-xs text-muted-foreground">{filteredCount} other notice{filteredCount === 1 ? "" : "s"} filtered out as not grounds work</span>
          </summary>
          <ul className="divide-y border-t">
            {others.map((row) => {
              const t = tenderView(row);
              const reason = t.breakdown?.blockers[0] ?? t.breakdown?.factors.slice().sort((a, b) => a.points / a.max - b.points / b.max)[0]?.reasons.at(-1) ?? "";
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <ScoreRing score={t.score} decision={t.decision} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/bids/${t.id}`} className="text-sm font-medium hover:underline">{t.title}</Link>
                      <DecisionBadge decision={t.decision} />
                      {t.isSample && <Badge variant="outline">Sample</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{t.buyer} — {reason}</p>
                  </div>
                  {!t.breakdown?.blockers.length && (
                    <ActionButton action={prepareAnywayAction.bind(null, t.id)} variant="outline" size="sm" pendingLabel="Preparing…">Prepare package anyway</ActionButton>
                  )}
                </li>
              );
            })}
            {others.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">Nothing here.</li>}
          </ul>
        </details>
      </section>

      {passedRows.length > 0 && (
        <details className="rounded-xl border bg-card">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">Passed / archived ({passedRows.length})</summary>
          <ul className="divide-y border-t">
            {passedRows.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span className="text-muted-foreground">{t.title}</span>
                <ActionButton action={restoreAction.bind(null, t.id)} variant="ghost" size="sm">Restore</ActionButton>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
