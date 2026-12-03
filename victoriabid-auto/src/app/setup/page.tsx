import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Inbox, MailCheck, ShieldCheck, Sparkles } from "lucide-react";
import { authEnabled } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { smtpConfigured } from "@/lib/email";
import { noticeRecipient } from "@/lib/notify";
import { getProfile, isSampleProfile } from "@/lib/profile";
import { settingsView } from "@/lib/settings";
import { SETUP_STEPS, setupChecklist, updateSetup, type SetupStepKey } from "@/lib/setup";
import { ComplianceDocs } from "@/components/compliance-docs";
import { MailboxSettings, NoPasswordNote, NoticeSettings, SendingSettings } from "@/components/connections";
import { AreaFields, CapabilitiesFields, CompanyFields, InsuranceFields, RatesFields, type Editable } from "@/components/profile-form";
import { ContinueBar, FinishForm, SetupStepper, StepForm } from "@/components/setup";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up" };

const KEYS = SETUP_STEPS.map((s) => s.key);
const href = (key: SetupStepKey) => `/setup?step=${key}`;

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step: requested } = await searchParams;
  const { items, record, sampleBids } = await setupChecklist();
  // Opening the guide once is enough: the queue no longer sends people here.
  if (!record) await updateSetup((r) => r);
  const step = KEYS.includes(requested as SetupStepKey) ? (requested as SetupStepKey) : null;

  if (!step) return <Welcome firstStep={items.find((i) => !i.done)?.key ?? "company"} />;

  const index = KEYS.indexOf(step);
  const meta = SETUP_STEPS[index];
  const next = index + 1 < KEYS.length ? href(KEYS[index + 1]) : "/";
  const back = index > 0 ? href(KEYS[index - 1]) : "/setup";
  const doneCount = items.filter((i) => i.key !== "finish" && i.done).length;

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
      <aside className="hidden lg:block">
        <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Setup</p>
        <SetupStepper items={items} current={step} />
        <Link href="/" className="mt-4 flex h-9 items-center rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground">Finish later</Link>
      </aside>
      <div className="min-w-0 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground lg:hidden">
            <span>Step {index + 1} of {KEYS.length}</span>
            <Link href="/" className="-mr-2 inline-flex h-8 items-center rounded-full px-2 hover:bg-foreground/[0.06] hover:text-foreground">Finish later</Link>
          </div>
          <Progress value={((index + 1) / KEYS.length) * 100} className="lg:hidden" label="Setup progress" />
          <h1 className="text-3xl font-semibold tracking-tight">{meta.title}</h1>
          <p className="text-sm text-muted-foreground">{meta.blurb}</p>
        </div>
        <Step step={step} next={next} back={back} sampleBids={sampleBids} doneCount={doneCount} items={items} />
      </div>
    </div>
  );
}

