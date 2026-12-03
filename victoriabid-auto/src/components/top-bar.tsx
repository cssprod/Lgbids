"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Archive, Bell, Bot, Building2, CalendarClock, CheckCircle2, ChevronDown, FileCheck2, History, Inbox, Loader2, LogOut, Mail, Menu, PlugZap, Radar, RefreshCw, Rocket, Send,
  Sprout, X, type LucideIcon,
} from "lucide-react";
import { startCheckAction } from "@/app/actions";
import { logoutAction } from "@/app/login/actions";
import { useLive } from "@/components/live";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Count = "ready" | "failing";
interface Item { href: string; label: string; text: string; icon: LucideIcon; tone: string; count?: Count; match?: string }
interface Group { key: string; label: string; icon: LucideIcon; tone: string; count?: Count; items: Item[] }

const GROUPS: Group[] = [
  {
    key: "bids", label: "Bids", icon: Inbox, tone: "tone-emerald", count: "ready",
    items: [
      { href: "/", label: "Approval queue", text: "Priced and written, waiting for you.", icon: Inbox, tone: "tone-emerald", count: "ready", match: "queue" },
      { href: "/#approved-h", label: "Approved bids", text: "To upload or send, and already handed in.", icon: FileCheck2, tone: "tone-teal" },
      { href: "/#others-h", label: "Below your threshold", text: "Scored too low to draft, and passed bids.", icon: Archive, tone: "tone-slate" },
    ],
  },
  {
    key: "company", label: "Company", icon: Building2, tone: "tone-violet",
    items: [
      { href: "/profile", label: "Company profile & rules", text: "Details, rates, service area and what you bid on.", icon: Building2, tone: "tone-violet", match: "company" },
      { href: "/profile?tab=documents", label: "Documents", text: "Insurance, WorkSafeBC and other papers for every package.", icon: FileCheck2, tone: "tone-indigo", match: "documents" },
      { href: "/setup", label: "Setup guide", text: "Walk through everything step by step.", icon: Rocket, tone: "tone-pink", match: "setup" },
    ],
  },
  {
    key: "connections", label: "Connections", icon: PlugZap, tone: "tone-sky",
    items: [
      { href: "/profile?tab=connections#mailbox", label: "Alert mailbox", text: "Where BC Bid, Bonfire and other alerts are read.", icon: Mail, tone: "tone-sky" },
      { href: "/profile?tab=connections#sending", label: "Sending e-mail", text: "Send e-mail bids after you approve them.", icon: Send, tone: "tone-emerald" },
      { href: "/profile?tab=connections#notices", label: "Notices to you", text: "Be told when a bid needs you.", icon: Bell, tone: "tone-amber" },
      { href: "/profile?tab=connections#schedule", label: "Checks & backups", text: "How often to look for bids, and nightly copies.", icon: CalendarClock, tone: "tone-violet" },
      { href: "/profile?tab=connections#ai", label: "AI document reader", text: "Optional help reading bid documents.", icon: Bot, tone: "tone-pink" },
    ],
  },
  {
    key: "sources", label: "Sources", icon: Radar, tone: "tone-orange", count: "failing",
    items: [
      { href: "/profile?tab=sources", label: "Sources & health", text: "Every place tenders come from, with a test button.", icon: Radar, tone: "tone-orange", count: "failing", match: "sources" },
      { href: "/profile?tab=sources#recent-checks", label: "Recent checks", text: "What each check found.", icon: History, tone: "tone-slate" },
    ],
  },
];

function place(path: string, tab: string | null): { group: string | null; item: string | null } {
  if (path === "/" || path.startsWith("/bids")) return { group: "bids", item: "queue" };
  if (path.startsWith("/setup")) return { group: "company", item: "setup" };
  if (path.startsWith("/profile")) {
    if (tab === "connections") return { group: "connections", item: null };
    if (tab === "sources") return { group: "sources", item: "sources" };
    return { group: "company", item: tab === "documents" ? "documents" : "company" };
  }
  return { group: null, item: null };
}

