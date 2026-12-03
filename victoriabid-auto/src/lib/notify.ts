import nodemailer from "nodemailer";
import { formatLocal } from "./dates";
import { prisma } from "./db";
import { smtpConfigured } from "./email";
import { config } from "./settings";
import { tenderView } from "./packages";
import { getProfile, isSampleProfile } from "./profile";

/**
 * "Autonomous until final approval" only works if you hear when approval is
 * needed. After each check this e-mails one digest: new packages to approve,
 * bids closing soon that are not approved, approved bids not yet submitted,
 * and mandatory site meetings coming up. Each notice is sent once per tender.
 * Nothing is ever sent to a buyer from here.
 */

export type NoticeKind = "ready" | "closing_soon" | "not_submitted" | "site_meeting" | `addendum:${string}`;

export interface NoticeCandidate {
  tenderId: string;
  title: string;
  buyer: string;
  referenceNo: string | null;
  closingAt: Date | null;
  tenderStatus: string;
  packageStatus: string | null;
  submission: string | null;
  siteVisit: { at: string | null; mandatory: boolean; location: string | null };
  score: number | null;
  /** Addendum numbers announced by alert e-mails, and those acknowledged in the package. */
  alertAddenda?: string[];
  acknowledged?: string[];
}

export interface SourceHealth {
  key: string;
  name: string;
  kind: string;
  enabled: boolean;
  failingSince: Date | null;
  lastMessage: string;
}

export interface SourceProblem {
  key: string;
  name: string;
  since: Date;
  message: string;
}

export interface Notice {
  kind: NoticeKind;
  tender: NoticeCandidate;
  when: Date | null;
  /** Recorded as sent but left out of the e-mail, because another line already covers the bid. */
  silent?: boolean;
}

const HOUR = 3_600_000;
export const WINDOWS = { closingSoonHours: 72, notSubmittedHours: 48, siteMeetingHours: 72 };
const WAITING_TO_SUBMIT = ["email_queued", "ready_to_upload", "ready_hardcopy"];

const within = (at: Date | null, now: Date, hours: number) => !!at && at.getTime() > now.getTime() && at.getTime() - now.getTime() <= hours * HOUR;

/** Pure: which notices are due, given what has already been sent ("tenderId:kind"). */
export function selectNotices(candidates: NoticeCandidate[], alreadySent: Set<string>, now: Date): Notice[] {
  const out: Notice[] = [];
  const add = (kind: NoticeKind, tender: NoticeCandidate, when: Date | null) => {
    if (!alreadySent.has(`${tender.tenderId}:${kind}`)) out.push({ kind, tender, when });
  };
  for (const t of candidates) {
    if (t.closingAt && t.closingAt.getTime() <= now.getTime()) continue;
    const draft = t.tenderStatus === "drafted" && t.packageStatus === "draft";
    const approved = t.packageStatus === "approved";
    if (draft) add("ready", t, t.closingAt);
    if (draft && within(t.closingAt, now, WINDOWS.closingSoonHours)) add("closing_soon", t, t.closingAt);
    if (approved && WAITING_TO_SUBMIT.includes(t.submission ?? "") && within(t.closingAt, now, WINDOWS.notSubmittedHours)) add("not_submitted", t, t.closingAt);
    const meeting = t.siteVisit.at ? new Date(t.siteVisit.at) : null;
    if ((draft || approved) && t.siteVisit.mandatory && within(meeting, now, WINDOWS.siteMeetingHours)) add("site_meeting", t, meeting);
    for (const n of t.alertAddenda ?? []) {
      if ((draft || approved) && !(t.acknowledged ?? []).includes(n)) add(`addendum:${n}`, t, t.closingAt);
    }
  }
  // A bid with a new addendum is listed under "Addenda issued" only.
  const withAddendum = new Set(out.filter((n) => n.kind.startsWith("addendum:")).map((n) => n.tender.tenderId));
  return out.map((n) => (n.kind === "ready" && withAddendum.has(n.tender.tenderId) ? { ...n, silent: true } : n));
}

export const SOURCE_FAILING_HOURS = 6;

/**
 * Pure: sources that have failed for SOURCE_FAILING_HOURS or more and have not
 * been reported for this run of failures. All alert-e-mail sources share one
 * mailbox, so they are reported once.
 */
