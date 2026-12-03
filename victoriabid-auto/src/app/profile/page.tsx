import type { Metadata } from "next";
import { aiEnabled } from "@/lib/ai/extract";
import { ALERTS_DIR } from "@/lib/connectors/alerts";
import { prisma } from "@/lib/db";
import { smtpConfigured } from "@/lib/email";
import { mailboxConfig } from "@/lib/connectors/mailbox";
import { noticeRecipient, noticesEnabled } from "@/lib/notify";
import { backupDir, lastBackup } from "@/lib/backup";
import { formatLocal } from "@/lib/dates";
import { ensureSources } from "@/lib/pipeline";
import { getProfile, isSampleProfile } from "@/lib/profile";
import { scheduleDescription } from "@/lib/scheduler";
import { ProfileForm } from "@/components/profile-form";
import { ComplianceDocs } from "@/components/compliance-docs";
import { SourcesPanel } from "@/components/sources-panel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Company Profile & Rules" };

export default async function ProfilePage() {
  await ensureSources();
  const [profile, docs, sources, runs] = await Promise.all([
    getProfile(),
    prisma.complianceDoc.findMany({ select: { id: true, kind: true, fileName: true, expiresAt: true, uploadedAt: true }, orderBy: { uploadedAt: "desc" } }),
    prisma.source.findMany({ orderBy: [{ enabled: "desc" }, { name: "asc" }] }),
    prisma.ingestRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
  ]);
  const { updatedAt: _u, ...editable } = profile;
  return (
    <div className="space-y-8 pb-16">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Company Profile &amp; Rules</h1>
        <p className="mt-1 text-sm text-muted-foreground">Everything the system uses to score, price and write your bids. Saving re-scores every open tender.</p>
      </div>
      <ProfileForm profile={editable} sample={isSampleProfile(profile)} />
      <ComplianceDocs docs={docs.map((d) => ({ ...d, expiresAt: d.expiresAt?.toISOString() ?? null, uploadedAt: d.uploadedAt.toISOString() }))} />
      <SourcesPanel
        sources={sources.map((s) => ({ key: s.key, name: s.name, kind: s.kind, url: s.url, enabled: s.enabled, notes: s.notes, lastRunAt: s.lastRunAt?.toISOString() ?? null, lastStatus: s.lastStatus, lastMessage: s.lastMessage, lastFound: s.lastFound, failingSince: s.failingSince?.toISOString() ?? null }))}
        runs={runs.map((r) => ({ id: r.id, startedAt: r.startedAt.toISOString(), status: r.status, trigger: r.trigger, found: r.found, added: r.added, drafted: r.drafted, log: r.log }))}
        alertsDir={ALERTS_DIR}
        schedule={scheduleDescription()}
        ai={aiEnabled()}
        smtp={smtpConfigured()}
        mailbox={mailboxLabel()}
        notify={await noticeStatus()}
        backup={await backupStatus()}
      />
    </div>
  );
}

/** "user@host / folder" when the alert mailbox is set up; never shows the password. */
function mailboxLabel(): string | null {
  try {
    const c = mailboxConfig();
    return c ? `${c.user} on ${c.host}, folder "${c.folder}"` : null;
  } catch (error) {
    return error instanceof Error ? error.message : "IMAP_URL could not be read.";
  }
}

async function noticeStatus(): Promise<string> {
  if (!smtpConfigured()) return "Notice e-mails off: set SMTP_URL to be told when bids need you.";
  if (process.env.NOTIFY === "off") return "Notice e-mails turned off (NOTIFY=off).";
  const to = await noticeRecipient();
  return noticesEnabled() && to ? `Notices (ready to approve, deadlines, site meetings) go to ${to}.` : "Notices start once your own e-mail address is in the profile.";
}

async function backupStatus(): Promise<{ text: string; ok: boolean }> {
  const last = await lastBackup();
  if (!last) return { text: `No backup yet. Nightly copies go to ${backupDir()}.`, ok: true };
  return last.ok ? { text: `Last backup ${formatLocal(last.at)}. Nightly copies go to ${backupDir()}.`, ok: true } : { text: `${last.message} (${formatLocal(last.at)})`, ok: false };
}
