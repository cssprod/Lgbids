import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sectionInput } from "@/lib/connections";
import { decryptSecret, encryptSecret, envOverrides, mergeSettings, settingsToConfig, StoredSettings } from "@/lib/settings";

const KEY = randomBytes(32);
const enc = (s: string) => encryptSecret(s, KEY);
const dec = (s: string) => decryptSecret(s, KEY);
const empty = () => StoredSettings.parse({});
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe("settings store", () => {
  it("encrypts secrets so the stored text never contains them, and reads them back", () => {
    const stored = enc("abcd efgh ijkl mnop");
    expect(stored).not.toContain("abcd");
    expect(dec(stored)).toBe("abcd efgh ijkl mnop");
    expect(decryptSecret(stored, randomBytes(32))).toBeNull(); // another key cannot read it
  });

  it("keeps a saved password when the field is left blank, and clears it on request", () => {
    const first = mergeSettings(empty(), { imapHost: "imap.gmail.com", imapUser: "bids@co.example", imapPassword: "app-pass" }, [], enc);
    const kept = mergeSettings(first, { imapUser: "bids@co.example", imapPassword: "" }, [], enc);
    expect(dec(kept.imapPassword)).toBe("app-pass");
    const cleared = mergeSettings(kept, {}, ["imapPassword"], enc);
    expect(cleared.imapPassword).toBe("");
  });

  it("turns the settings into the addresses the mail code uses, encoding the password", () => {
    const s = mergeSettings(empty(), { smtpHost: "smtp.gmail.com", smtpPort: 465, smtpUser: "bids@co.example", smtpPassword: "p@ss word", imapHost: "imap.gmail.com", imapUser: "bids@co.example", imapPassword: "x/y", imapFolder: "Bids", aiExtraction: true, anthropicApiKey: "sk-test" }, [], enc);
    const cfg = settingsToConfig(s, dec);
    expect(cfg.SMTP_URL).toBe("smtps://bids%40co.example:p%40ss%20word@smtp.gmail.com:465");
    expect(cfg.IMAP_URL).toBe("imaps://bids%40co.example:x%2Fy@imap.gmail.com:993");
    expect(cfg.IMAP_FOLDER).toBe("Bids");
    expect(cfg.AI_EXTRACTION).toBe("1");
    expect(cfg.ANTHROPIC_API_KEY).toBe("sk-test");
    expect(settingsToConfig(mergeSettings(empty(), { smtpHost: "mail.co.example", smtpPort: 587, smtpUser: "u", smtpPassword: "p" }, [], enc), dec).SMTP_URL).toBe("smtp://u:p@mail.co.example:587");
  });

  it("leaves a connection out until it has a server, user and password", () => {
    expect(settingsToConfig(mergeSettings(empty(), { imapHost: "imap.gmail.com", imapUser: "u" }, [], enc), dec).IMAP_URL).toBeUndefined();
  });

  it("lets server environment variables win, ignoring empty ones", () => {
    expect(envOverrides({ SMTP_URL: "smtps://a:b@h:465", IMAP_URL: "", PATH: "/bin" })).toEqual({ SMTP_URL: "smtps://a:b@h:465" });
  });
});

describe("connection forms", () => {
  it("fills in the server for a known provider", () => {
    expect(sectionInput("mailbox", form({ imapProvider: "gmail", imapUser: "u@co.example", imapPassword: "p" }))).toMatchObject({ imapHost: "imap.gmail.com", imapPort: 993, imapUser: "u@co.example" });
    expect(sectionInput("sending", form({ smtpProvider: "other", smtpHost: "mail.co.example", smtpPort: "587", smtpUser: "u" }))).toMatchObject({ smtpHost: "mail.co.example", smtpPort: 587 });
  });

  it("rejects a server name that is not one", () => {
    expect(() => sectionInput("mailbox", form({ imapProvider: "other", imapHost: "not a host", imapUser: "u" }))).toThrow(/mail server/);
  });

  it("turns schedule choices into cron expressions and checks custom ones", () => {
    expect(sectionInput("schedule", form({ checkPreset: "0 7 * * *", backupTime: "03:15", backupKeep: "30" }))).toEqual({ ingestCron: "0 7 * * *", backupCron: "15 3 * * *", backupKeep: 30 });
    expect(sectionInput("schedule", form({ checkPreset: "custom", customCron: "0 8 * * 1-5", backupTime: "off" }))).toMatchObject({ ingestCron: "0 8 * * 1-5", backupCron: "off" });
    expect(() => sectionInput("schedule", form({ checkPreset: "custom", customCron: "every day" }))).toThrow(/not a valid schedule/);
  });

  it("checks the notice address and app link", () => {
    expect(sectionInput("notices", form({ notify: "on", notifyEmail: "me@co.example", appUrl: "http://127.0.0.1:3000/" }))).toEqual({ notify: "on", notifyEmail: "me@co.example", appUrl: "http://127.0.0.1:3000" });
    expect(sectionInput("notices", form({})).notify).toBe("off");
    expect(() => sectionInput("notices", form({ notifyEmail: "nope" }))).toThrow(/not an e-mail/);
  });
});