export function selectSourceProblems(sources: SourceHealth[], alreadySent: Set<string>, now: Date): SourceProblem[] {
  const failing = sources.filter((s) => s.enabled && s.failingSince && now.getTime() - s.failingSince.getTime() >= SOURCE_FAILING_HOURS * HOUR);
  const alerts = failing.filter((s) => s.kind === "alerts");
  const list: SourceProblem[] = failing.filter((s) => s.kind !== "alerts").map((s) => ({ key: s.key, name: s.name, since: s.failingSince!, message: s.lastMessage }));
  if (alerts.length) {
    const since = new Date(Math.min(...alerts.map((s) => s.failingSince!.getTime())));
    list.push({ key: "alerts", name: "Alert e-mails (mailbox and inbox folder)", since, message: alerts[0].lastMessage });
  }
  return list.filter((p) => !alreadySent.has(sourceNoticeKey(p)));
}

/** Dedupe key: one warning per source per run of failures. */
export const sourceNoticeKey = (p: { key: string; since: Date }) => `source:${p.key}:failing:${p.since.getTime()}`;

const SECTIONS: { kind: string; heading: string; line: (n: Notice) => string }[] = [
  { kind: "closing_soon", heading: "Closing soon, not approved yet", line: (n) => `closes ${formatLocal(n.when)}` },
  { kind: "site_meeting", heading: "Mandatory site meetings coming up", line: (n) => `meeting ${formatLocal(n.when)}${n.tender.siteVisit.location ? ` at ${n.tender.siteVisit.location}` : ""}` },
  { kind: "not_submitted", heading: "Approved but not submitted yet", line: (n) => `closes ${formatLocal(n.when)}; upload or send it, then mark it submitted` },
  { kind: "addendum", heading: "Addenda issued", line: (n) => `${n.kind.replace("addendum:", "Addendum No. ")}; ${n.tender.packageStatus === "approved" ? "issued after your bid went out: check whether the buyer needs a revised bid or an acknowledgement" : "download it from the portal, add it to the bid, acknowledge it and approve"}` },
  { kind: "ready", heading: "New bid packages ready for your approval", line: (n) => `score ${n.tender.score ?? "–"}, closes ${formatLocal(n.when)}` },
];

const sectionOf = (n: Notice) => (n.kind.startsWith("addendum:") ? "addendum" : n.kind);

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Pure: the digest e-mail for a set of notices. */
export function buildDigest(all: Notice[], appUrl: string | null, problems: SourceProblem[] = []): { subject: string; text: string } {
  const notices = all.filter((n) => !n.silent);
  const count = (k: string) => notices.filter((n) => sectionOf(n) === k).length;
  const parts = [
    problems.length && plural(problems.length, "source not working", "sources not working"),
    count("addendum") && plural(count("addendum"), "addendum issued", "addenda issued"),
    count("ready") && plural(count("ready"), "bid ready to approve", "bids ready to approve"),
    count("closing_soon") && plural(count("closing_soon"), "closing soon", "closing soon"),
    count("site_meeting") && plural(count("site_meeting"), "site meeting", "site meetings"),
    count("not_submitted") && plural(count("not_submitted"), "approved bid not submitted", "approved bids not submitted"),
  ].filter(Boolean);
  const lines: string[] = [];
  if (problems.length) {
    lines.push("SOURCES NOT WORKING (bids from them may be missed)", "");
    for (const p of problems) lines.push(`- ${p.name}: failing since ${formatLocal(p.since)}`, `  ${p.message}`);
    lines.push(appUrl ? `  Check them on the Profile page: ${appUrl.replace(/\/$/, "")}/profile?tab=sources` : "  Check them on the Profile page (Sources & automation).", "");
  }
  for (const s of SECTIONS) {
    const items = notices.filter((n) => sectionOf(n) === s.kind).sort((a, b) => (a.when?.getTime() ?? Infinity) - (b.when?.getTime() ?? Infinity));
    if (!items.length) continue;
    lines.push(s.heading.toUpperCase(), "");
    for (const n of items) {
      const ref = n.tender.referenceNo ? ` (${n.tender.referenceNo})` : "";
      lines.push(`- ${n.tender.title}${ref}`, `  ${n.tender.buyer}; ${s.line(n)}`);
      if (appUrl) lines.push(`  ${appUrl.replace(/\/$/, "")}/bids/${n.tender.tenderId}`);
    }
    lines.push("");
  }
  lines.push(appUrl ? `Open the approval queue: ${appUrl.replace(/\/$/, "")}/` : "Open VictoriaBid Auto to review and approve.", "", "Nothing has been sent to any buyer. Bids go out only when you approve them.");
  return { subject: `VictoriaBid Auto: ${parts.join(", ")}`, text: lines.join("\n") };
}

