import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, ChevronRight, CircleDollarSign, FileCheck2, Inbox, Mail, Radar, Send, ShieldAlert, Timer, Upload } from "lucide-react";
import { prepareAnywayAction, restoreAction } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { CategoryChip, CountUp, Countdown, DeadlineClock, DecisionBadge, MethodChip, ScoreRing } from "@/components/bid-bits";
import { LiveCheck } from "@/components/live";
import { SetupChecklist } from "@/components/setup";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CATEGORIES, LOCALITY_BY_KEY } from "@/lib/constants";
import { CATEGORY_TONE, urgencyTone } from "@/lib/tones";
import { formatLocal } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { packageView, tenderView } from "@/lib/packages";
import { liveStatus } from "@/lib/live";
import { getProfile, isSampleProfile } from "@/lib/profile";
import { setupChecklist } from "@/lib/setup";
import { cad, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const METHOD_LABEL: Record<string, string> = { email: "E-mail", bonfire: "Bonfire upload", bcbid: "BC Bid upload", portal: "Portal upload", hardcopy: "Hard copy", unknown: "Method not stated" };

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ passed?: string }> }) {
  const { passed } = await searchParams;
  const [profile, setup] = await Promise.all([getProfile(), setupChecklist()]);
  // Very first visit with the sample profile: start in the setup guide.
  if (!setup.record && setup.sampleProfile) redirect("/setup");
  const showSetup = !!setup.record && !setup.record.finished && !setup.record.dismissed && setup.items.some((i) => !i.done && !i.skipped && i.key !== "finish");
  const [ready, approved, others, passedRows, live, sources, filteredCount] = await Promise.all([
    prisma.tender.findMany({ where: { status: "drafted", bidPackage: { status: "draft" } }, include: { bidPackage: true }, orderBy: [{ score: "desc" }, { closingAt: "asc" }] }),
    prisma.tender.findMany({ where: { status: "approved" }, include: { bidPackage: true }, orderBy: { closingAt: "asc" } }),
    prisma.tender.findMany({ where: { status: "ranked" }, orderBy: [{ score: "desc" }] }),
    prisma.tender.findMany({ where: { status: "passed" }, orderBy: { updatedAt: "desc" }, take: 10 }),
    liveStatus(),
    prisma.source.findMany({ where: { enabled: true } }),
    prisma.tender.count({ where: { status: "filtered" } }),
  ]);
  const passedTender = passed ? passedRows.find((t) => t.id === passed) : undefined;
  const pipelineValue = ready.reduce((s, t) => s + (t.bidPackage?.totalPrice ?? 0), 0);
  const unhealthy = sources.filter((s) => s.lastStatus === "error" || s.lastStatus === "blocked");
  const toSubmit = approved.filter((t) => t.bidPackage && !["email_sent", "submitted"].includes(t.bidPackage.submission));

  const nextClosing = [...ready, ...toSubmit].map((t) => t.closingAt).filter((d): d is Date => !!d && d > new Date()).sort((x, y) => x.getTime() - y.getTime())[0] ?? null;
  const nextTender = nextClosing ? [...ready, ...toSubmit].find((t) => t.closingAt?.getTime() === nextClosing.getTime()) : undefined;
  const legend = [...new Set(ready.flatMap((r) => tenderView(r).categories))];

  const tiles = [
    { label: "Ready for approval", tone: "tone-emerald", icon: Inbox, node: <CountUp value={ready.length} />, hint: ready.length ? "Review and approve below" : "Nothing waiting" },
    { label: "Value of ready bids", tone: "tone-violet", icon: CircleDollarSign, node: <CountUp value={pipelineValue} format="cad" />, hint: `${ready.length} package${ready.length === 1 ? "" : "s"}` },
    { label: "Approved, to submit", tone: "tone-amber", icon: Send, node: <CountUp value={toSubmit.length} />, hint: toSubmit.length ? "Upload or send before closing" : "All handed in" },
    { label: "Sources", tone: unhealthy.length ? "tone-rose" : "tone-sky", icon: Radar, node: unhealthy.length ? <>{unhealthy.length} need attention</> : <>{sources.length} healthy</>, hint: "See every source", href: "/profile?tab=sources" },
  ];

  return (
    <div className="space-y-8">
      <LiveCheck initial={live}>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Approval <span className="text-gradient">Queue</span></h1>
        <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">
          {ready.length === 0 ? "Nothing waiting for you." : `${ready.length} bid package${ready.length === 1 ? " is" : "s are"} priced, written and waiting for your approval.`}
        </p>
      </LiveCheck>

      {showSetup && <SetupChecklist items={setup.items} sampleBids={setup.sampleBids} />}

      {passedTender && (
        <div role="status" className="glass animate-pop flex flex-wrap items-center justify-between gap-3 rounded-full px-5 py-2 text-sm">
          <span>Passed on <strong>{passedTender.title}</strong>. It will not come back to the queue.</span>
          <ActionButton action={restoreAction.bind(null, passedTender.id)} variant="ghost" size="sm">Undo</ActionButton>
        </div>
      )}

      {isSampleProfile(profile) && !showSetup && (
        <div className="glass tone-amber tone-wash flex gap-3 rounded-2xl px-4 py-3 text-sm">
          <AlertTriangle className="tone-text mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            You are looking at <strong>sample tenders and a sample company profile</strong>. Enter your real company details, rates and certifications in{" "}
            <Link href="/setup" className="font-medium text-primary underline underline-offset-4">the setup guide</Link> (or Company Profile &amp; Rules), then clear the sample bids. Letters only ever state what your profile says.
          </p>
        </div>
      )}

      <ul aria-label="At a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tiles.map((s, i) => {
          const inner = (
            <>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                <span className="tone-icon grid size-8 shrink-0 place-items-center rounded-xl"><s.icon className="size-4" aria-hidden /></span>
              </div>
              <p className="tone-text mt-2 text-xl font-semibold leading-8 tabular-nums tracking-tight sm:text-2xl">{s.node}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.hint}</p>
            </>
          );
          return (
            <li key={s.label} className={cn("glass lift group animate-rise tone-wash rounded-2xl", s.tone)} style={{ "--i": i } as React.CSSProperties}>
              {s.href ? <Link href={s.href} className="block h-full rounded-2xl p-4">{inner}</Link> : <div className="p-4">{inner}</div>}
            </li>
          );
        })}
        <li className={cn("glass lift group animate-rise tone-wash col-span-2 min-w-0 rounded-2xl p-4 lg:col-span-1", nextClosing ? urgencyTone(nextClosing.getTime() - Date.now()) : "tone-slate")} style={{ "--i": 4 } as React.CSSProperties}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Next deadline</p>
            <span className="tone-icon grid size-8 shrink-0 place-items-center rounded-xl"><Timer className="size-4" aria-hidden /></span>
          </div>
          <p className="tone-text mt-2 flex h-8 items-center">{nextClosing ? <DeadlineClock closingAt={nextClosing.toISOString()} /> : <span className="text-2xl font-semibold">None</span>}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{nextTender ? <Link href={`/bids/${nextTender.id}`} title={nextTender.title} className="hover:text-foreground hover:underline">{nextTender.title}</Link> : "No open bids with a closing time"}</p>
        </li>
      </ul>

      <section aria-labelledby="ready-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h2 id="ready-h" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Ready for your approval</h2>
          {legend.length > 1 && (
            <ul aria-label="Colour key: type of work" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {legend.map((c) => (
                <li key={c} className={cn("flex items-center gap-1.5", CATEGORY_TONE[c])}><span className="tone-dot size-2 rounded-full" aria-hidden /> {CATEGORIES[c].label}</li>
              ))}
            </ul>
          )}
        </div>
        {ready.length === 0 && (
          <Card className="tone-emerald tone-wash grid place-items-center gap-2 px-6 py-14 text-center">
            <span className="tone-icon grid size-14 place-items-center rounded-full"><CheckCircle2 className="size-7" aria-hidden /></span>
            <p className="mt-1 text-lg font-semibold">You are all caught up.</p>
            <p className="max-w-md text-sm text-muted-foreground">New tenders are checked automatically. Anything that scores {profile.scoreThreshold} or more is priced and drafted before it reaches you.</p>
          </Card>
        )}
        <ul className="grid gap-3">
          {ready.map((row, i) => {
            const t = tenderView(row);
            const pkg = packageView(row.bidPackage!);
            const open = pkg.complianceItems.filter((c) => c.blocking).length;
            const met = pkg.complianceItems.filter((c) => c.status === "met").length;
            const visit = t.siteVisitAt && t.siteVisitMandatory && t.siteVisitAt > new Date();
            const profit = pkg.totalPrice - pkg.totalCost;
            return (
              <li key={t.id} className="animate-rise" style={{ "--i": Math.min(i, 8) + 2 } as React.CSSProperties}>
                <Card className={cn("lift tone-bar group flex flex-col gap-4 p-4 pl-6 sm:p-5 sm:pl-7 lg:flex-row lg:items-center", CATEGORY_TONE[t.categories[0]] ?? "tone-slate")}>
                  <div className="flex min-w-0 flex-1 gap-4">
                    <ScoreRing score={t.score} decision={t.decision} />
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/bids/${t.id}`} className="text-base font-semibold leading-snug transition-colors hover:text-primary">{t.title}</Link>
                        {t.isSample && <Badge variant="outline">Sample</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {t.buyer}
                        {t.locality && ` · ${LOCALITY_BY_KEY.get(t.locality)?.name}`}
                        {t.referenceNo && ` · ${t.referenceNo}`}
                        {t.breakdown?.driveMinutes != null && ` · ${t.breakdown.driveMinutes} min drive`}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {t.categories.slice(0, 3).map((c) => <CategoryChip key={c} category={c} label={CATEGORIES[c].label} />)}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Countdown closingAt={t.closingAt?.toISOString() ?? null} />
                        {visit && <Badge variant="tone" className="tone-amber"><CalendarClock aria-hidden /> Site meeting {formatLocal(t.siteVisitAt, false)}</Badge>}
                        <Badge variant="tone" className={open ? "tone-rose" : "tone-emerald"}>{open ? <ShieldAlert aria-hidden /> : <FileCheck2 aria-hidden />} {open ? `${open} to resolve` : `Compliance ${met}/${pkg.complianceItems.length}`}</Badge>
                        <MethodChip method={t.submissionMethod}>{t.submissionMethod === "email" ? <Mail aria-hidden /> : <Upload aria-hidden />} {METHOD_LABEL[t.submissionMethod]}</MethodChip>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t pt-3 lg:flex-nowrap lg:border-0 lg:pt-0">
                    <dl className="flex gap-6 text-left lg:text-right">
                      <div>
                        <dt className="text-xs text-muted-foreground">Bid price</dt>
                        <dd className="text-lg font-semibold leading-7 tabular-nums">{cad(pkg.totalPrice)}</dd>
                        <dd className="whitespace-nowrap text-xs text-muted-foreground">{pkg.pricingSheet && pkg.pricingSheet.years > 1 ? `${pkg.pricingSheet.years} yrs · ${cad(pkg.pricingSheet.annualPrice)}/yr` : "single year"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Margin</dt>
                        <dd className="text-lg font-semibold leading-7 tabular-nums text-success">{pkg.marginPct}%</dd>
                        <dd className="whitespace-nowrap text-xs text-muted-foreground">{cad(profit)} profit</dd>
                      </div>
                    </dl>
                    <Link href={`/bids/${t.id}`} className={cn(buttonVariants({ size: "default" }), "w-full shrink-0 min-[30rem]:w-auto")}>
                      Review &amp; Approve <ArrowRight className="hover-nudge" aria-hidden />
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
          <Card className="divide-y overflow-hidden">
            {approved.map((t) => {
              const sub = t.bidPackage?.submission ?? "none";
              const done = sub === "email_sent" || sub === "submitted";
              return (
                <Link key={t.id} href={`/bids/${t.id}`} className="group flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm transition-colors hover:bg-foreground/[0.04]">
                  <span className="flex min-w-0 items-center gap-2 font-medium"><span className={cn("tone-dot size-2 shrink-0 rounded-full", done ? "tone-emerald" : "tone-amber")} aria-hidden /> <span className="min-w-0">{t.title} <span className="font-normal text-muted-foreground">· {t.buyer}</span></span></span>
                  <span className="flex items-center gap-2">
                    {!done && <Countdown closingAt={t.closingAt?.toISOString() ?? null} />}
                    <Badge variant="tone" className={done ? "tone-emerald" : "tone-amber"}>
                      {sub === "email_sent" ? "E-mailed" : sub === "submitted" ? "Submitted" : sub === "email_queued" ? "Ready to e-mail" : sub === "ready_hardcopy" ? "Print & deliver" : "Ready to upload"}
                    </Badge>
                    <ArrowRight className="hover-nudge size-4 text-muted-foreground" aria-hidden />
                  </span>
                </Link>
              );
            })}
          </Card>
        </section>
      )}

      <section aria-labelledby="others-h">
        <details className="glass group/d overflow-hidden rounded-2xl">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-3.5 text-sm hover:bg-foreground/[0.04]">
            <span id="others-h" className="flex items-center gap-2 font-medium"><ChevronRight className="size-4 text-muted-foreground transition-transform duration-300 group-open/d:rotate-90" aria-hidden /> Scored below your threshold ({others.length})</span>
            <span className="text-xs text-muted-foreground">{filteredCount} other notice{filteredCount === 1 ? "" : "s"} filtered out as not grounds work</span>
          </summary>
          <ul className="divide-y border-t">
            {others.map((row) => {
              const t = tenderView(row);
              const reason = t.breakdown?.blockers[0] ?? t.breakdown?.factors.slice().sort((a, b) => a.points / a.max - b.points / b.max)[0]?.reasons.at(-1) ?? "";
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-foreground/[0.03]">
                  <ScoreRing score={t.score} decision={t.decision} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/bids/${t.id}`} className="text-sm font-medium hover:text-primary">{t.title}</Link>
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
            {others.length === 0 && <li className="px-5 py-3 text-sm text-muted-foreground">Nothing here.</li>}
          </ul>
        </details>
      </section>

      {passedRows.length > 0 && (
        <details className="glass group/d overflow-hidden rounded-2xl">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-sm font-medium hover:bg-foreground/[0.04]"><ChevronRight className="size-4 text-muted-foreground transition-transform duration-300 group-open/d:rotate-90" aria-hidden /> Passed / archived ({passedRows.length})</summary>
          <ul className="divide-y border-t">
            {passedRows.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-2 text-sm">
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