function ago(iso: string, now: number): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function CountBadge({ kind, value }: { kind: Count; value: number }) {
  if (value <= 0) return null;
  return (
    <span key={value} className={cn("animate-pop grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[0.6875rem] font-semibold tabular-nums", kind === "failing" ? "bg-destructive text-white" : "tone-emerald tone-icon")}>
      {value}
      <span className="sr-only">{kind === "failing" ? " sources failing" : " ready for approval"}</span>
    </span>
  );
}

function MenuItem({ item, active, value, onPick, index }: { item: Item; active: boolean; value: number; onPick: () => void; index: number }) {
  return (
    <li className="animate-rise" style={{ "--i": index } as React.CSSProperties}>
      <Link
        href={item.href}
        onClick={onPick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex items-center gap-3 rounded-2xl p-2.5 outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50",
          item.tone,
          active && "bg-foreground/[0.05]",
        )}
      >
        <span className="tone-icon grid size-9 shrink-0 place-items-center rounded-xl"><item.icon className="size-4" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-medium">{item.label}{item.count && <CountBadge kind={item.count} value={value} />}</span>
          <span className="block text-xs leading-snug text-muted-foreground">{item.text}</span>
        </span>
        {active && <CheckCircle2 className="tone-text size-4 shrink-0" aria-label="You are here" />}
      </Link>
    </li>
  );
}

/**
 * The menu bar: brand, four drop-down menus (a pill slides to the one you are
 * in), a status menu with "Check for new bids", and sign-out. Below `lg`
 * everything folds into one Menu button. Panels sit beside the glass capsule,
 * not inside it, because a blurred panel inside a blurred bar cannot blur the
 * page behind it.
 */
