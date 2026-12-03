"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Circle, Loader2, MinusCircle, RefreshCw, Sparkles, X, XCircle } from "lucide-react";
import { startCheckAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { LiveStatus, RunSnapshot } from "@/lib/live";
import { cn } from "@/lib/utils";

const SLOW_MS = 15_000;
const FAST_MS = 1_500;
/** While a check is running, the page is refreshed at most this often. */
const REFRESH_DURING_RUN_MS = 5_000;

/**
 * Polls /api/status: every 15 s normally, every 1.5 s while a check runs,
 * never while the tab is hidden (and once straight away when it comes back).
 */
export function useLiveStatus<T extends LiveStatus | null>(initial: T, tender?: string, enabled = true) {
  const [status, setStatus] = useState<LiveStatus | T>(initial);
  const [signedOut, setSignedOut] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = status?.run?.status === "running";

  const poll = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (document.visibilityState === "hidden") return;
    try {
      const res = await fetch(`/api/status${tender ? `?tender=${encodeURIComponent(tender)}` : ""}`, { cache: "no-store" });
      if (res.status === 401) return setSignedOut(true);
      if (res.ok) {
        setSignedOut(false);
        setStatus((await res.json()) as LiveStatus);
      }
    } catch {
      // Offline or server restarting: try again on the next tick.
    }
  }, [tender]);

  useEffect(() => {
    if (signedOut || !enabled) return;
    // Nothing yet (just signed in): ask straight away.
    timer.current = setTimeout(poll, status === null ? 0 : running ? FAST_MS : SLOW_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [status, running, poll, signedOut, enabled]);

  useEffect(() => {
    if (enabled) setSignedOut(false);
  }, [enabled]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && enabled && void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [poll, enabled]);

  return { status, poll, signedOut };
}

const LiveContext = createContext<{ status: LiveStatus | null; poll: () => Promise<void>; signedOut: boolean } | null>(null);

/** One poller for the whole app: the top bar and the pages share it. */
export function LiveProvider({ initial, children }: { initial: LiveStatus | null; children: React.ReactNode }) {
  const path = usePathname();
  const live = useLiveStatus(initial, undefined, path !== "/login");
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>;
}

export const useLive = () => useContext(LiveContext);

/** Re-renders the server page when the data behind it changes (throttled while a check runs). */
function useAutoRefresh(status: LiveStatus, initialVersion: string) {
  const router = useRouter();
  const seen = useRef(initialVersion);
  // The page was just rendered from this version, so it is current.
  useEffect(() => {
    seen.current = initialVersion;
  }, [initialVersion]);
  const lastRefresh = useRef(0);
  const wasRunning = useRef(status.run?.status === "running");
  useEffect(() => {
    const running = status.run?.status === "running";
    const justFinished = wasRunning.current && !running;
    wasRunning.current = running;
    if (status.version === seen.current && !justFinished) return;
    if (running && Date.now() - lastRefresh.current < REFRESH_DURING_RUN_MS) return;
    seen.current = status.version;
    lastRefresh.current = Date.now();
    router.refresh();
  }, [status, router]);
}

function ago(iso: string, now: number): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const STAGE: Record<string, string> = {
  sources: "Checking sources",
  alerts: "Reading alert e-mails",
  processing: "Reading, scoring and pricing notices",
  notices: "Sending your notice e-mail",
  done: "Finished",
};

function percent(run: RunSnapshot): number {
  const p = run.progress;
  if (!p) return 5;
  if (p.stage === "done" || run.status !== "running") return 100;
  const sources = p.sources.length ? p.sources.filter((s) => s.state === "done").length / p.sources.length : 1;
  const items = p.total ? p.processed / p.total : p.stage === "processing" || p.stage === "notices" ? 1 : 0;
  return Math.max(5, Math.round(sources * 45 + items * 50 + (p.stage === "notices" ? 5 : 0)));
}

function SourceIcon({ state, status }: { state: string; status?: string }) {
  if (state === "waiting") return <Circle className="size-4 text-muted-foreground/50" aria-hidden />;
  if (state === "checking") return <Loader2 className="size-4 animate-spin text-primary" aria-hidden />;
  if (status === "ok") return <CheckCircle2 className="size-4 text-success" aria-hidden />;
  if (status === "blocked") return <AlertTriangle className="size-4 text-warning" aria-hidden />;
  if (status === "error") return <XCircle className="size-4 text-destructive" aria-hidden />;
  return <MinusCircle className="size-4 text-muted-foreground" aria-hidden />;
}

const STATE_TEXT: Record<string, string> = { waiting: "waiting", checking: "checking now", ok: "worked", empty: "nothing new", blocked: "blocked by the site", error: "failed" };

/** The check in progress (or just finished), source by source. */
export function RunPanel({ run, onClose }: { run: RunSnapshot; onClose?: () => void }) {
  const p = run.progress;
  const running = run.status === "running";
  const failed = p?.sources.filter((s) => s.status === "error" || s.status === "blocked") ?? [];
  return (
    <section aria-label="Check for new bids" className="glass animate-rise rounded-xl p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-2 text-sm font-medium">
            {running ? <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> : run.status === "failed" ? <XCircle className="size-4 text-destructive" aria-hidden /> : <CheckCircle2 className="size-4 text-success" aria-hidden />}
            {running
              ? `${STAGE[p?.stage ?? "sources"]}${p?.stage === "processing" && p.total ? ` (${p.processed} of ${p.total})` : ""}…`
              : run.status === "failed"
                ? "The check stopped with an error. Details are under Recent checks on the Profile page."
                : `Check finished: ${run.found} notice${run.found === 1 ? "" : "s"} read, ${run.added} new, ${run.drafted} new package${run.drafted === 1 ? "" : "s"} drafted${failed.length ? `; ${failed.length} source${failed.length === 1 ? "" : "s"} had a problem` : ""}.`}
          </p>
          {running && <p className="text-xs text-muted-foreground">You can keep working; the queue fills in as bids are priced.</p>}
        </div>
        {!running && onClose && (
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="-mr-2 -mt-1 size-8">
            <X aria-hidden />
          </Button>
        )}
      </div>
      <Progress value={percent(run)} active={running} label="Check progress" className="mt-3" indicatorClassName={cn(!running && run.status === "failed" && "from-destructive to-destructive")} />
      {p && p.sources.length > 0 && (
        <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2" aria-live="polite">
          {p.sources.map((s) => (
            <li key={s.key} className="flex min-w-0 gap-2">
              <span className="mt-0.5"><SourceIcon state={s.state} status={s.status} /></span>
              <span className="min-w-0">
                <span className="font-medium">{s.name}</span>{" "}
                <span className="text-muted-foreground">
                  — {s.state === "done" ? STATE_TEXT[s.status ?? "empty"] ?? s.status : STATE_TEXT[s.state]}
                  {s.state === "done" && s.found ? `, ${s.found} notice${s.found === 1 ? "" : "s"}` : ""}
                </span>
                {s.state === "done" && (s.status === "error" || s.status === "blocked") && s.message && <span className="block text-xs text-destructive">{s.message}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * "Check for new bids" with live progress. Keeps the page current: new bids,
 * finished checks and changes made elsewhere appear without reloading.
 */
export function LiveCheck({ initial, children, lastCheckLine = true, align = "end" }: { initial: LiveStatus; children?: React.ReactNode; lastCheckLine?: boolean; align?: "end" | "center" }) {
  const live = useLive();
  const status = live?.status ?? initial;
  const signedOut = live?.signedOut ?? false;
  const poll = live?.poll ?? (async () => undefined);
  useAutoRefresh(status, initial.version);
  const now = useNow();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [closedRun, setClosedRun] = useState<string | null>(null);
  const [newReady, setNewReady] = useState(0);
  const mountRun = useRef(initial.run?.status === "running" ? null : initial.run?.id);
  const prevReady = useRef(initial.ready);

  useEffect(() => {
    const added = status.ready - prevReady.current;
    prevReady.current = status.ready;
    if (added > 0) setNewReady((n) => n + added);
  }, [status.ready]);

  useEffect(() => {
    if (!newReady) return;
    const id = setTimeout(() => setNewReady(0), 30_000);
    return () => clearTimeout(id);
  }, [newReady]);

  const run = status.run;
  const running = run?.status === "running";
  // Show a run while it runs, and its result if it ran while this page was open.
  const showRun = run && (running || (run.id !== mountRun.current && run.id !== closedRun));

  return (
    <div className="space-y-4">
      <div className={cn("flex flex-wrap justify-between gap-4", align === "center" ? "items-center" : "items-end")}>
        <div className="min-w-0">{children}</div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Button
            disabled={pending || running}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await startCheckAction();
                if (!r.ok) setError(r.error);
                await poll();
              })
            }
          >
            {pending || running ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw className="hover-spin" aria-hidden />}
            {running ? "Checking…" : "Check for new bids"}
          </Button>
          {lastCheckLine && (
            <p className="text-xs text-muted-foreground" aria-live="off">
              {signedOut ? "Signed out — reload to sign in again." : run ? <>Last check {ago(run.startedAt, now)}{running ? " · running now" : ` · ${run.found} notices, ${run.added} new`}</> : "The first check starts a few seconds after the server starts."}
            </p>
          )}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
      </div>
      {newReady > 0 && (
        <div role="status" className="glass tone-emerald tone-wash animate-pop flex items-center justify-between gap-3 rounded-full px-4 py-2 text-sm">
          <span className="flex items-center gap-2"><Sparkles className="size-4 text-primary" aria-hidden /> {newReady} new bid package{newReady === 1 ? " is" : "s are"} ready for your approval.</span>
          <Button variant="ghost" size="icon" aria-label="Dismiss" className="size-7" onClick={() => setNewReady(0)}><X aria-hidden /></Button>
        </div>
      )}
      {showRun && <RunPanel run={run} onClose={() => setClosedRun(run.id)} />}
    </div>
  );
}

/** On a bid's page: says when the bid changed elsewhere (an addendum arrived, another tab approved it). */
export function TenderWatch({ initial, tenderId }: { initial: LiveStatus; tenderId: string }) {
  const router = useRouter();
  const { status } = useLiveStatus(initial, tenderId);
  const base = initial.tender?.version ?? null;
  const [mismatches, setMismatches] = useState(0);
  const current = status.tender?.version ?? null;
  useEffect(() => {
    // Two polls in a row, so this page's own saves (which refresh it) never trigger the notice.
    setMismatches((n) => (current && base && current !== base ? n + 1 : 0));
  }, [status, current, base]);
  if (mismatches < 2) return null;
  return (
    <div role="status" className="glass-strong tone-sky tone-wash animate-pop sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-sm">
      <span className="flex items-center gap-2"><RefreshCw className="size-4 text-primary" aria-hidden /> This bid was updated since you opened it (for example, an addendum arrived).</span>
      <Button size="sm" onClick={() => router.refresh()}>Show the changes</Button>
    </div>
  );
}
