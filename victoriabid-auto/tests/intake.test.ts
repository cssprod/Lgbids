import { describe, expect, it } from "vitest";
import { collectAlerts } from "@/lib/connectors/intake";
import { mailboxConfig, type AlertMailbox, type MailboxPosition } from "@/lib/connectors/mailbox";

const NOW = new Date("2026-06-01T17:00:00Z");
const alert = (title: string, ref: string) =>
  [
    "From: BC Bid <noreply@bcbid.gov.bc.ca>",
    "Subject: New opportunities",
    "Content-Type: text/html; charset=utf-8",
    "",
    `<table><tr><td><a href="https://bcbid.gov.bc.ca/x">${title}</a><br>Organization: Island Health<br>Opportunity ID: ${ref}<br>Closing Date: July 15, 2026 2:00 PM</td></tr></table>`,
  ].join("\r\n");

const emptyFolder = async () => ({ items: [], files: 0, errors: [] });

function fakeMailbox(messages: { uid: number; raw: string }[], uidValidity = "7"): AlertMailbox & { seen: (MailboxPosition | null)[] } {
  const seen: (MailboxPosition | null)[] = [];
  return {
    seen,
    async fetchNew(since) {
      seen.push(since);
      const from = since && since.uidValidity === uidValidity ? since.lastUid : 0;
      const fresh = messages.filter((m) => m.uid > from);
      return { messages: fresh.map((m) => ({ id: `imap:${m.uid}`, raw: m.raw })), position: { uidValidity, lastUid: Math.max(from, ...messages.map((m) => m.uid)) } };
    },
    async test() {
      return { count: messages.length };
    },
  };
}

describe("alert mailbox intake", () => {
  it("reads new alerts from the mailbox and returns the position to save", async () => {
    const box = fakeMailbox([{ uid: 10, raw: alert("Campus Grounds Maintenance — Royal Jubilee", "IH-2026-11") }]);
    const res = await collectAlerts({ readFolder: emptyFolder, mailbox: box, position: null, now: NOW });
    expect(res.items.map((i) => i.referenceNo)).toEqual(["IH-2026-11"]);
    expect(res.position).toEqual({ uidValidity: "7", lastUid: 10 });
    expect(res.errors).toEqual([]);

    const again = await collectAlerts({ readFolder: emptyFolder, mailbox: box, position: res.position, now: NOW });
    expect(again.items).toEqual([]);
    expect(box.seen[1]).toEqual({ uidValidity: "7", lastUid: 10 });
  });

  it("keeps folder notices when the mailbox fails, and keeps the old position", async () => {
    const broken: AlertMailbox = {
      async fetchNew() { throw new Error("The mail server could not be reached. Check the address and port."); },
      async test() { throw new Error("unreachable"); },
    };
    const folder = async () => ({ items: (await import("@/lib/connectors/alerts")).parseAlertEmail(alert("Boulevard Mowing — Victoria General", "IH-2026-12")), files: 1, errors: [] });
    const old = { uidValidity: "7", lastUid: 4 };
    const res = await collectAlerts({ readFolder: folder, mailbox: broken, position: old, now: NOW });
    expect(res.items).toHaveLength(1);
    expect(res.position).toEqual(old);
    expect(res.errors[0]).toMatch(/^Mailbox: The mail server could not be reached/);
  });

  it("does not count the same notice twice when it is in both places", async () => {
    const raw = alert("Campus Grounds Maintenance — Royal Jubilee", "IH-2026-11");
    const { parseAlertEmail } = await import("@/lib/connectors/alerts");
    const res = await collectAlerts({ readFolder: async () => ({ items: parseAlertEmail(raw), files: 1, errors: [] }), mailbox: fakeMailbox([{ uid: 3, raw }]), now: NOW });
    expect(res.items).toHaveLength(1);
    expect(res.emails).toBe(2);
  });

  it("reads IMAP_URL without exposing a malformed address", () => {
    const c = mailboxConfig({ IMAP_URL: "imaps://bids%40grounds.example:abcd%20efgh@imap.gmail.com", IMAP_FOLDER: "Bid alerts" });
    expect(c).toMatchObject({ host: "imap.gmail.com", port: 993, secure: true, user: "bids@grounds.example", pass: "abcd efgh", folder: "Bid alerts", lookbackDays: 14 });
    expect(mailboxConfig({})).toBeNull();
    expect(() => mailboxConfig({ IMAP_URL: "https://example.com" })).toThrow(/imaps:\/\//);
  });
});

describe("password lock", async () => {
  const { passwordMatches, safeNext, sessionToken, validSession } = await import("@/lib/auth");
  it("accepts only the right password and a matching session", () => {
    expect(passwordMatches("hedge-trimmer", "hedge-trimmer")).toBe(true);
    expect(passwordMatches("hedge", "hedge-trimmer")).toBe(false);
    expect(passwordMatches("", "")).toBe(false);
    expect(validSession(sessionToken("a"), "a")).toBe(true);
    expect(validSession(sessionToken("a"), "b")).toBe(false);
    expect(validSession(undefined, "a")).toBe(false);
  });
  it("only redirects to paths on this site after sign-in", () => {
    expect(safeNext("/bids/abc?x=1")).toBe("/bids/abc?x=1");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
