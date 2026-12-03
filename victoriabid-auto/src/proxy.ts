import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, validSession } from "@/lib/auth";

/** Keeps every page, action and download behind APP_PASSWORD when it is set. */
export function proxy(request: NextRequest) {
  if (!authEnabled() || validSession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|icon.svg|manifest.webmanifest|favicon.ico).*)"],
};
