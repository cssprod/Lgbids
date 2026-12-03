import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileCheck2, PlugZap, Radar } from "lucide-react";
import { aiEnabled } from "@/lib/ai/extract";
import { authEnabled } from "@/lib/auth";
import { ALERTS_DIR } from "@/lib/connectors/alerts";
import { mailboxConfig } from "@/lib/connectors/mailbox";
import { prisma } from "@/lib/db";
import { smtpConfigured } from "@/lib/email";
import { backupDir, lastBackup } from "@/lib/backup";
import { formatLocal } from "@/lib/dates";
import { liveStatus } from "@/lib/live";
import { noticeRecipient, noticesEnabled } from "@/lib/notify";
import { ensureSources } from "@/lib/pipeline";
import { getProfile, isSampleProfile } from "@/lib/profile";
import { CHECK_PRESETS, scheduleDescription } from "@/lib/scheduler";
import { config, settingsView } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { ComplianceDocs } from "@/components/compliance-docs";
import { AiSettings, MailboxSettings, NoPasswordNote, NoticeSettings, ScheduleSettings, SendingSettings } from "@/components/connections";
import { LiveCheck } from "@/components/live";
import { ProfileForm } from "@/components/profile-form";
import { SourcesPanel } from "@/components/sources-panel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Company Profile & Rules" };

const TABS = [
  { key: "company", label: "Company & rules", icon: Building2, tone: "tone-violet" },
  { key: "documents", label: "Documents", icon: FileCheck2, tone: "tone-teal" },
  { key: "connections", label: "Connections", icon: PlugZap, tone: "tone-sky" },
  { key: "sources", label: "Sources & checks", icon: Radar, tone: "tone-orange" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: requested } = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === requested) ? (requested as Tab) : "company";
  const profile = await getProfile();
  return (
    <div className="space-y-6 pb-16">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Company Profile <span className="text-gradient">&amp; Rules</span></h1>
        <p className="mt-1 text-sm text-muted-foreground">Everything the system uses to find, score, price, write and send your bids.</p>
      </div>
      <nav aria-label="Profile sections">
        <ul className="glass grid grid-cols-2 gap-1 rounded-3xl p-1 sm:flex sm:w-max sm:rounded-full">
          {TABS.map((t) => (
            <li key={t.key}>
              <Link
                href={t.key === "company" ? "/profile" : `/profile?tab=${t.key}`}
                aria-current={tab === t.key ? "page" : undefined}
                scroll={false}
                className={cn("group flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-transparent px-3.5 text-sm sm:h-9 font-medium transition-all duration-300", t.tone, tab === t.key ? "tone-chip shadow-sm" : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground")}
              >
                <t.icon className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-110" aria-hidden /> {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {tab === "company" && <CompanyTab profile={profile} />}
      {tab === "documents" && <DocumentsTab />}
      {tab === "connections" && <ConnectionsTab profileEmail={isSampleProfile(profile) ? "" : profile.email} />}
      {tab === "sources" && <SourcesTab />}
    </div>
  );
}

function CompanyTab({ profile }: { profile: Awaited<ReturnType<typeof getProfile>> }) {
  const { updatedAt: _u, ...editable } = profile;
  return (
    <>
      <p className="text-sm text-muted-foreground">Saving re-scores every open tender and re-prices drafts you have not edited.</p>
      <ProfileForm profile={editable} sample={isSampleProfile(profile)} />
    </>
  );
}

async function DocumentsTab() {
  const docs = await prisma.complianceDoc.findMany({ select: { id: true, kind: true, fileName: true, expiresAt: true, uploadedAt: true }, orderBy: { uploadedAt: "desc" } });
  return <ComplianceDocs docs={docs.map((d) => ({ ...d, expiresAt: d.expiresAt?.toISOString() ?? null, uploadedAt: d.uploadedAt.toISOString() }))} />;
}

async function ConnectionsTab({ profileEmail }: { profileEmail: string }) {
  const [view, notify, backup, smtp] = await Promise.all([settingsView(), noticeStatus(), backupStatus(), smtpConfigured()]);
  return (
    <div className="space-y-6">
      {!authEnabled() && <NoPasswordNote />}
      <MailboxSettings view={view} />
      <SendingSettings view={view} canSendTest={smtp} />
      <NoticeSettings view={view} profileEmail={profileEmail} status={notify} />
      <ScheduleSettings view={view} presets={CHECK_PRESETS} backup={backup} />
      <AiSettings view={view} />
    </div>
  );
}

async function SourcesTab() {
  await ensureSources();
  const [sources, runs, live, cfg, ai, smtp, schedule] = await Promise.all([
    prisma.source.findMany({ orderBy: [{ enabled: "desc" }, { name: "asc" }] }),
    prisma.ingestRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
    liveStatus(),
    config(),
    aiEnabled(),
    smtpConfigured(),
    scheduleDescription(),
  ]);
  return (
    <div className="space-y-4">
      <LiveCheck initial={live} align="center">
        <p className="max-w-2xl text-sm text-muted-foreground">This page updates on its own while a check runs.</p>
      </LiveCheck>
      <SourcesPanel
        sources={sources.map((s) => ({ key: s.key, name: s.name, kind: s.kind, url: s.url, enabled: s.enabled, notes: s.notes, lastRunAt: s.lastRunAt?.toISOString() ?? null, lastStatus: s.lastStatus, lastMessage: s.lastMessage, lastFound: s.lastFound, failingSince: s.failingSince?.toISOString() ?? null }))}
        runs={runs.map((r) => ({ id: r.id, startedAt: r.startedAt.toISOString(), status: r.status, trigger: r.trigger, found: r.found, added: r.added, drafted: r.drafted, log: r.log }))}
        alertsDir={ALERTS_DIR}
        schedule={schedule}
        ai={ai}
        smtp={smtp}
        mailbox={mailboxLabel(cfg)}
      />
    </div>
  );
}

/** "user on host, folder" when the alert mailbox is set up; never shows the password. */
function mailboxLabel(cfg: Record<string, string | undefined>): string | null {
  try {
    const c = mailboxConfig(cfg);
    return c ? `${c.user} on ${c.host}, folder "${c.folder}"` : null;
  } catch (error) {
    return error instanceof Error ? error.message : "The mailbox address could not be read.";
  }
}

async function noticeStatus(): Promise<string> {
  if (!(await smtpConfigured())) return "Off until sending e-mail is set up above.";
  if ((await config()).NOTIFY === "off") return "Turned off.";
  const to = await noticeRecipient();
  return (await noticesEnabled()) && to ? `On; they go to ${to}.` : "They start once your own e-mail address is in the profile.";
}

async function backupStatus(): Promise<{ text: string; ok: boolean }> {
  const last = await lastBackup();
  if (!last) return { text: `No backup yet. Copies go to ${backupDir()}.`, ok: true };
  return last.ok ? { text: `Last backup ${formatLocal(last.at)}, in ${backupDir()}.`, ok: true } : { text: `${last.message} (${formatLocal(last.at)})`, ok: false };
}
