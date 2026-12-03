import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The app lives inside a larger repository; keep Turbopack scoped to this folder.
  turbopack: { root: import.meta.dirname },
  // Native / file-reading packages stay on the server, unbundled.
  serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3", "unpdf", "node-cron", "nodemailer", "imapflow"],
};

export default nextConfig;
