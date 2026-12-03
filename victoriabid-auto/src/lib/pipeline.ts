import { createHash } from "node:crypto";
import type { Tender } from "@/generated/prisma/client";
import { aiExtract } from "./ai/extract";
import type { AlertItem } from "./connectors/alerts";
import { collectAlerts } from "./connectors/intake";
import { sendDigest } from "./notify";
import { applyAddendumAlert } from "./addenda";
import type { MailboxPosition } from "./connectors/mailbox";
import { connectorFor, DEFAULT_SOURCES } from "./connectors/registry";
import { prisma } from "./db";
import { extractRfp } from "./extract";
import { detectLocality, driveEstimate } from "./geo";
import { classify } from "./keywords";
import { draftPackage } from "./packages";
import { autoPrice } from "./pricing";
import { getProfile, ratesOf, rulesOf, type ProfileView } from "./profile";
import { scoreTender } from "./scoring";
import { ExtractedRfp, parseJson, StringList, type RawTender } from "./types";

/** Adds any built-in source that is missing; never changes the user's on/off choices. */
export async function ensureSources() {
  for (const s of DEFAULT_SOURCES) {
    await prisma.source.upsert({
      where: { key: s.key },
      create: { key: s.key, name: s.name, kind: s.kind, url: s.url, buyers: JSON.stringify(s.buyers), enabled: s.enabled, notes: s.notes },
      update: { name: s.name, kind: s.kind, url: s.url, buyers: JSON.stringify(s.buyers), notes: s.notes },
    });
  }
}

function fullText(t: { title: string; description: string }, docs: { text: string }[]) {
  return [t.title, t.description, ...docs.map((d) => d.text)].join("\n\n");
}

/**
 * Extract → locate → price estimate → score → (auto) draft package.
 * Runs on ingestion, when documents are added, and when the profile changes.
 */
export async function analyseTender(id: string, profile: ProfileView, opts: { reextract?: boolean } = {}): Promise<{ drafted: boolean }> {
  const tender = await prisma.tender.findUniqueOrThrow({ where: { id }, include: { documents: true, bidPackage: true } });
  const text = fullText(tender, tender.documents);
  let extracted = opts.reextract === false ? parseJson<ExtractedRfp | null>(ExtractedRfp, tender.extracted, null) : null;
  const fresh = !extracted;
  if (!extracted) extracted = (await aiExtract({ title: tender.title, buyer: tender.buyer, text })) ?? extractRfp(text, tender.closingAt);
  // Addenda amend the RFP: a closing date, term or site meeting they state replaces the original, newest last.
  if (fresh) for (const doc of tender.documents.filter((d) => d.kind === "addendum").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const a = extractRfp(doc.text);
    const closingChanged = /clos|deadline|extended/i.test(doc.text) && a.closingAt;
    extracted = {
      ...extracted,
      closingAt: closingChanged ? a.closingAt : extracted.closingAt,
      termMonths: a.termMonths ?? extracted.termMonths,
      siteVisit: a.siteVisit.at ? a.siteVisit : extracted.siteVisit,
      notes: [...extracted.notes, `Amended by ${doc.fileName}.`],
    };
  }
  const closingAt = extracted.closingAt ? new Date(extracted.closingAt) : tender.closingAt;
  const cls = classify(tender.title, text, parseJson(StringList, tender.classificationCodes, []));
  const locality = detectLocality(tender.buyer, tender.title, extracted.sites.join(" "), tender.description);
  const drive = locality ? driveEstimate(profile.yardLocality, locality) : null;
  const estimate = autoPrice(extracted, ratesOf(profile), drive?.minutes ?? null);
  const result = scoreTender(
    { locality, categories: cls.categories, extracted, closingAt, annualValue: extracted.estimatedValue ?? estimate.annualPrice },
    rulesOf(profile),
  );
  const final = ["approved", "passed"].includes(tender.status);
  const sv = extracted.siteVisit;
  await prisma.tender.update({
    where: { id },
    data: {
      extracted: JSON.stringify(extracted),
      referenceNo: tender.referenceNo || extracted.referenceNo || "",
      closingAt,
      siteVisitAt: sv.at ? new Date(sv.at) : null,
      siteVisitMandatory: sv.mandatory,
      submissionMethod: extracted.submission.method,
      submissionEmail: extracted.submission.email ?? "",
      termMonths: extracted.termMonths,
      estimatedValue: extracted.estimatedValue,
      locality,
      categories: JSON.stringify(cls.categories),
      score: result.score,
      decision: result.decision,
      scoreBreakdown: JSON.stringify(result),
      status: final ? tender.status : tender.bidPackage ? "drafted" : "ranked",
    },
  });
  if (final) return { drafted: false };
  const qualifies = result.decision === "go" && result.score >= profile.scoreThreshold;
  if (qualifies || tender.bidPackage) {
    const outcome = await draftPackage(id, profile);
    return { drafted: outcome === "created" };
  }
  return { drafted: false };
}

