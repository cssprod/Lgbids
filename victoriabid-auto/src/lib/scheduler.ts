import cron, { type ScheduledTask } from "node-cron";
import { backupDatabase, backupIfStale } from "./backup";
import { prisma } from "./db";
import { runIngest } from "./pipeline";
import { config, DEFAULT_BACKUP_CRON, DEFAULT_INGEST_CRON } from "./settings";

const ZONE = "America/Vancouver";
const g = globalThis as unknown as { vbaScheduler?: boolean; vbaTasks?: ScheduledTask[] };

/**
 * Background worker inside the web process: one run shortly after start-up,
 * then on the check schedule from Connections (or INGEST_CRON). Saving new
 * times takes effect at once, without a restart. Set DISABLE_IN_APP_SCHEDULER=1
 * to run `npm run worker` as a separate process instead.
 */
export function startScheduler() {
  if (g.vbaScheduler || process.env.DISABLE_IN_APP_SCHEDULER === "1") return;
  g.vbaScheduler = true;
  void (async () => {
    // A run still marked "running" was cut short by a restart.
    await prisma.ingestRun.updateMany({ where: { status: "running" }, data: { status: "failed", finishedAt: new Date(), log: "Interrupted: the server stopped during this check." } }).catch(() => undefined);
    await applySchedule();
    setTimeout(() => void run("startup").then(() => backupIfStale()), 1500);
  })();
}

const run = (trigger: "schedule" | "startup") => runIngest(trigger).catch((error) => console.error("[VictoriaBid Auto] ingest run failed:", error));

/** (Re)creates the cron jobs from the current settings. Called at start-up and after the schedule is saved. */
export async function applySchedule(): Promise<void> {
  if (!g.vbaScheduler) return;
  for (const t of g.vbaTasks ?? []) t.stop();
  g.vbaTasks = [];
  const cfg = await config();
  const expr = validCron(cfg.INGEST_CRON) ?? DEFAULT_INGEST_CRON;
  g.vbaTasks.push(cron.schedule(expr, () => void run("schedule"), { timezone: ZONE }));
  // Nightly database copy, between checks.
  const backupCron = cfg.BACKUP_CRON === "off" ? null : (validCron(cfg.BACKUP_CRON) ?? DEFAULT_BACKUP_CRON);
  if (backupCron) {
    g.vbaTasks.push(cron.schedule(backupCron, () => void backupDatabase().then((r) => !r.ok && console.error(`[VictoriaBid Auto] ${r.message}`)), { timezone: ZONE }));
  }
  console.log(`[VictoriaBid Auto] scheduler on (checks ${expr}, backup ${backupCron ?? "off"}, ${ZONE}).`);
}

export function validCron(expr: string | undefined): string | null {
  return expr && cron.validate(expr) ? expr : null;
}

/** Ready-made check schedules offered in Connections. */
export const CHECK_PRESETS = [
  { cron: "0 6-20/2 * * *", label: "Every 2 hours, 6 am to 8 pm" },
  { cron: "0 6-20 * * *", label: "Every hour, 6 am to 8 pm" },
  { cron: "0 7,12,17 * * *", label: "Three times a day (7 am, noon, 5 pm)" },
  { cron: "0 7 * * *", label: "Once a day at 7 am" },
] as const;

export function describeCheckCron(expr: string): string {
  const preset = CHECK_PRESETS.find((p) => p.cron === expr);
  return preset ? `${preset.label} (Pacific), plus at start-up` : `Custom schedule: ${expr}`;
}

export async function scheduleDescription(): Promise<string> {
  const cfg = await config();
  return describeCheckCron(validCron(cfg.INGEST_CRON) ?? DEFAULT_INGEST_CRON);
}
