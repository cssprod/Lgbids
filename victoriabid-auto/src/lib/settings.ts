import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { databasePath } from "./paths";
import { prisma } from "./db";

/**
 * Connection and schedule settings made in the app (Profile → Connections),
 * so nobody has to edit a .env file. Values in the server's environment
 * still win, which keeps Docker and existing set-ups working unchanged.
 *
 * Passwords and keys are stored encrypted (AES-256-GCM). The key lives in
 * SETTINGS_KEY or in a ".settings-key" file next to the database, never in
 * the database itself, so a copied database or backup does not reveal them.
 * They are never sent back to the browser.
 */

const STATE_KEY = "settings";

export const SECRET_FIELDS = ["smtpPassword", "imapPassword", "anthropicApiKey"] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

const port = z.number().int().min(1).max(65535).nullable();

export const StoredSettings = z.object({
  smtpHost: z.string().default(""),
  smtpPort: port.default(null),
  smtpUser: z.string().default(""),
  smtpPassword: z.string().default(""), // encrypted
  smtpFrom: z.string().default(""),
  imapHost: z.string().default(""),
  imapPort: port.default(null),
  imapUser: z.string().default(""),
  imapPassword: z.string().default(""), // encrypted
  imapFolder: z.string().default(""),
  imapLookbackDays: z.number().int().min(1).max(90).nullable().default(null),
  notifyEmail: z.string().default(""),
  notify: z.enum(["on", "off"]).default("on"),
  appUrl: z.string().default(""),
  ingestCron: z.string().default(""),
  backupCron: z.string().default(""),
  backupKeep: z.number().int().min(1).max(365).nullable().default(null),
  aiExtraction: z.boolean().default(false),
  anthropicApiKey: z.string().default(""), // encrypted
  aiModel: z.string().default(""),
});
export type StoredSettings = z.infer<typeof StoredSettings>;
export type SettingsInput = Partial<Omit<StoredSettings, SecretField>> & Partial<Record<SecretField, string>>;

/** The environment variables a setting stands for. A non-empty variable overrides the stored value. */
export const ENV_KEYS = [
  "SMTP_URL", "SMTP_FROM", "IMAP_URL", "IMAP_FOLDER", "IMAP_LOOKBACK_DAYS", "NOTIFY_EMAIL", "NOTIFY", "APP_URL",
  "INGEST_CRON", "BACKUP_CRON", "BACKUP_KEEP", "AI_EXTRACTION", "ANTHROPIC_API_KEY", "AI_MODEL",
] as const;
export type EnvKey = (typeof ENV_KEYS)[number];
export type Config = Partial<Record<EnvKey, string>>;

export const DEFAULT_INGEST_CRON = "0 6-20/2 * * *";
export const DEFAULT_BACKUP_CRON = "17 2 * * *";
export const DEFAULT_AI_MODEL = "claude-opus-5-5";

// ---------- encryption ----------

const g = globalThis as unknown as { vbaSettingsKey?: Buffer };

function keyFile(): string {
  return process.env.SETTINGS_KEY_FILE || path.join(/*turbopackIgnore: true*/ path.dirname(databasePath()), ".settings-key");
}

function secretKey(): Buffer {
  if (g.vbaSettingsKey) return g.vbaSettingsKey;
  let key: Buffer;
  if (process.env.SETTINGS_KEY) key = createHash("sha256").update(process.env.SETTINGS_KEY).digest();
  else {
    const file = keyFile();
    try {
      key = Buffer.from(readFileSync(file, "utf8").trim(), "base64");
    } catch {
      key = randomBytes(32);
      try {
        writeFileSync(file, key.toString("base64"), { mode: 0o600, flag: "wx" });
      } catch {
        // Another process wrote it first: use theirs.
        key = Buffer.from(readFileSync(file, "utf8").trim(), "base64");
      }
    }
    if (key.length !== 32) throw new Error(`${file} is not a valid settings key. Delete it and enter your passwords again.`);
  }
  g.vbaSettingsKey = key;
  return key;
}

