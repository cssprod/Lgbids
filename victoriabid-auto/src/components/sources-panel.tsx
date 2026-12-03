"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, Bot, Clock, DatabaseBackup, FolderInput, Mail, PlugZap, Send } from "lucide-react";
import { backupNowAction, sendTestEmailAction, testSourceAction, toggleSourceAction } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

type Source = { key: string; name: string; kind: string; url: string; enabled: boolean; notes: string; lastRunAt: string | null; lastStatus: string; lastMessage: string; lastFound: number; failingSince: string | null };
type Run = { id: string; startedAt: string; status: string; trigger: string; found: number; added: number; drafted: number; log: string };

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "outline" | "secondary" }> = {
  ok: { label: "Working", variant: "success" },
  empty: { label: "Nothing new", variant: "secondary" },
  blocked: { label: "Blocked by site", variant: "warning" },
  error: { label: "Error", variant: "destructive" },
  never: { label: "Not checked", variant: "outline" },
};

const KIND: Record<string, string> = { sample: "Sample data", rss: "RSS feed", html: "Web page", alerts: "Alert e-mails" };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

export function SourcesPanel({ sources, runs, alertsDir, schedule, ai, smtp, mailbox, notify, backup }: { sources: Source[]; runs: Run[]; alertsDir: string; schedule: string; ai: boolean; smtp: boolean; mailbox: string | null; notify: string; backup: { text: string; ok: boolean } }) {
  const router = useRouter();
  const [, start] = useTransition();
  return (
    <section id="sources" className="space-y-4 scroll-mt-20">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sources &amp; automation</CardTitle>
          <CardDescription>Where tenders come from, and whether each source worked on its last check. Sites that ask automated readers to stay out are never read; their notices arrive as alert e-mails.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4">
            <p className="flex gap-2"><Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {schedule}.</p>
            <p className="flex gap-2"><FolderInput className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> <span>{mailbox ? <>Alert e-mails are read from {mailbox} (read-only). </> : "No alert mailbox set up (IMAP_URL); "}{mailbox ? "Saved" : "save"} .eml files can also go in <code className="break-all rounded bg-muted px-1 text-xs">{alertsDir}</code></span></p>
            <p className="flex gap-2"><Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {ai ? "AI document reader on (Claude API)." : "Rule-based document reader (AI reader off)."}</p>
            <p className="flex gap-2"><Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {smtp ? "E-mail sending is set up." : "E-mail sending not set up; e-mail bids are downloaded and sent by you."}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
            <p className="flex gap-2"><Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {notify}</p>
            {smtp && (
              <ActionButton action={sendTestEmailAction} variant="outline" size="sm" pendingLabel="Sending…">
                <Send aria-hidden /> Send test e-mail
              </ActionButton>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
            <p className={`flex min-w-0 gap-2 ${backup.ok ? "" : "text-destructive"}`}><DatabaseBackup className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> <span className="break-all">{backup.text}</span></p>
            <ActionButton action={backupNowAction} variant="outline" size="sm" pendingLabel="Backing up…">
              <DatabaseBackup aria-hidden /> Back up now
            </ActionButton>
          </div>
          <ul className="divide-y rounded-lg border">
            {sources.map((s) => {
              const st = STATUS[s.lastStatus] ?? STATUS.never;
              return (
                <li key={s.key} className="grid gap-2 px-3 py-3 sm:grid-cols-[auto_1fr_auto] sm:items-center">
                  <Switch checked={s.enabled} aria-label={`${s.enabled ? "Turn off" : "Turn on"} ${s.name}`} onCheckedChange={(v) => start(async () => { await toggleSourceAction(s.key, v); router.refresh(); })} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{s.name}</span>
                      <Badge variant="outline">{KIND[s.kind] ?? s.kind}</Badge>
                      {s.enabled && <Badge variant={st.variant}>{st.label}</Badge>}
                      {s.enabled && s.failingSince && <span className="text-xs text-destructive">failing since {when(s.failingSince)}</span>}
                    </div>
                    <p className="text-xs text-muted-foreground">{s.lastMessage ? `${when(s.lastRunAt)} — ${s.lastMessage}` : s.notes}</p>
                    {s.lastMessage && <p className="text-xs text-muted-foreground/80">{s.notes}</p>}
                  </div>
                  <ActionButton action={testSourceAction.bind(null, s.key)} variant="outline" size="sm" pendingLabel="Testing…" showMessage={false}>
                    <PlugZap aria-hidden /> Test
                  </ActionButton>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Recent checks</CardTitle></CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {runs.map((r) => (
              <li key={r.id}>
                <details>
                  <summary className="cursor-pointer">
                    {when(r.startedAt)} · {r.trigger} · <span className={r.status === "failed" ? "text-destructive" : r.status === "partial" ? "text-warning" : ""}>{r.status}</span> · {r.found} notices, {r.added} new, {r.drafted} drafted
                  </summary>
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-muted p-2 text-xs text-muted-foreground">{r.log || "No details."}</pre>
                </details>
              </li>
            ))}
            {runs.length === 0 && <li className="text-muted-foreground">No checks yet.</li>}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}