export function TopBar({ signOut = false }: { signOut?: boolean }) {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  const live = useLive();
  const status = live?.status ?? null;
  const here = place(path, tab);
  const shell = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOpened = useRef(0);
  const [open, setOpen] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [checking, startCheck] = useTransition();
  const [checkError, setCheckError] = useState<string | null>(null);

  const counts: Record<Count, number> = { ready: status?.ready ?? 0, failing: status?.failing ?? 0 };
  const running = status?.run?.status === "running";

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const close = useCallback((refocus = false) => {
    setOpen((key) => {
      if (refocus && key) shell.current?.querySelector<HTMLElement>(`[data-trigger="${key}"]`)?.focus();
      return null;
    });
  }, []);
  /** Opens a menu, centred under its button and kept inside the bar. */
  const show = (key: string) => {
    cancelClose();
    const box = shell.current;
    const trigger = box?.querySelector<HTMLElement>(`[data-trigger="${key}"]`);
    if (box && trigger) {
      const b = box.getBoundingClientRect();
      const t = trigger.getBoundingClientRect();
      const width = Math.min(key === "status" ? 320 : 352, b.width);
      const centre = t.left - b.left + t.width / 2;
      setLeft(Math.round(Math.max(0, Math.min(b.width - width, key === "status" ? t.right - b.left - width : centre - width / 2))));
    }
    setOpen(key);
  };
  // A click right after the pointer opened the menu by hovering keeps it open.
  const toggle = (key: string) => (open === key && Date.now() - hoverOpened.current > 600 ? close() : show(key));
  const hover = (key: string) => (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    if (open !== key) hoverOpened.current = Date.now();
    show(key);
  };
  const leave = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(null), 220);
  };

  useLayoutEffect(() => {
    const measure = () => {
      const el = nav.current?.querySelector<HTMLElement>("[data-active=true]");
      setPill(el && el.offsetWidth ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [here.group, counts.ready, counts.failing]);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Going somewhere closes the menu.
  useEffect(() => setOpen(null), [path, tab]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !shell.current?.contains(e.target as Node) && setOpen(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close(true);
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(shell.current?.querySelectorAll<HTMLElement>("[data-panel] a, [data-panel] button") ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  if (path === "/login") {
    return (
      <header className="px-3 pt-3 sm:px-6">
        <div className="glass-strong mx-auto flex h-14 w-fit items-center gap-2 rounded-full px-4 font-semibold tracking-tight"><Brand always /></div>
      </header>
    );
  }

  const check = () =>
    startCheck(async () => {
      setCheckError(null);
      const r = await startCheckAction();
      if (!r.ok) setCheckError(r.error);
      await live?.poll();
    });

  const statusWord = running ? "Checking…" : counts.failing ? `${counts.failing} failing` : "Live";
  const statusTone = running ? "tone-sky" : counts.failing ? "tone-amber" : "tone-emerald";
  const group = GROUPS.find((g) => g.key === open);
  const itemValue = (i: Item) => (i.count ? counts[i.count] : 0);
  const itemActive = (i: Item) => !!i.match && i.match === here.item;

  const statusBody = (
    <div className="space-y-3 p-2">
      <div className={cn("flex items-start gap-3", statusTone)}>
        <span className="tone-icon grid size-9 shrink-0 place-items-center rounded-xl">{running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Radar className="size-4" aria-hidden />}</span>
        <div className="min-w-0 text-sm">
          <p className="font-medium">{running ? "Checking every source now" : counts.failing ? `${counts.failing} source${counts.failing === 1 ? "" : "s"} failed on the last check` : "Everything is working"}</p>
          <p className="text-xs leading-snug text-muted-foreground">
            {status?.run && now !== null ? <>Last check {ago(status.run.startedAt, now)}{!running && ` · ${status.run.found} notices, ${status.run.added} new`}. </> : "No check has run yet. "}
            Pages update on their own.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={check} disabled={checking || running} className="flex-1">
          {checking || running ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw className="hover-spin" aria-hidden />} {running ? "Checking…" : "Check for new bids"}
        </Button>
        {counts.failing > 0 && (
          <Link href="/profile?tab=sources" onClick={() => close()} className="inline-flex h-9 items-center rounded-full px-3 text-sm font-medium text-primary underline underline-offset-4 hover:bg-foreground/[0.06]">See sources</Link>
        )}
      </div>
      {checkError && <p role="alert" className="text-xs text-destructive">{checkError}</p>}
    </div>
  );

  return (
    <header className="sticky top-0 z-40 px-2 pt-2 sm:px-6 sm:pt-3">
      <div ref={shell} className="relative mx-auto max-w-7xl" onPointerEnter={(e) => e.pointerType === "mouse" && cancelClose()} onPointerLeave={leave}>
        <div className={cn("glass-strong flex h-14 items-center gap-1 rounded-full px-2 transition-shadow duration-300 sm:gap-2", scrolled && "shadow-[var(--glass-shadow-hover)]")}>
          <Link href="/" className="group flex shrink-0 items-center gap-2 rounded-full pr-2 font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring/50" aria-label="VictoriaBid Auto, home">
            <Brand />
          </Link>

          <nav ref={nav} aria-label="Main" className="relative hidden flex-1 items-center justify-center gap-1 text-sm lg:flex">
            {pill && (
              <span
                aria-hidden
                className="absolute top-0 h-full rounded-full bg-linear-to-r from-primary/15 to-primary-2/15 shadow-[inset_0_1px_0_oklch(1_0_0/0.6),inset_0_0_0_1px_color-mix(in_oklch,var(--primary)_25%,transparent)] transition-[left,width] duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)]"
                style={{ left: pill.left, width: pill.width }}
              />
            )}
            {GROUPS.map((g) => {
              const isActive = here.group === g.key;
              const isOpen = open === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  data-trigger={g.key}
                  data-active={isActive}
                  aria-expanded={isOpen}
                  aria-controls="menu-panel"
                  onClick={() => toggle(g.key)}
                  onPointerEnter={hover(g.key)}
                  className={cn(
                    "group relative inline-flex h-10 items-center gap-2 rounded-full pl-3.5 pr-2.5 font-medium outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/50",
                    g.tone,
                    isActive || isOpen ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    isOpen && !isActive && "bg-foreground/[0.06]",
                  )}
                >
                  <g.icon className={cn("size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-110", (isActive || isOpen) && "tone-text")} aria-hidden />
                  {g.label}
                  {g.count && <CountBadge kind={g.count} value={counts[g.count]} />}
                  <ChevronDown className={cn("size-3.5 opacity-60 transition-transform duration-300", isOpen && "rotate-180")} aria-hidden />
                </button>
              );
            })}
          </nav>

          <span className="flex-1 lg:hidden" />

          {/* Phone and tablet: the one number that matters, always in reach. */}
          {counts.ready > 0 && (
            <Link href="/" title={`${counts.ready} ready for approval`} className="tone-emerald inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50 lg:hidden">
              <Inbox className="tone-text size-4" aria-hidden /> <CountBadge kind="ready" value={counts.ready} />
            </Link>
          )}

          {status && (
            <button
              type="button"
              data-trigger="status"
              aria-expanded={open === "status"}
              aria-controls="menu-panel"
              onClick={() => toggle("status")}
              onPointerEnter={hover("status")}
              className={cn("glass group hidden h-10 shrink-0 items-center gap-2 rounded-full pl-3 pr-2.5 text-xs font-medium outline-none transition-transform duration-200 hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring/50 lg:inline-flex", statusTone)}
            >
              {running ? <Loader2 className="tone-text size-3.5 animate-spin" aria-hidden /> : <span className="live-dot" aria-hidden />}
              <span className="tone-text">{statusWord}</span>
              {!running && status.run && now !== null && <span className="hidden text-muted-foreground xl:inline">· checked {ago(status.run.startedAt, now)}</span>}
              <ChevronDown className={cn("size-3.5 opacity-60 transition-transform duration-300", open === "status" && "rotate-180")} aria-hidden />
            </button>
          )}

          <button
            type="button"
            data-trigger="all"
            aria-expanded={open === "all"}
            aria-controls="menu-panel"
            onClick={() => toggle("all")}
            className={cn("relative inline-flex h-10 items-center gap-2 rounded-full pl-3 pr-3.5 text-sm font-medium outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50 lg:hidden", open === "all" && "bg-foreground/[0.08]")}
          >
            {open === "all" ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />} Menu
            {status && !open && <span className={cn("absolute right-1 top-1 flex", statusTone)}><span className="live-dot" aria-hidden /><span className="sr-only">{statusWord}</span></span>}
          </button>

          {signOut && (
            <form action={logoutAction} className="hidden lg:block">
              <button type="submit" title="Sign out" className="grid size-10 place-items-center rounded-full text-muted-foreground outline-none transition-all duration-200 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-95">
                <LogOut className="size-4" aria-hidden /> <span className="sr-only">Sign out</span>
              </button>
            </form>
          )}
        </div>

        {open && (
          <div
            id="menu-panel"
            data-panel
            key={open}
            className={cn("absolute top-full z-50 pt-2", open === "all" ? "inset-x-0" : open === "status" ? "w-80 max-w-full" : "w-[22rem] max-w-full")}
            style={open === "all" ? undefined : { left }}
          >
            <div className="menu-panel animate-pop origin-top overflow-hidden rounded-3xl p-1.5">
              {group && (
                <ul aria-label={group.label} className="space-y-0.5">
                  {group.items.map((i, n) => <MenuItem key={i.href} item={i} index={n} active={itemActive(i)} value={itemValue(i)} onPick={() => close()} />)}
                </ul>
              )}
              {open === "status" && statusBody}
              {open === "all" && (
                <div className="max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain">
                  <div className="grid gap-x-2 gap-y-3 p-1 sm:grid-cols-2">
                    {GROUPS.map((g) => (
                      <section key={g.key} aria-label={g.label}>
                        <h2 className={cn("flex items-center gap-2 px-2.5 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground", g.tone)}><g.icon className="tone-text size-3.5" aria-hidden /> {g.label}</h2>
                        <ul className="space-y-0.5">
                          {g.items.map((i, n) => <MenuItem key={i.href} item={i} index={n} active={itemActive(i)} value={itemValue(i)} onPick={() => close()} />)}
                        </ul>
                      </section>
                    ))}
                  </div>
                  {status && <div className="mt-1 border-t pt-1.5">{statusBody}</div>}
                  {signOut && (
                    <form action={logoutAction} className="border-t p-2">
                      <button type="submit" className="flex h-10 w-full items-center gap-3 rounded-2xl px-2.5 text-sm font-medium text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><LogOut className="size-4" aria-hidden /> Sign out</button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

function Brand({ always = false }: { always?: boolean }) {
  return (
    <>
      <span className="tone-emerald tone-icon grid size-10 place-items-center rounded-full">
        <Sprout className="size-5" aria-hidden />
      </span>
      <span className={cn("whitespace-nowrap", !always && "hidden min-[24rem]:inline")}>VictoriaBid <span className="text-gradient">Auto</span></span>
    </>
  );
}
