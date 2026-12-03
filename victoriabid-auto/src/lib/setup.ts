import { prisma } from "./db";
import { getProfile, isSampleProfile, profileGaps } from "./profile";
import { config } from "./settings";

/**
 * The first-run guide (/setup): which steps are done. "Done" comes from the
 * data itself where it can (a real profile, a document on file, a connected
 * mailbox); the guide's own record only adds steps the person saved or skipped.
 */

export const SETUP_STEPS = [
  { key: "company", title: "Your company", blurb: "Name, contact and numbers that go on every letter." },
  { key: "work", title: "Services & rates", blurb: "What you bid on and what your crew costs." },
  { key: "area", title: "Where you work", blurb: "Your yard, how far you travel and when a bid is worth drafting." },
  { key: "documents", title: "Insurance & safety documents", blurb: "Attached to every package." },
  { key: "alerts", title: "Alert e-mails", blurb: "How BC Bid, Bonfire and other portals' notices reach the app." },
  { key: "sending", title: "Sending & notices", blurb: "Sending e-mail bids, and being told when a bid needs you." },
  { key: "finish", title: "Finish", blurb: "Clear the sample bids and run the first real check." },
] as const;
export type SetupStepKey = (typeof SETUP_STEPS)[number]["key"];

const STATE_KEY = "setup";

export interface SetupRecord {
  started: string;
  steps: Partial<Record<SetupStepKey, "done" | "skipped">>;
  finished: string | null;
  dismissed: boolean;
}

export async function loadSetup(): Promise<SetupRecord | null> {
  const row = await prisma.appState.findUnique({ where: { key: STATE_KEY } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as SetupRecord;
  } catch {
    return null;
  }
}

export async function updateSetup(change: (r: SetupRecord) => SetupRecord): Promise<SetupRecord> {
  const current = (await loadSetup()) ?? { started: new Date().toISOString(), steps: {}, finished: null, dismissed: false };
  const next = change(current);
  const value = JSON.stringify(next);
  await prisma.appState.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value }, update: { value } });
  return next;
}

export interface ChecklistItem {
  key: SetupStepKey;
  title: string;
  blurb: string;
  done: boolean;
  skipped: boolean;
  optional: boolean;
}

export async function setupChecklist(): Promise<{ items: ChecklistItem[]; record: SetupRecord | null; sampleProfile: boolean; sampleBids: number }> {
  const [record, profile, docs, cfg, sampleBids] = await Promise.all([
    loadSetup(),
    getProfile(),
    prisma.complianceDoc.count(),
    config(),
    prisma.tender.count({ where: { isSample: true } }),
  ]);
  const sample = isSampleProfile(profile);
  const saved = (k: SetupStepKey) => record?.steps[k] === "done";
  const done: Record<SetupStepKey, boolean> = {
    company: !sample && profileGaps(profile).length === 0,
    work: saved("work") || (!sample && profile.services.length > 0),
    area: saved("area") || !sample,
    documents: docs > 0 || saved("documents"),
    alerts: !!cfg.IMAP_URL,
    sending: !!cfg.SMTP_URL,
    finish: !!record?.finished,
  };
  const items = SETUP_STEPS.map((s) => ({
    key: s.key,
    title: s.title,
    blurb: s.blurb,
    done: done[s.key],
    skipped: record?.steps[s.key] === "skipped",
    optional: s.key === "documents" || s.key === "alerts" || s.key === "sending",
  }));
  return { items, record, sampleProfile: sample, sampleBids };
}

/** Removes the demo tenders and turns the sample source off, so only real bids remain. */
export async function removeSampleData(): Promise<number> {
  const { count } = await prisma.tender.deleteMany({ where: { isSample: true } });
  await prisma.source.updateMany({ where: { kind: "sample" }, data: { enabled: false } });
  return count;
}