export function encryptSecret(text: string, key = secretKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

/** Null when the value cannot be read (wrong or lost key). */
export function decryptSecret(stored: string, key = secretKey()): string | null {
  const [v, iv, tag, data] = stored.split(":");
  if (v !== "v1" || !iv || !tag || data === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ---------- storage ----------

export async function loadStored(): Promise<StoredSettings> {
  const row = await prisma.appState.findUnique({ where: { key: STATE_KEY } });
  let raw: unknown = {};
  try {
    raw = row ? JSON.parse(row.value) : {};
  } catch {
    raw = {};
  }
  const parsed = StoredSettings.safeParse(raw);
  return parsed.success ? parsed.data : StoredSettings.parse({});
}

/** Pure: applies an edit. Blank secrets keep the saved one; `clear` removes them. */
export function mergeSettings(current: StoredSettings, input: SettingsInput, clear: SecretField[] = [], encrypt: (s: string) => string = encryptSecret): StoredSettings {
  const next: StoredSettings = { ...current };
  for (const [k, v] of Object.entries(input) as [keyof StoredSettings, unknown][]) {
    if (v === undefined) continue;
    if ((SECRET_FIELDS as readonly string[]).includes(k)) {
      const text = String(v).trim();
      if (text) (next as Record<string, unknown>)[k] = encrypt(text);
    } else (next as Record<string, unknown>)[k] = typeof v === "string" ? v.trim() : v;
  }
  for (const k of clear) next[k] = "";
  return StoredSettings.parse(next);
}

export async function saveSettings(input: SettingsInput, clear: SecretField[] = []): Promise<StoredSettings> {
  const next = mergeSettings(await loadStored(), input, clear);
  const value = JSON.stringify(next);
  await prisma.appState.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value }, update: { value } });
  return next;
}

// ---------- effective configuration ----------

const enc = encodeURIComponent;

/** Pure: stored settings as the environment variables the rest of the app reads. */
export function settingsToConfig(s: StoredSettings, decrypt: (v: string) => string | null = decryptSecret): Config {
  const secret = (v: string) => (v ? (decrypt(v) ?? "") : "");
  const out: Config = {};
  const smtpPass = secret(s.smtpPassword);
  if (s.smtpHost && s.smtpUser && smtpPass) {
    const p = s.smtpPort ?? 465;
    out.SMTP_URL = `${p === 465 ? "smtps" : "smtp"}://${enc(s.smtpUser)}:${enc(smtpPass)}@${s.smtpHost}:${p}`;
  }
  if (s.smtpFrom) out.SMTP_FROM = s.smtpFrom;
  const imapPass = secret(s.imapPassword);
  if (s.imapHost && s.imapUser && imapPass) {
    const p = s.imapPort ?? 993;
    out.IMAP_URL = `${p === 143 ? "imap" : "imaps"}://${enc(s.imapUser)}:${enc(imapPass)}@${s.imapHost}:${p}`;
  }
  if (s.imapFolder) out.IMAP_FOLDER = s.imapFolder;
  if (s.imapLookbackDays) out.IMAP_LOOKBACK_DAYS = String(s.imapLookbackDays);
  if (s.notifyEmail) out.NOTIFY_EMAIL = s.notifyEmail;
  if (s.notify === "off") out.NOTIFY = "off";
  if (s.appUrl) out.APP_URL = s.appUrl;
  if (s.ingestCron) out.INGEST_CRON = s.ingestCron;
  if (s.backupCron) out.BACKUP_CRON = s.backupCron;
  if (s.backupKeep) out.BACKUP_KEEP = String(s.backupKeep);
  const apiKey = secret(s.anthropicApiKey);
  if (s.aiExtraction) out.AI_EXTRACTION = "1";
  if (apiKey) out.ANTHROPIC_API_KEY = apiKey;
  if (s.aiModel) out.AI_MODEL = s.aiModel;
  return out;
}

/** Environment variables that are set on the server and so override the app's settings. */
export function envOverrides(env: Record<string, string | undefined> = process.env): Config {
  const out: Config = {};
  for (const k of ENV_KEYS) if (env[k]) out[k] = env[k];
  return out;
}

/** What the app actually uses: settings made in the app, with server environment variables on top. */
export async function config(): Promise<Config> {
  return { ...settingsToConfig(await loadStored()), ...envOverrides() };
}

// ---------- browser view ----------

export interface SettingsView {
  values: Omit<StoredSettings, SecretField>;
  /** Which secrets are saved (never their values). */
  saved: Record<SecretField, boolean>;
  /** Saved secrets that can no longer be read (settings key lost or changed). */
  unreadable: SecretField[];
  /** Environment variables set on the server, which win over these settings. */
  env: EnvKey[];
}

export async function settingsView(): Promise<SettingsView> {
  const s = await loadStored();
  const { smtpPassword, imapPassword, anthropicApiKey, ...values } = s;
  const secrets = { smtpPassword, imapPassword, anthropicApiKey };
  const unreadable = SECRET_FIELDS.filter((k) => secrets[k] && decryptSecret(secrets[k]) === null);
  return {
    values,
    saved: { smtpPassword: !!smtpPassword, imapPassword: !!imapPassword, anthropicApiKey: !!anthropicApiKey },
    unreadable,
    env: Object.keys(envOverrides()) as EnvKey[],
  };
}
