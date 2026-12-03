"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_DAYS, authEnabled, passwordMatches, safeNext, sessionToken } from "@/lib/auth";

export async function loginAction(_: string | null, form: FormData): Promise<string | null> {
  const next = safeNext(form.get("next"));
  if (!authEnabled()) redirect(next);
  if (!passwordMatches(String(form.get("password") ?? ""))) {
    // Slow down password guessing.
    await new Promise((r) => setTimeout(r, 1000));
    return "That password is not right.";
  }
  const secure = (await headers()).get("x-forwarded-proto") === "https" || process.env.COOKIE_SECURE === "1";
  (await cookies()).set(SESSION_COOKIE, sessionToken(), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_DAYS * 86_400 });
  redirect(next);
}

export async function logoutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