async function ingestItem(sourceKey: string, raw: RawTender, profile: ProfileView): Promise<{ added: boolean; drafted: boolean }> {
  const docs = raw.documents ?? [];
  const text = fullText({ title: raw.title, description: raw.description ?? "" }, docs);
  const hash = createHash("sha1").update(text + (raw.closingAt?.toISOString() ?? "")).digest("hex");
  const existing = await prisma.tender.findUnique({ where: { sourceKey_externalId: { sourceKey, externalId: raw.externalId } } });
  // Samples keep the dates of the day they were first loaded.
  if (existing && (existing.contentHash === hash || existing.isSample)) return { added: false, drafted: false };
  const cls = classify(raw.title, text, raw.classificationCodes ?? []);
  const data = {
    title: raw.title,
    buyer: raw.buyer,
    referenceNo: raw.referenceNo ?? "",
    description: raw.description ?? "",
    url: raw.url ?? "",
    publishedAt: raw.publishedAt ?? null,
    closingAt: raw.closingAt ?? null,
    classificationCodes: JSON.stringify(cls.codes),
    categories: JSON.stringify(cls.categories),
    rawText: text.slice(0, 200_000),
    contentHash: hash,
    isSample: !!raw.isSample,
  };
  let tender: Tender;
  if (existing) {
    tender = await prisma.tender.update({ where: { id: existing.id }, data });
    if (docs.length) await prisma.tenderDocument.deleteMany({ where: { tenderId: existing.id, url: { notIn: ["upload", "alert"] } } });
  } else {
    tender = await prisma.tender.create({ data: { ...data, sourceKey, externalId: raw.externalId, status: cls.relevant ? "new" : "filtered" } });
  }
  if (docs.length) {
    await prisma.tenderDocument.createMany({ data: docs.map((d) => ({ tenderId: tender.id, kind: d.kind, fileName: d.fileName, url: d.url ?? "", text: d.text })) });
  }
  if (!cls.relevant) {
    await prisma.tender.update({ where: { id: tender.id }, data: { status: "filtered", decision: "nogo", score: null } });
    return { added: !existing, drafted: false };
  }
  const { drafted } = await analyseTender(tender.id, profile);
  return { added: !existing, drafted };
}

function matchesBuyer(item: AlertItem, buyers: string[]) {
  const hay = `${item.buyer} ${item.title} ${item.description ?? ""}`.toLowerCase();
  return buyers.some((b) => hay.includes(b.toLowerCase()));
}

const MAILBOX_POSITION = "alert-mailbox-position";

/** Start of the current run of failed checks, kept until a check works again. */
const failingSince = (s: { failingSince: Date | null }, status: string, now: Date) => (status === "error" || status === "blocked" ? (s.failingSince ?? now) : null);

export interface RunProgress {
  stage: "sources" | "alerts" | "processing" | "notices" | "done";
  sources: { key: string; name: string; state: "waiting" | "checking" | "done"; status?: string; message?: string; found?: number }[];
  processed: number;
  total: number;
}

export type IngestResult = { skipped: true } | { skipped: false; found: number; added: number; drafted: number };

// On globalThis: the scheduler (instrumentation) and server actions load separate copies of this module.
const lock = globalThis as unknown as { vbaIngestRunning?: boolean };

/**
 * Starts a check in the background and returns as soon as it is recorded, so
 * the page can follow its progress. `done` settles when the check finishes.
 */
