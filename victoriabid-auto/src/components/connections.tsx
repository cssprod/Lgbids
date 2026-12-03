"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, Bot, CalendarClock, CheckCircle2, DatabaseBackup, Inbox, Loader2, Lock, PlugZap, Save, Send, Trash2, TriangleAlert } from "lucide-react";
import { backupNowAction, disconnectAction, saveConnectionAction, sendTestEmailAction, testConnectionAction, type ActionResult } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { Section } from "@/lib/connections";
import type { EnvKey, SettingsView } from "@/lib/settings";
import { cn } from "@/lib/utils";

type Provider = "gmail" | "fastmail" | "other";
const PROVIDERS: { key: Provider; label: string; imap: string; smtp: string }[] = [
  { key: "gmail", label: "Gmail / Google Workspace", imap: "imap.gmail.com", smtp: "smtp.gmail.com" },
  { key: "fastmail", label: "Fastmail", imap: "imap.fastmail.com", smtp: "smtp.fastmail.com" },
  { key: "other", label: "Other (enter the server)", imap: "", smtp: "" },
];
const providerOf = (host: string, kind: "imap" | "smtp"): Provider => (!host ? "gmail" : (PROVIDERS.find((p) => p[kind] === host)?.key ?? "other"));

const SECTION_ENV: Record<Section, EnvKey[]> = {
  mailbox: ["IMAP_URL", "IMAP_FOLDER", "IMAP_LOOKBACK_DAYS"],
  sending: ["SMTP_URL", "SMTP_FROM"],
  notices: ["NOTIFY_EMAIL", "NOTIFY", "APP_URL"],
  schedule: ["INGEST_CRON", "BACKUP_CRON", "BACKUP_KEEP"],
  ai: ["AI_EXTRACTION", "ANTHROPIC_API_KEY", "AI_MODEL"],
};
/** When this variable is set on the server, the whole section is decided there. */
const SECTION_LOCK: Partial<Record<Section, EnvKey>> = { mailbox: "IMAP_URL", sending: "SMTP_URL" };

