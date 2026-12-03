import path from "node:path";

/** Absolute path of the SQLite file named by DATABASE_URL. */
export function databasePath(url = process.env.DATABASE_URL ?? "file:./prisma/dev.db"): string {
  const file = url.replace(/^file:/, "").split("?")[0];
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), file);
}
