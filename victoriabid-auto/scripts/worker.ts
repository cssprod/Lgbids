/**
 * Standalone ingestion worker, for running the schedule outside the web
 * server (set DISABLE_IN_APP_SCHEDULER=1 for `npm start` when you use this).
 */
process.env.DISABLE_IN_APP_SCHEDULER = "0";
const { startScheduler } = await import("../src/lib/scheduler");
startScheduler();

export {};
