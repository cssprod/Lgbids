import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Optional single-password lock. Set APP_PASSWORD to require it; with no
 * password the app is open, which is only safe on your own computer.
 * The cookie holds an HMAC of the password, so changing the password signs
 * everyone out.
 */

export const SESSION_COOKIE = "vba_session";
export const SESSION_DAYS = 30;

export const authEnabled = () => Boolean(process.env.APP_PASSWORD);

export function sessionToken(password = process.env.APP_PASSWORD ?? ""): string {
  return createHmac("sha256", password).update("victoriabid-auto-session-v1").digest("hex");
}

const digest = (s: string) => createHash("sha256").update(s).digest();

export function passwordMatches(input: string, password = process.env.APP_PASSWORD ?? ""): boolean {
  return password.length > 0 && timingSafeEqual(digest(input), digest(password));
}

export function validSession(cookie: string | undefined, password = process.env.APP_PASSWORD ?? ""): boolean {
  if (!cookie || !password) return false;
  return timingSafeEqual(digest(cookie), digest(sessionToken(password)));
}

/** Only same-site paths, so the login form cannot be used to send people elsewhere. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}
