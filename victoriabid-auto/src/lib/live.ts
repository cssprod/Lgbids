import { createHash } from "node:crypto";
import { prisma } from "./db";
import type { RunProgress } from "./pipeline";

/**
 * A small snapshot the pages poll to stay current without reloading: a
 * version that changes whenever anything shown in the queue changes, the
 * current (or last) check with its per-source progress, and, for the bid
 * inspector, a version of that one bid.
 */

export interface RunSnapshot {
  id: string;
  status: string; // running | ok | partial | failed
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  found: number;
  added: number;
  drafted: number;
  progress: RunProgress | null;
}

export interface LiveStatus {
  version: string;
  ready: number;
  /** Sources that are turned on and failed (or were blocked) on their last check. */
  failing: number;
  run: RunSnapshot | null;
  tender?: { version: string | null };
}

const hash = (parts: unknown[]) => createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 16);

export async function queueVersion(): Promise<{ version: string; ready: number; failing: number }> {
  const [t, p, s, ready, settings] = await Promise.all([
    prisma.tender.aggregate({ _max: { updatedAt: true }, _count: true }),
    prisma.bidPackage.aggregate({ _max: { updatedAt: true }, _count: true }),
    prisma.source.findMany({ select: { key: true, enabled: true, lastRunAt: true, lastStatus: true }, orderBy: { key: "asc" } }),
    prisma.tender.count({ where: { status: "drafted", bidPackage: { status: "draft" } } }),
    prisma.appState.findUnique({ where: { key: "settings" }, select: { updatedAt: true } }),
  ]);
  const failing = s.filter((x) => x.enabled && (x.lastStatus === "error" || x.lastStatus === "blocked")).length;
  return { version: hash([t._max.updatedAt, t._count, p._max.updatedAt, p._count, s, ready, settings?.updatedAt]), ready, failing };
}

export async function tenderVersion(id: string): Promise<string | null> {
  const t = await prisma.tender.findUnique({
    where: { id },
    select: { updatedAt: true, status: true, bidPackage: { select: { updatedAt: true, status: true } }, _count: { select: { documents: true } } },
  });
  return t ? hash([t.updatedAt, t.status, t.bidPackage?.updatedAt, t.bidPackage?.status, t._count.documents]) : null;
}

export function runSnapshot(r: { id: string; status: string; trigger: string; startedAt: Date; finishedAt: Date | null; found: number; added: number; drafted: number; progress: string }): RunSnapshot {
  let progress: RunProgress | null = null;
  try {
    progress = r.progress ? (JSON.parse(r.progress) as RunProgress) : null;
  } catch {
    progress = null;
  }
  return { id: r.id, status: r.status, trigger: r.trigger, startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null, found: r.found, added: r.added, drafted: r.drafted, progress };
}

export async function liveStatus(tenderId?: string | null): Promise<LiveStatus> {
  const [q, run, tv] = await Promise.all([
    queueVersion(),
    prisma.ingestRun.findFirst({ orderBy: { startedAt: "desc" } }),
    tenderId ? tenderVersion(tenderId) : Promise.resolve(undefined),
  ]);
  return { ...q, run: run ? runSnapshot(run) : null, ...(tenderId ? { tender: { version: tv ?? null } } : {}) };
}