function Field({ label, name, hint, className, ...rest }: { label: string; name: string; hint?: React.ReactNode; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} className="mt-1.5" {...rest} />
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SecretField({ label, name, saved, unreadable, hint }: { label: string; name: string; saved: boolean; unreadable: boolean; hint?: React.ReactNode }) {
  return (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} type="password" autoComplete="new-password" spellCheck={false} className="mt-1.5" placeholder={saved && !unreadable ? "Saved — leave blank to keep it" : ""} />
      {unreadable ? <p className="mt-1 text-xs text-destructive">The saved value can no longer be read (the settings key changed). Enter it again.</p> : hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Result({ result }: { result: ActionResult | null }) {
  return (
    <span role="status" aria-live="polite" className="min-w-0 text-sm">
      {result && !result.ok && <span className="text-destructive">{result.error}</span>}
      {result?.ok && result.message && <span className="flex gap-1.5 text-muted-foreground"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{result.message}</span>}
    </span>
  );
}

/**
 * One Connections card: its own form with Save, an optional Test that uses the
 * values typed in (before saving), and Remove. In the setup guide, `next`
 * moves on after a successful save.
 */
const SECTION_TONE: Record<Section, string> = { mailbox: "tone-sky", sending: "tone-emerald", notices: "tone-amber", schedule: "tone-violet", ai: "tone-pink" };

function SectionForm({ section, view, title, description, icon: Icon, connected, test, children, next, setupStep, removable = true, footer }: {
  section: Section;
  view: SettingsView;
  title: string;
  description: React.ReactNode;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  connected?: boolean;
  test?: "mailbox" | "sending";
  children: React.ReactNode;
  next?: string;
  setupStep?: string;
  removable?: boolean;
  footer?: React.ReactNode;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const envSet = SECTION_ENV[section].filter((k) => view.env.includes(k));
  const lockKey = SECTION_LOCK[section];
  const locked = !!lockKey && view.env.includes(lockKey);
  const run = (kind: "save" | "test" | "remove", fn: () => Promise<ActionResult>) =>
    start(async () => {
      setBusy(kind);
      setResult(null);
      const r = await fn();
      setResult(r);
      setBusy(null);
      if (r.ok && kind !== "test") {
        if (kind === "save") form.current?.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((i) => (i.value = ""));
        if (kind === "save" && next) router.push(next);
        else router.refresh();
      }
    });
  return (
    <Card id={section} className={cn("group scroll-mt-24", SECTION_TONE[section])}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-3 text-base"><span className="tone-icon grid size-9 place-items-center rounded-xl"><Icon className="size-4" aria-hidden /></span> {title}</CardTitle>
          {connected !== undefined && <Badge variant={connected ? "success" : "outline"}>{connected && <span className="live-dot tone-emerald" aria-hidden />}{connected ? "Connected" : "Not set up"}</Badge>}
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            run("save", () => saveConnectionAction(section, data));
          }}
          className="space-y-4"
        >
          {setupStep && <input type="hidden" name="setupStep" value={setupStep} />}
          {envSet.length > 0 && (
            <p className="flex gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                Set on the server by {envSet.join(", ")}. {locked ? "That setting is used and these fields are ignored; change it on the server." : "Those values win over the matching fields here."}
              </span>
            </p>
          )}
          <fieldset disabled={locked || pending} className="space-y-4 disabled:opacity-70">{children}</fieldset>
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button type="submit" disabled={pending || locked}>
              {busy === "save" ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} {next ? "Save and continue" : "Save"}
            </Button>
            {test && (
              <Button type="button" variant="outline" disabled={pending || locked} onClick={() => form.current && run("test", () => testConnectionAction(test, new FormData(form.current!)))}>
                {busy === "test" ? <Loader2 className="animate-spin" aria-hidden /> : <PlugZap aria-hidden />} {busy === "test" ? "Testing…" : "Test connection"}
              </Button>
            )}
            {footer}
            {removable && connected && !locked && (
              <Button type="button" variant="ghost" className="text-muted-foreground" disabled={pending} onClick={() => run("remove", () => disconnectAction(section))}>
                {busy === "remove" ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Remove
              </Button>
            )}
          </div>
          <Result result={result} />
        </form>
      </CardContent>
    </Card>
  );
}

function ProviderServer({ kind, initialHost, initialPort, defaultPort }: { kind: "imap" | "smtp"; initialHost: string; initialPort: number | null; defaultPort: number }) {
  const [provider, setProvider] = useState<Provider>(providerOf(initialHost, kind));
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <Label htmlFor={`${kind}Provider`}>E-mail provider</Label>
        <Select id={`${kind}Provider`} name={`${kind}Provider`} value={provider} onChange={(e) => setProvider(e.target.value as Provider)} className="mt-1.5">
          {PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </Select>
      </div>
      {provider === "other" && (
        <>
          <Field label="Mail server" name={`${kind}Host`} defaultValue={providerOf(initialHost, kind) === "other" ? initialHost : ""} placeholder={kind === "imap" ? "imap.example.com" : "smtp.example.com"} className="sm:col-span-2" spellCheck={false} />
          <Field label="Port" name={`${kind}Port`} type="number" min={1} max={65535} defaultValue={initialPort ?? defaultPort} hint={kind === "imap" ? "993 (secure) is usual." : "465 (secure) or 587."} />
        </>
      )}
    </div>
  );
}

const appPasswordHint = (
  <>For Gmail, turn on 2-Step Verification and create an <strong>app password</strong> (Google Account → Security → App passwords). Your normal password will not work.</>
);

export function MailboxSettings({ view, next, setupStep }: { view: SettingsView; next?: string; setupStep?: string }) {
  const v = view.values;
  const connected = view.env.includes("IMAP_URL") || (!!v.imapHost && !!v.imapUser && view.saved.imapPassword);
  return (
    <SectionForm
      section="mailbox"
      view={view}
      icon={Inbox}
      title="Alert mailbox"
      connected={connected}
      test="mailbox"
      next={next}
      setupStep={setupStep}
      description={<>BC Bid, Bonfire, CivicInfo, CanadaBuys and MERX notices arrive as alert e-mails. The app reads them straight from your mailbox on every check, <strong>read-only</strong>: only e-mails from those senders are opened, and nothing is marked read, moved or deleted.</>}
    >
      <ProviderServer kind="imap" initialHost={v.imapHost} initialPort={v.imapPort} defaultPort={993} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="E-mail address" name="imapUser" type="email" defaultValue={v.imapUser} autoComplete="off" spellCheck={false} placeholder="you@gmail.com" />
        <SecretField label="App password" name="imapPassword" saved={view.saved.imapPassword} unreadable={view.unreadable.includes("imapPassword")} hint={appPasswordHint} />
        <Field label="Folder or Gmail label" name="imapFolder" defaultValue={v.imapFolder} placeholder="INBOX" hint="Tip: a Gmail filter can label the alerts “Bids”; enter that label here." spellCheck={false} />
        <Field label="Look back, days" name="imapLookbackDays" type="number" min={1} max={90} defaultValue={v.imapLookbackDays ?? ""} placeholder="14" hint="How far back the first read goes." />
      </div>
    </SectionForm>
  );
}

export function SendingSettings({ view, next, setupStep, canSendTest }: { view: SettingsView; next?: string; setupStep?: string; canSendTest?: boolean }) {
  const v = view.values;
  const connected = view.env.includes("SMTP_URL") || (!!v.smtpHost && !!v.smtpUser && view.saved.smtpPassword);
  return (
    <SectionForm
      section="sending"
      view={view}
      icon={Send}
      title="Sending e-mail"
      connected={connected}
      test="sending"
      next={next}
      setupStep={setupStep}
      description="Used for e-mail bids after you approve them (only when you tick “send now”), and for notice e-mails to you. Without it, e-mail bids are downloaded and you send them yourself."
      footer={connected && canSendTest ? <ActionButton action={sendTestEmailAction} variant="outline" pendingLabel="Sending…"><Send aria-hidden /> Send test e-mail</ActionButton> : null}
    >
      <ProviderServer kind="smtp" initialHost={v.smtpHost} initialPort={v.smtpPort} defaultPort={465} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="E-mail address" name="smtpUser" type="email" defaultValue={v.smtpUser} autoComplete="off" spellCheck={false} placeholder="you@gmail.com" />
        <SecretField label="App password" name="smtpPassword" saved={view.saved.smtpPassword} unreadable={view.unreadable.includes("smtpPassword")} hint={appPasswordHint} />
        <Field label="Send as" name="smtpFrom" defaultValue={v.smtpFrom} placeholder="Your Company <you@gmail.com>" className="sm:col-span-2" hint="Leave blank to use your company name and profile e-mail. Gmail only sends as your own address or a verified alias." />
      </div>
    </SectionForm>
  );
}

export function NoticeSettings({ view, profileEmail, status, next, setupStep }: { view: SettingsView; profileEmail: string; status: string; next?: string; setupStep?: string }) {
  const v = view.values;
  const [url, setUrl] = useState(v.appUrl);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <SectionForm
      section="notices"
      view={view}
      icon={Bell}
      title="Notice e-mails to you"
      next={next}
      setupStep={setupStep}
      removable={false}
      description={<>{status} One e-mail after a check, only when something needs you: packages ready to approve, bids closing within 72 hours, approved bids not yet submitted, mandatory site meetings, addenda and sources that stopped working.</>}
    >
      <label className="flex items-center gap-2 text-sm"><Checkbox name="notify" defaultChecked={v.notify !== "off"} /> Send me notice e-mails</label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Send them to" name="notifyEmail" type="email" defaultValue={v.notifyEmail} placeholder={profileEmail || "you@example.com"} hint="Leave blank to use the profile e-mail." autoComplete="off" />
        <div>
          <Field label="Address of this app" name="appUrl" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:3000" hint="Puts a link to each bid in the e-mails." spellCheck={false} />
          {!url && origin && (
            <button type="button" className="-ml-2 mt-0.5 inline-flex h-8 items-center rounded-full px-2 text-xs font-medium text-primary underline underline-offset-4 transition-colors hover:bg-foreground/[0.06]" onClick={() => setUrl(origin)}>
              Use {origin}
            </button>
          )}
        </div>
      </div>
    </SectionForm>
  );
}

const BACKUP_TIMES = [
  { value: "", label: "2:17 am (default)" },
  { value: "00:15", label: "12:15 am" },
  { value: "01:15", label: "1:15 am" },
  { value: "03:15", label: "3:15 am" },
  { value: "04:15", label: "4:15 am" },
  { value: "22:15", label: "10:15 pm" },
  { value: "23:15", label: "11:15 pm" },
  { value: "off", label: "Off — no nightly backup" },
];

function backupTimeOf(cron: string): string {
  if (!cron || cron === "off") return cron;
  const m = /^(\d+) (\d+) \* \* \*$/.exec(cron);
  return m ? `${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}` : "";
}

export function ScheduleSettings({ view, presets, backup }: { view: SettingsView; presets: readonly { cron: string; label: string }[]; backup: { text: string; ok: boolean } }) {
  const v = view.values;
  const isPreset = !v.ingestCron || presets.some((p) => p.cron === v.ingestCron);
  const [preset, setPreset] = useState(isPreset ? v.ingestCron || presets[0].cron : "custom");
  const time = backupTimeOf(v.backupCron);
  const times = BACKUP_TIMES.some((t) => t.value === time) ? BACKUP_TIMES : [...BACKUP_TIMES, { value: time, label: time }];
  return (
    <SectionForm
      section="schedule"
      view={view}
      icon={CalendarClock}
      title="Checks & backups"
      removable={false}
      description="When sources are checked (Pacific time, plus once at start-up) and when the database is copied. Changes apply straight away."
      footer={<ActionButton action={backupNowAction} variant="outline" pendingLabel="Backing up…" showMessage={false}><DatabaseBackup aria-hidden /> Back up now</ActionButton>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="checkPreset">Check for new bids</Label>
          <Select id="checkPreset" name="checkPreset" value={preset} onChange={(e) => setPreset(e.target.value)} className="mt-1.5">
            {presets.map((p) => <option key={p.cron} value={p.cron}>{p.label}</option>)}
            <option value="custom">Custom (cron expression)</option>
          </Select>
        </div>
        {preset === "custom" && <Field label="Custom schedule" name="customCron" defaultValue={isPreset ? "" : v.ingestCron} placeholder="0 7,12,17 * * *" hint="Minute, hour, day, month, weekday." spellCheck={false} />}
        <div>
          <Label htmlFor="backupTime">Nightly backup</Label>
          <Select id="backupTime" name="backupTime" defaultValue={time} className="mt-1.5">
            {times.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>
        <Field label="Backups to keep" name="backupKeep" type="number" min={1} max={365} defaultValue={v.backupKeep ?? ""} placeholder="14" />
      </div>
      <p className={`flex gap-2 text-xs ${backup.ok ? "text-muted-foreground" : "text-destructive"}`}><DatabaseBackup className="mt-0.5 size-3.5 shrink-0" aria-hidden /> <span className="break-all">{backup.text} Copy that folder off this machine as well.</span></p>
    </SectionForm>
  );
}

export function AiSettings({ view }: { view: SettingsView }) {
  const v = view.values;
  const on = (v.aiExtraction && view.saved.anthropicApiKey) || (view.env.includes("AI_EXTRACTION") && view.env.includes("ANTHROPIC_API_KEY"));
  return (
    <SectionForm
      section="ai"
      view={view}
      icon={Bot}
      title="AI document reader (optional)"
      connected={!!on}
      description="Reads RFP documents with Claude for closing times, site meetings, scope and areas, instead of the built-in rules. When on, the text of each bid document is sent to Anthropic. If the AI reader fails, the built-in reader is used."
    >
      <label className="flex items-center gap-2 text-sm"><Checkbox name="aiExtraction" defaultChecked={v.aiExtraction} /> Use the AI document reader</label>
      <div className="grid gap-4 sm:grid-cols-2">
        <SecretField label="Anthropic API key" name="anthropicApiKey" saved={view.saved.anthropicApiKey} unreadable={view.unreadable.includes("anthropicApiKey")} hint="From console.anthropic.com → API keys. Usage is billed by Anthropic." />
        <Field label="Model" name="aiModel" defaultValue={v.aiModel} placeholder="claude-opus-5-5" spellCheck={false} />
      </div>
    </SectionForm>
  );
}

/** Shown above Connections when the app has no password. */
export function NoPasswordNote() {
  return (
    <p className="glass tone-amber tone-wash flex gap-2 rounded-2xl px-4 py-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <span>This app has no password, so anyone who can open it can change these settings. That is fine while it only runs on this computer (the default). Set <code className="rounded bg-muted px-1 text-xs">APP_PASSWORD</code> before putting it on a server or opening it to other devices.</span>
    </p>
  );
}
