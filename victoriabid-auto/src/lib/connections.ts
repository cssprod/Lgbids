import nodemailer from "nodemailer";
import { createImapMailbox, mailboxConfig } from "./connectors/mailbox";
import { validCron } from "./scheduler";
import { DEFAULT_AI_MODEL, envOverrides, loadStored, mergeSettings, settingsToConfig, type SecretField, type SettingsInput } from "./settings";

/**
 * Turns the Connections forms into settings, and tests a connection with the
 * values typed in (a blank password means "the one already saved") before or
 * after saving.
 */

export type Section = "mailbox" | "sending" | "notices" | "schedule" | "ai";

/** Well-known mail providers, so most people only type an address and an app password. */
export const MAIL_PROVIDERS = {
  gmail: { label: "Gmail / Google Workspace", imap: { host: "imap.gmail.com", port: 993 }, smtp: { host: "smtp.gmail.com", port: 465 } },
  fastmail: { label: "Fastmail", imap: { host: "imap.fastmail.com", port: 993 }, smtp: { host: "smtp.fastmail.com", port: 465 } },
  other: { label: "Other (enter the server)", imap: null, smtp: null },
} as const;
export type MailProvider = keyof typeof MAIL_PROVIDERS;

const str = (form: FormData, k: string) => (typeof form.get(k) === "string" ? String(form.get(k)).trim() : "");
const int = (form: FormData, k: string) => {
  const v = str(form, k);
  if (!v) return null;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new Error(`"${v}" is not a whole number.`);
  return n;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function server(form: FormData, kind: "imap" | "smtp"): { host: string; port: number | null } {
  const provider = (str(form, `${kind}Provider`) || "other") as MailProvider;
  const known = MAIL_PROVIDERS[provider]?.[kind];
  if (known) return known;
  const host = str(form, `${kind}Host`).replace(/^\w+:\/\//, "").replace(/\/.*$/, "");
  if (host && !/^[a-z0-9.-]+$/i.test(host)) throw new Error(`"${host}" does not look like a mail server name (e.g. mail.example.com).`);
  const port = int(form, `${kind}Port`);
  if (port !== null && (port < 1 || port > 65535)) throw new Error("The port must be between 1 and 65535.");
  return { host, port };
}

/** Pure apart from validation errors: the settings one section's form stands for. */
export function sectionInput(section: Section, form: FormData): SettingsInput {
  switch (section) {
    case "mailbox": {
      const { host, port } = server(form, "imap");
      const user = str(form, "imapUser");
      if (user && !host) throw new Error("Choose your e-mail provider or enter the mail server.");
      const days = int(form, "imapLookbackDays");
      if (days !== null && (days < 1 || days > 90)) throw new Error("Look back between 1 and 90 days.");
      return { imapHost: host, imapPort: port, imapUser: user, imapPassword: str(form, "imapPassword"), imapFolder: str(form, "imapFolder"), imapLookbackDays: days };
    }
    case "sending": {
      const { host, port } = server(form, "smtp");
      const user = str(form, "smtpUser");
      if (user && !host) throw new Error("Choose your e-mail provider or enter the mail server.");
      return { smtpHost: host, smtpPort: port, smtpUser: user, smtpPassword: str(form, "smtpPassword"), smtpFrom: str(form, "smtpFrom") };
    }
    case "notices": {
      const notifyEmail = str(form, "notifyEmail");
      if (notifyEmail && !EMAIL.test(notifyEmail)) throw new Error(`"${notifyEmail}" is not an e-mail address.`);
      const appUrl = str(form, "appUrl").replace(/\/+$/, "");
      if (appUrl && !/^https?:\/\/[^\s/]+/i.test(appUrl)) throw new Error("The app address must start with http:// or https://.");
      return { notify: form.get("notify") === "on" ? "on" : "off", notifyEmail, appUrl };
    }
    case "schedule": {
      const preset = str(form, "checkPreset");
      const ingestCron = preset === "custom" ? str(form, "customCron") : preset;
      if (ingestCron && !validCron(ingestCron)) throw new Error(`"${ingestCron}" is not a valid schedule. Use five fields, e.g. 0 7,12,17 * * *.`);
      const time = str(form, "backupTime");
      let backupCron = "";
      if (time === "off") backupCron = "off";
      else if (time) {
        const m = /^(\d{1,2}):(\d{2})$/.exec(time);
        if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error("Choose a backup time such as 02:15.");
        backupCron = `${Number(m[2])} ${Number(m[1])} * * *`;
      }
      const keep = int(form, "backupKeep");
      if (keep !== null && (keep < 1 || keep > 365)) throw new Error("Keep between 1 and 365 backups.");
      return { ingestCron, backupCron, backupKeep: keep };
    }
    case "ai": {
      const model = str(form, "aiModel");
      if (model && !/^[a-z0-9.\-_]+$/i.test(model)) throw new Error("The model name can only contain letters, numbers, dots and dashes.");
      return { aiExtraction: form.get("aiExtraction") === "on", anthropicApiKey: str(form, "anthropicApiKey"), aiModel: model === DEFAULT_AI_MODEL ? "" : model };
    }
  }
}

/** Fields each section owns, cleared by "Disconnect". */
export const SECTION_FIELDS: Record<Section, { input: SettingsInput; secrets: SecretField[] }> = {
  mailbox: { input: { imapHost: "", imapPort: null, imapUser: "", imapFolder: "", imapLookbackDays: null }, secrets: ["imapPassword"] },
  sending: { input: { smtpHost: "", smtpPort: null, smtpUser: "", smtpFrom: "" }, secrets: ["smtpPassword"] },
  notices: { input: { notify: "on", notifyEmail: "", appUrl: "" }, secrets: [] },
  schedule: { input: { ingestCron: "", backupCron: "", backupKeep: null }, secrets: [] },
  ai: { input: { aiExtraction: false, aiModel: "" }, secrets: ["anthropicApiKey"] },
};

/** The configuration the app would use if this form were saved. */
async function candidate(section: Section, form: FormData) {
  const merged = mergeSettings(await loadStored(), sectionInput(section, form));
  return { ...settingsToConfig(merged), ...envOverrides() };
}

export async function testMailbox(form: FormData): Promise<string> {
  const cfg = await candidate("mailbox", form);
  const settings = mailboxConfig(cfg);
  if (!settings) throw new Error("Enter the e-mail address and app password first.");
  const { count } = await createImapMailbox(settings).test(new Date());
  return `Connected to ${settings.host} as ${settings.user} (read-only). ${count} alert e-mail${count === 1 ? "" : "s"} from BC Bid, Bonfire, CivicInfo, CanadaBuys or MERX in the last ${settings.lookbackDays} days in "${settings.folder}".`;
}

export async function testSending(form: FormData): Promise<string> {
  const cfg = await candidate("sending", form);
  if (!cfg.SMTP_URL) throw new Error("Enter the e-mail address and app password first.");
  const transport = nodemailer.createTransport(cfg.SMTP_URL, { connectionTimeout: 20_000, greetingTimeout: 20_000 } as object);
  try {
    await transport.verify();
  } catch (error) {
    const e = error as { code?: string; responseCode?: number; message?: string };
    if (e.code === "EAUTH" || e.responseCode === 535) throw new Error("The mail server did not accept the address and password. For Gmail, use an app password, not your normal password.");
    if (e.code === "EDNS" || e.code === "ENOTFOUND") throw new Error("The mail server address could not be found.");
    if (e.code === "ETIMEDOUT" || e.code === "ECONNECTION" || e.code === "ESOCKET") throw new Error("The mail server could not be reached. Check the server name and port.");
    throw new Error(`The mail server answered with an error: ${e.message ?? "unknown error"}.`);
  }
  return "Signed in to the mail server. Sending works. Save, then use “Send test e-mail” to see one arrive.";
}
