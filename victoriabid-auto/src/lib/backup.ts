import Database from "better-sqlite3";
import { DateTime } from "luxon";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { ZONE } from "./constants";
import { prisma } from "./db";

/**
 * Nightly copy of the SQLite database (bids, packages, profile, compliance
 * documents) using SQLite's online backup, which is safe while the app runs.
 * Copies go to BACKUP_DIR (default: a "backups" folder next to the database)
 * and the newest BACKUP_KEEP (default 14) are kept. Copy that folder off the
 * machine too; a backup on the same disk does not survive a disk failure.
 */

const LAST_BACKUP = "last-backup";

export function databasePath(url = process.env.DATABASE_URL ?? "file:./prisma/dev.db"): string {
  const file = url.replace(/^file:/, "").split("?")[0];
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), file);
}

export function backupDir(): string {
  return process.env.BACKUP_DIR ? path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.BACKUP_DIR) : path.join(/*turbopackIgnore: true*/ path.dirname(databasePath()), "backups");
}

const keep = () => Math.max(1, Number(process.env.BACKUP_KEEP) || 14);

export interface BackupStatus {
  at: string;
  ok: boolean;
  file: string | null;
  message: string;
}

/** Pure: which backup files to delete so only the newest `count` remain. */
export function backupsToPrune(files: string[], count: number): string[] {
  return files.filter((f) => /^victoriabid-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(count);
}

export async function backupDatabase(now = new Date()): Promise<BackupStatus> {
  let status: BackupStatus;
  try {
    const dir = backupDir();
    await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
    const day = DateTime.fromJSDate(now).setZone(ZONE).toISODate();
    const file = path.join(/*turbopackIgnore: true*/ dir, `victoriabid-${day}.db`);
    const db = new Database(databasePath(), { readonly: true, fileMustExist: true });
    try {
      await db.backup(file);
    } finally {
      db.close();
    }
    const pruned = backupsToPrune(await readdir(/*turbopackIgnore: true*/ dir), keep());
    for (const f of pruned) await rm(path.join(/*turbopackIgnore: true*/ dir, f));
    const size = (await stat(/*turbopackIgnore: true*/ file)).size;
    status = { at: now.toISOString(), ok: true, file, message: `Saved ${(size / 1_048_576).toFixed(1)} MB to ${file}; keeping the newest ${keep()}.` };
  } catch (error) {
    status = { at: now.toISOString(), ok: false, file: null, message: `Backup failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  const value = JSON.stringify(status);
  await prisma.appState.upsert({ where: { key: LAST_BACKUP }, create: { key: LAST_BACKUP, value }, update: { value } }).catch(() => undefined);
  return status;
}

export async function lastBackup(): Promise<BackupStatus | null> {
  const row = await prisma.appState.findUnique({ where: { key: LAST_BACKUP } });
  return row ? (JSON.parse(row.value) as BackupStatus) : null;
}

/** At start-up: back up if the last good copy is older than a day (or there is none). */
export async function backupIfStale(now = new Date()) {
  const last = await lastBackup();
  if (last?.ok && now.getTime() - new Date(last.at).getTime() < 20 * 3_600_000) return null;
  return backupDatabase(now);
}
