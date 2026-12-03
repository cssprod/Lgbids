import { defineConfig } from "prisma/config";

// SQLite file by default so `npx prisma db push` works with no setup.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { seed: "tsx prisma/seed.ts" },
  datasource: { url: process.env.DATABASE_URL ?? "file:./prisma/dev.db" },
});
