import cron from "node-cron";
import { backupDatabase, backupIfStale } from "./backup";
import { runIngest } from "./pipeline";

const g = globalThis as unknown as { vbaScheduler?: boolean };

/**
 * Background worker inside the web process: one run shortly after start-up,
 * then on INGEST_CRON (default: every two hours from 6 am to 8 pm, Pacific).
 * Set DISABLE_IN_APP_SCHEDULER=1 to run `npm run worker` as a separate process instead.
 */
export function startScheduler() {
  if (g.vbaScheduler || process.env.DISABLE_IN_APP_SCHEDULER === "1") return;
  g.vbaScheduler = true;
  const expr = process.env.INGEST_CRON ?? "0 6-20/2 * * *";
  const run = (trigger: "schedule" | "startup") =>
    runIngest(trigger).catch((error) => console.error("[VictoriaBid Auto] ingest run failed:", error));
  cron.schedule(expr, () => void run("schedule"), { timezone: "America/Vancouver" });
  setTimeout(() => void run("startup").then(() => backupIfStale()), 1500);
  // Nightly database copy, between checks (BACKUP_CRON to change, "off" to stop).
  const backupCron = process.env.BACKUP_CRON ?? "17 2 * * *";
  if (backupCron !== "off") {
    cron.schedule(backupCron, () => void backupDatabase().then((r) => !r.ok && console.error(`[VictoriaBid Auto] ${r.message}`)), { timezone: "America/Vancouver" });
  }
  console.log(`[VictoriaBid Auto] scheduler on (${expr}, America/Vancouver).`);
}

export function scheduleDescription(): string {
  return process.env.INGEST_CRON ? `Custom schedule: ${process.env.INGEST_CRON}` : "Every 2 hours, 6 am to 8 pm (Pacific), plus at start-up";
}