/** Where notices go: NOTIFY_EMAIL, else the profile e-mail. Null while the profile is still the sample. */
export async function noticeRecipient(): Promise<string | null> {
  const cfg = await config();
  if (cfg.NOTIFY_EMAIL) return cfg.NOTIFY_EMAIL;
  const profile = await getProfile();
  return profile.email && !isSampleProfile(profile) ? profile.email : null;
}

export async function noticesEnabled() {
  const cfg = await config();
  return !!cfg.SMTP_URL && cfg.NOTIFY !== "off";
}

async function mail(to: string, subject: string, text: string) {
  const profile = await getProfile();
  const cfg = await config();
  const transport = nodemailer.createTransport(cfg.SMTP_URL);
  await transport.sendMail({ from: cfg.SMTP_FROM || `VictoriaBid Auto <${profile.email}>`, to, subject, text });
}

/** Called after every check. Never throws: a failed digest is retried next time. */
export async function sendDigest(now = new Date()): Promise<string> {
  try {
    if (!(await noticesEnabled())) return "E-mail notices off (sending not set up, or notices turned off).";
    const to = await noticeRecipient();
    if (!to) return "E-mail notices waiting for your own e-mail address in the profile.";
    const rows = await prisma.tender.findMany({
      where: { isSample: false, status: { in: ["drafted", "approved"] } },
      include: { bidPackage: true, documents: { where: { url: "alert" }, select: { fileName: true } } },
    });
    const candidates: NoticeCandidate[] = rows.map((r) => {
      const t = tenderView(r);
      return {
        tenderId: r.id, title: r.title, buyer: r.buyer, referenceNo: r.referenceNo || null, closingAt: r.closingAt, tenderStatus: r.status,
        packageStatus: r.bidPackage?.status ?? null, submission: r.bidPackage?.submission ?? null, siteVisit: t.extracted.siteVisit, score: r.score,
        alertAddenda: r.documents.map((d) => /Addendum No\. (\S+)/.exec(d.fileName)?.[1] ?? "?"),
        acknowledged: r.bidPackage ? JSON.parse(r.bidPackage.acknowledgedAddenda || "[]") : [],
      };
    });
    const sent = await prisma.notice.findMany({ select: { tenderId: true, kind: true } });
    const sentKeys = new Set(sent.map((s) => `${s.tenderId}:${s.kind}`));
    const due = selectNotices(candidates, sentKeys, now);
    const sources = await prisma.source.findMany({ select: { key: true, name: true, kind: true, enabled: true, failingSince: true, lastMessage: true } });
    const problems = selectSourceProblems(sources, sentKeys, now);
    if (!due.length && !problems.length) return "No new notices to send.";
    const { subject, text } = buildDigest(due, (await config()).APP_URL ?? null, problems);
    await mail(to, subject, text);
    // Recorded only after the e-mail went out, so a failed send is tried again next check.
    const records = [
      ...due.map((n) => ({ tenderId: n.tender.tenderId, kind: n.kind as string })),
      // Source warnings reuse the table: "tenderId" holds "source:<key>".
      ...problems.map((p) => { const [a, b, ...rest] = sourceNoticeKey(p).split(":"); return { tenderId: `${a}:${b}`, kind: rest.join(":") }; }),
    ];
    for (const r of records) await prisma.notice.upsert({ where: { tenderId_kind: r }, create: r, update: {} });
    return `Sent a notice e-mail (${due.length + problems.length} item(s)) to ${to}.`;
  } catch (error) {
    return `Could not send the notice e-mail: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Profile page "Send test e-mail". */
export async function sendTestNotice(): Promise<string> {
  if (!(await smtpConfigured())) throw new Error("E-mail sending is not set up. Add it under Connections first.");
  const to = await noticeRecipient();
  if (!to) throw new Error("Enter your own e-mail address in the profile first (it is still the sample address).");
  await mail(to, "VictoriaBid Auto: test e-mail", "This is a test from VictoriaBid Auto.\n\nBid notices (packages ready to approve, deadlines, site meetings) will arrive at this address.");
  return `Test e-mail sent to ${to}.`;
}
