"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Building2, Inbox, Loader2, LogOut, PlugZap, Radar, Sprout } from "lucide-react";
import { logoutAction } from "@/app/login/actions";
import { useLive } from "@/components/live";
import { cn } from "@/lib/utils";

const LINKS = [
  { key: "queue", href: "/", label: "Queue", long: "Approval Queue", icon: Inbox, tone: "tone-emerald" },
  { key: "profile", href: "/profile", label: "Profile", long: "Company Profile & Rules", icon: Building2, tone: "tone-violet" },
  { key: "connections", href: "/profile?tab=connections", label: "Connections", long: "Connections", icon: PlugZap, tone: "tone-sky" },
  { key: "sources", href: "/profile?tab=sources", label: "Sources", long: "Sources & checks", icon: Radar, tone: "tone-orange" },
] as const;

function activeKey(path: string, tab: string | null): string | null {
  if (path === "/" || path.startsWith("/bids")) return "queue";
  if (path.startsWith("/profile")) return tab === "connections" ? "connections" : tab === "sources" ? "sources" : "profile";
  return null;
}

function ago(iso: string, now: number): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/**
 * The floating menu bar: brand, the four places in the app (with a pill that
 * slides to the current one), and a live chip showing whether a check is
 * running, when the last one was and whether any source is failing.
 */
export function TopBar({ signOut = false }: { signOut?: boolean }) {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  const live = useLive();
  const status = live?.status ?? null;
  const active = activeKey(path, tab);
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
      setPill(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [active, status?.ready, status?.failing]);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  if (path === "/login") {
    return (
      <header className="px-3 pt-3 sm:px-6">
        <div className="glass-strong mx-auto flex h-14 w-fit items-center rounded-full px-4"><Brand /></div>
      </header>
    );
  }

  const running = status?.run?.status === "running";
  const failing = status?.failing ?? 0;

  return (
    <header className="sticky top-0 z-40 px-2 pt-2 sm:px-6 sm:pt-3">
      <div className="glass-strong mx-auto flex h-14 max-w-7xl items-center gap-1 rounded-full pl-2 pr-2 sm:gap-3 sm:pl-3">
        <Link href="/" className="group flex shrink-0 items-center gap-2 rounded-full pr-1 font-semibold tracking-tight" aria-label="VictoriaBid Auto, home">
          <Brand />
        </Link>
        <nav ref={nav} aria-label="Main" className="relative flex min-w-0 flex-1 items-center justify-center gap-0.5 text-sm sm:justify-start lg:justify-center">
          {pill && (
            <span
              aria-hidden
              className="absolute top-0 h-full rounded-full bg-linear-to-r from-primary/15 to-primary-2/15 shadow-[inset_0_1px_0_oklch(1_0_0/0.6),inset_0_0_0_1px_color-mix(in_oklch,var(--primary)_25%,transparent)] transition-[left,width] duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)]"
              style={{ left: pill.left, width: pill.width }}
            />
          )}
          {LINKS.map((l) => {
            const isActive = active === l.key;
            const count = l.key === "queue" ? (status?.ready ?? 0) : l.key === "sources" ? failing : 0;
            return (
              <Link
                key={l.key}
                href={l.href}
                aria-current={isActive ? "page" : undefined}
                title={l.long}
                className={cn(
                  "group relative inline-flex h-10 items-center gap-2 rounded-full px-3 font-medium transition-colors duration-200 sm:px-3.5",
                  l.tone,
                  isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <l.icon className={cn("size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-110", isActive && "tone-text")} aria-hidden />
                <span className="hidden lg:inline">{l.label}</span>
                <span className="sr-only lg:hidden">{l.long}</span>
                {count > 0 && (
                  <span key={count} className={cn("animate-pop shrink-0 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[0.6875rem] font-semibold tabular-nums", l.key === "sources" ? "bg-destructive text-white" : "tone-icon")}>
                    {count}
                    <span className="sr-only">{l.key === "sources" ? " sources failing" : " ready for approval"}</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        {status && (
          <Link
            href="/profile?tab=sources"
            title={running ? "A check is running" : failing ? `${failing} source${failing === 1 ? "" : "s"} failed on the last check` : "Checks run on schedule; this page updates on its own"}
            className={cn("glass group hidden h-10 shrink-0 items-center gap-2 rounded-full px-3 text-xs font-medium transition-transform duration-200 hover:scale-[1.03] sm:inline-flex", failing && !running ? "tone-amber" : "tone-emerald")}
          >
            {running ? <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden /> : <span className="live-dot" aria-hidden />}
            <span className="tone-text hidden lg:inline">{running ? "Checking…" : failing ? `${failing} source${failing === 1 ? "" : "s"} failing` : "Live"}</span>
            {!running && status.run && now !== null && <span className="hidden text-muted-foreground xl:inline">· checked {ago(status.run.startedAt, now)}</span>}
          </Link>
        )}
        {signOut && (
          <form action={logoutAction}>
            <button type="submit" title="Sign out" className="grid size-10 place-items-center rounded-full text-muted-foreground transition-all duration-200 hover:bg-foreground/[0.07] hover:text-foreground active:scale-95">
              <LogOut className="size-4" aria-hidden /> <span className="sr-only">Sign out</span>
            </button>
          </form>
        )}
      </div>
    </header>
  );
}

function Brand() {
  return (
    <>
      <span className="tone-emerald tone-icon grid size-9 place-items-center rounded-full">
        <Sprout className="size-4.5" aria-hidden />
      </span>
      <span className="hidden whitespace-nowrap sm:inline">VictoriaBid <span className="text-gradient">Auto</span></span>
    </>
  );
}