export async function startIngest(trigger: "schedule" | "manual" | "startup" = "manual"): Promise<{ runId: string; already: boolean; done: Promise<IngestResult> }> {
  if (lock.vbaIngestRunning) {
    const current = await prisma.ingestRun.findFirst({ where: { status: "running" }, orderBy: { startedAt: "desc" } });
    return { runId: current?.id ?? "", already: true, done: Promise.resolve({ skipped: true }) };
  }
  lock.vbaIngestRunning = true;
  try {
    const run = await prisma.ingestRun.create({ data: { trigger } });
    const done = executeRun(run.id).finally(() => {
      lock.vbaIngestRunning = false;
    });
    return { runId: run.id, already: false, done };
  } catch (error) {
    lock.vbaIngestRunning = false;
    throw error;
  }
}

export async function runIngest(trigger: "schedule" | "manual" | "startup" = "manual"): Promise<IngestResult> {
  return (await startIngest(trigger)).done;
}

async function executeRun(runId: string): Promise<IngestResult> {
  const log: string[] = [];
  let found = 0, added = 0, drafted = 0, failures = 0;
  const progress: RunProgress = { stage: "sources", sources: [], processed: 0, total: 0 };
  const save = () => prisma.ingestRun.update({ where: { id: runId }, data: { progress: JSON.stringify(progress), found, added, drafted } }).catch(() => undefined);
  const mark = (key: string, patch: Partial<RunProgress["sources"][number]>) => {
    const row = progress.sources.find((r) => r.key === key);
    if (row) Object.assign(row, patch);
    return save();
  };
  try {
    await ensureSources();
    const profile = await getProfile();
    const sources = await prisma.source.findMany({ where: { enabled: true }, orderBy: { name: "asc" } });
    const now = new Date();
    const batches: { sourceKey: string; items: RawTender[] }[] = [];
    const direct = sources.filter((s) => s.kind !== "alerts" && connectorFor(s.kind));
    progress.sources = direct.map((s) => ({ key: s.key, name: s.name, state: "waiting" as const }));
    if (sources.some((s) => s.kind === "alerts")) progress.sources.push({ key: "alerts", name: "Alert e-mails", state: "waiting" });
    await save();

    for (const s of direct) {
      const connector = connectorFor(s.kind)!;
      await mark(s.key, { state: "checking" });
      const res = await connector({ key: s.key, name: s.name, kind: s.kind, url: s.url, buyers: parseJson(StringList, s.buyers, []) }, now);
      await prisma.source.update({ where: { key: s.key }, data: { lastRunAt: now, lastStatus: res.status, lastMessage: res.message, lastFound: res.items.length, failingSince: failingSince(s, res.status, now) } });
      log.push(`${s.name}: ${res.status} — ${res.message}`);
      if (res.status === "error" || res.status === "blocked") failures++;
      batches.push({ sourceKey: s.key, items: res.items });
      await mark(s.key, { state: "done", status: res.status, message: res.message, found: res.items.length });
    }

    const alertSources = sources.filter((s) => s.kind === "alerts");
    let mailboxPosition: MailboxPosition | null = null;
    const addenda: { sourceKey: string; item: AlertItem }[] = [];
    if (alertSources.length) {
      progress.stage = "alerts";
      await mark("alerts", { state: "checking" });
      const saved = await prisma.appState.findUnique({ where: { key: MAILBOX_POSITION } });
      const inbox = await collectAlerts({ position: saved ? (JSON.parse(saved.value) as MailboxPosition) : null, now });
      mailboxPosition = inbox.position;
      if (inbox.errors.length) failures++;
      const counts = new Map<string, number>();
      // Buyer-specific sources (SD61, UVic...) claim their notices first; the rest go to their portal's source.
      const specific = alertSources.filter((s) => parseJson(StringList, s.buyers, []).length > 0);
      const portals = alertSources.filter((s) => parseJson(StringList, s.buyers, []).length === 0);
      for (const item of inbox.items) {
        const owner = specific.find((s) => matchesBuyer(item, parseJson(StringList, s.buyers, []))) ?? portals.find((s) => s.url === item.portal) ?? portals[0];
        if (!owner) continue;
        counts.set(owner.key, (counts.get(owner.key) ?? 0) + 1);
        // Addenda are matched to their bid after this run's new notices are stored.
        if (item.addendum) {
          addenda.push({ sourceKey: owner.key, item });
          continue;
        }
        const batch = batches.find((b) => b.sourceKey === owner.key) ?? batches[batches.push({ sourceKey: owner.key, items: [] }) - 1];
        batch.items.push(item);
      }
      const problems = inbox.errors.length ? ` Problems: ${inbox.errors.join("; ")}` : "";
      for (const s of alertSources) {
        const n = counts.get(s.key) ?? 0;
        const message = inbox.emails === 0 ? `${inbox.summary}${problems}` : `${n} notice(s) for this source. ${inbox.summary}${problems}`;
        const status = n > 0 ? "ok" : inbox.errors.length && inbox.emails === 0 ? "error" : "empty";
        await prisma.source.update({ where: { key: s.key }, data: { lastRunAt: now, lastStatus: status, lastMessage: message, lastFound: n, failingSince: failingSince(s, status, now) } });
      }
      log.push(`Alert e-mails: ${inbox.items.length} notices. ${inbox.summary}${problems}`);
      const mailStatus = inbox.items.length ? "ok" : inbox.errors.length ? "error" : "empty";
      await mark("alerts", { state: "done", status: mailStatus, message: `${inbox.summary}${problems}`, found: inbox.items.length });
    }

    progress.stage = "processing";
    progress.total = batches.reduce((n, b) => n + b.items.length, 0) + addenda.length;
    await save();

    for (const batch of batches) {
      for (const item of batch.items) {
        found++;
        try {
          const r = await ingestItem(batch.sourceKey, item, profile);
          if (r.added) added++;
          if (r.drafted) drafted++;
        } catch (error) {
          failures++;
          log.push(`Could not process "${item.title}": ${error instanceof Error ? error.message : String(error)}`);
        }
        progress.processed++;
        await save();
      }
    }

    for (const { sourceKey, item } of addenda) {
      progress.processed++;
      await save();
      try {
        const r = await applyAddendumAlert(item, profile, (id, p) => analyseTender(id, p));
        if (r.matched && r.duplicate) continue;
        if (r.matched) {
          log.push(`Addendum ${item.addendum?.number ?? ""} attached to "${item.addendum?.baseTitle ?? item.title}"${r.reopened ? "; the approved package was re-opened for a fresh approval" : r.afterSubmission ? "; issued after the bid went out" : ""}.`);
          continue;
        }
        // An addendum for a bid we have not seen: keep it as a notice of its own.
        found++;
        const res = await ingestItem(sourceKey, item, profile);
        if (res.added) added++;
        if (res.drafted) drafted++;
      } catch (error) {
        failures++;
        log.push(`Could not process addendum "${item.title}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // Saved only after the notices are stored, so a crash mid-run reads them again next time.
    if (mailboxPosition) {
      const value = JSON.stringify(mailboxPosition);
      await prisma.appState.upsert({ where: { key: MAILBOX_POSITION }, create: { key: MAILBOX_POSITION, value }, update: { value } });
    }

    const expired = await prisma.tender.updateMany({ where: { closingAt: { lt: now }, status: { in: ["new", "ranked", "drafted"] } }, data: { status: "expired" } });
    if (expired.count) log.push(`${expired.count} tender(s) passed their closing date and left the queue.`);
    progress.stage = "notices";
    await save();
    log.push(await sendDigest());

    progress.stage = "done";
    await prisma.ingestRun.update({ where: { id: runId }, data: { finishedAt: new Date(), status: failures ? "partial" : "ok", found, added, drafted, log: log.join("\n"), progress: JSON.stringify(progress) } });
    return { skipped: false as const, found, added, drafted };
  } catch (error) {
    log.push(`Run failed: ${error instanceof Error ? error.message : String(error)}`);
    progress.stage = "done";
    await prisma.ingestRun.update({ where: { id: runId }, data: { finishedAt: new Date(), status: "failed", found, added, drafted, log: log.join("\n"), progress: JSON.stringify(progress) } });
    throw error;
  }
}

/** After the profile or rules change: rescore everything open and refresh untouched drafts. */
export async function rescoreOpen() {
  const profile = await getProfile();
  const open = await prisma.tender.findMany({ where: { status: { in: ["new", "ranked", "drafted"] } }, select: { id: true } });
  for (const t of open) await analyseTender(t.id, profile, { reextract: false });
}