function Welcome({ firstStep }: { firstStep: SetupStepKey }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-4">
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm font-medium text-primary"><Sparkles className="size-4" aria-hidden /> Welcome to VictoriaBid Auto</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Let&apos;s set it up for <span className="text-gradient">your company</span></h1>
        <p className="text-muted-foreground">About ten minutes. After that it finds grounds and landscaping tenders around Greater Victoria, scores them against your rules, prices them from your rates and writes the proposal. You only approve.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {[
          { icon: ShieldCheck, tone: "tone-emerald", title: "Your company", text: "Details, services, rates and documents. Letters state only what you enter." },
          { icon: Inbox, tone: "tone-sky", title: "Alert e-mails", text: "Connect the mailbox that gets BC Bid, Bonfire and other alerts (read-only)." },
          { icon: MailCheck, tone: "tone-violet", title: "Sending", text: "Optional: send e-mail bids after approval, and get told when a bid needs you." },
        ].map((c, i) => (
          <li key={c.title} className={`glass lift group animate-rise tone-wash space-y-2 rounded-2xl p-4 ${c.tone}`} style={{ "--i": i + 1 } as React.CSSProperties}>
            <span className="tone-icon grid size-10 place-items-center rounded-xl"><c.icon className="size-5" aria-hidden /></span>
            <p className="font-medium">{c.title}</p>
            <p className="text-sm text-muted-foreground">{c.text}</p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={href(firstStep)} className={buttonVariants({ size: "lg" })}>Start <ArrowRight className="hover-nudge" aria-hidden /></Link>
        <Link href="/" className={buttonVariants({ variant: "ghost", size: "lg" })}>Look around with sample bids first</Link>
      </div>
      <p className="text-xs text-muted-foreground">You can stop at any point; a checklist on the queue picks up where you left off.</p>
    </div>
  );
}

/** Sample values are blanked here so nobody keeps "Sample Grounds Co." by accident. */
function editable(profile: Awaited<ReturnType<typeof getProfile>>): Editable {
  const { updatedAt: _u, ...p } = profile;
  if (!isSampleProfile(profile)) return p;
  return { ...p, companyName: "", contactName: "", contactTitle: "", email: "", phone: "", address: "", website: "", yearsInBusiness: null };
}

async function Step({ step, next, back, sampleBids, doneCount, items }: { step: SetupStepKey; next: string; back: string; sampleBids: number; doneCount: number; items: Awaited<ReturnType<typeof setupChecklist>>["items"] }) {
  switch (step) {
    case "company": {
      const p = editable(await getProfile());
      return <StepForm step="company" next={next} back={back}><CompanyFields p={p} /></StepForm>;
    }
    case "work": {
      const p = editable(await getProfile());
      return (
        <StepForm step="work" next={next} back={back}>
          <p className="text-sm text-muted-foreground">Typical Greater Victoria figures are filled in. Change them to your own: every price is built from them.</p>
          <CapabilitiesFields p={p} />
          <RatesFields p={p} />
        </StepForm>
      );
    }
    case "area": {
      const p = editable(await getProfile());
      return <StepForm step="area" next={next} back={back}><AreaFields p={p} /></StepForm>;
    }
    case "documents": {
      const [p, docs] = await Promise.all([getProfile().then(editable), prisma.complianceDoc.findMany({ select: { id: true, kind: true, fileName: true, expiresAt: true, uploadedAt: true }, orderBy: { uploadedAt: "desc" } })]);
      return (
        <div className="space-y-6">
          <ComplianceDocs docs={docs.map((d) => ({ ...d, expiresAt: d.expiresAt?.toISOString() ?? null, uploadedAt: d.uploadedAt.toISOString() }))} />
          <StepForm step="documents" next={next} back={back}><InsuranceFields p={p} /></StepForm>
        </div>
      );
    }
    case "alerts": {
      const view = await settingsView();
      const connected = view.env.includes("IMAP_URL") || (!!view.values.imapHost && view.saved.imapPassword);
      return (
        <div className="space-y-6">
          {!authEnabled() && <NoPasswordNote />}
          <Card className="space-y-2 p-5 text-sm">
            <p className="font-medium">First, sign up for alerts with the address you will connect below:</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li><strong className="text-foreground">BC Bid</strong>: province, school districts (SD61, SD62, SD63), Island Health, many municipalities.</li>
              <li><strong className="text-foreground">Bonfire</strong>: City of Victoria, Saanich, Central and North Saanich, UVic. Follow each organisation&apos;s portal.</li>
              <li><strong className="text-foreground">CivicInfo BC</strong>: Langford, Colwood, Sooke, View Royal and other local governments.</li>
              <li><strong className="text-foreground">CanadaBuys</strong> and <strong className="text-foreground">MERX</strong>: federal sites such as DND Esquimalt and Parks Canada.</li>
            </ul>
            <p className="text-muted-foreground">Those sites ask automated readers to stay out, so their notices reach the app only through these e-mails. Links in the e-mails are never opened.</p>
          </Card>
          <MailboxSettings view={view} setupStep="alerts" />
          <ContinueBar step="alerts" next={next} back={back} complete={connected} skipLabel="Skip: I'll save alert e-mails into the folder" />
        </div>
      );
    }
    case "sending": {
      const [view, smtp, profile, to] = await Promise.all([settingsView(), smtpConfigured(), getProfile(), noticeRecipient()]);
      return (
        <div className="space-y-6">
          <SendingSettings view={view} setupStep="sending" canSendTest={smtp && !!to} />
          <NoticeSettings view={view} profileEmail={isSampleProfile(profile) ? "" : profile.email} status={smtp ? (to ? `Notices will go to ${to}.` : "Add your own e-mail in step 1 to receive them.") : "Notices need sending e-mail (above)."} />
          <ContinueBar step="sending" next={next} back={back} complete={smtp} skipLabel="Skip: I'll send bids myself" />
        </div>
      );
    }
    case "finish": {
      const open = items.filter((i) => i.key !== "finish" && !i.done);
      return (
        <div className="space-y-6">
          <Card className="space-y-2 p-5">
            <p className="font-medium">{doneCount} of {items.length - 1} steps done.</p>
            {open.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {open.map((i) => (
                  <li key={i.key}>
                    <Link href={href(i.key)} className="font-medium text-primary underline underline-offset-4">{i.title}</Link>
                    <span className="text-muted-foreground"> — {i.key === "company" ? "letters would still carry sample details; fill this in before you approve a real bid." : i.optional ? "optional; you can do it later in Company Profile & Rules." : "not saved yet."}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Everything is in place.</p>}
          </Card>
          <FinishForm sampleBids={sampleBids} back={back} />
        </div>
      );
    }
  }
}
