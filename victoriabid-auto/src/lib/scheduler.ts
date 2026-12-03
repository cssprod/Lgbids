import cron from "node-cron";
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
  setTimeout(() => void run("startup"), 1500);
  console.log(`[VictoriaBid Auto] scheduler on (${expr}, America/Vancouver).`);
}

export function scheduleDescription(): string {
  return process.env.INGEST_CRON ? `Custom schedule: ${process.env.INGEST_CRON}` : "Every 2 hours, 6 am to 8 pm (Pacific), plus at start-up";
}
