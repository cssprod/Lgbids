import { ImapFlow } from "imapflow";

/**
 * Read-only access to the mailbox that receives BC Bid / Bonfire / CivicInfo
 * alert e-mails, so nobody has to save .eml files by hand.
 *
 * The folder is opened read-only (IMAP EXAMINE): nothing is marked as read,
 * moved or deleted. Only messages whose From line mentions an alert sender are
 * fetched, so the rest of the mailbox is never downloaded. Links inside the
 * alerts are never opened.
 *
 * Set IMAP_URL, e.g. imaps://you%40gmail.com:app-password@imap.gmail.com:993
 * (Gmail needs an app password). IMAP_FOLDER picks a folder or Gmail label.
 */

/** Words that appear in the From line of the alert e-mails we read. */
export const ALERT_SENDERS = ["bcbid", "bonfire", "euna", "civicinfo", "canadabuys", "merx"];

export interface MailboxPosition {
  uidValidity: string;
  lastUid: number;
}

export interface MailboxConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  folder: string;
  lookbackDays: number;
  /** Most messages read in one run; the rest wait for the next run. */
  max: number;
}

export interface AlertMailbox {
  /** Alert e-mails after `since` (or from the last `lookbackDays` on first use), oldest first. */
  fetchNew(since: MailboxPosition | null, now: Date): Promise<{ messages: { id: string; raw: string }[]; position: MailboxPosition | null }>;
  /** Signs in, opens the folder and counts recent alert e-mails. */
  test(now: Date): Promise<{ count: number }>;
}

export function mailboxConfig(env: Record<string, string | undefined> = process.env): MailboxConfig | null {
  if (!env.IMAP_URL) return null;
  let url: URL;
  try {
    url = new URL(env.IMAP_URL);
  } catch {
    throw new Error("IMAP_URL is not a valid address. Expected imaps://user:password@host:993");
  }
  if (url.protocol !== "imaps:" && url.protocol !== "imap:") throw new Error("IMAP_URL must start with imaps:// (or imap:// for a server without TLS).");
  const secure = url.protocol === "imaps:";
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : secure ? 993 : 143,
    secure,
    user: decodeURIComponent(url.username),
    pass: decodeURIComponent(url.password),
    folder: env.IMAP_FOLDER || "INBOX",
    lookbackDays: Math.max(1, Number(env.IMAP_LOOKBACK_DAYS) || 14),
    max: 200,
  };
}

const TIMEOUT_MS = 60_000;

function friendlyError(err: unknown, folder: string): Error {
  const e = err as { authenticationFailed?: boolean; code?: string; responseText?: string; message?: string; mailboxMissing?: boolean };
  if (e?.authenticationFailed) return new Error("The mail server did not accept the user name and password. For Gmail, use an app password, not your normal password.");
  if (e?.code === "ENOTFOUND" || e?.code === "EAI_AGAIN") return new Error("The mail server address could not be found.");
  if (e?.code === "ECONNREFUSED" || e?.code === "ETIMEDOUT" || e?.code === "ECONNRESET") return new Error("The mail server could not be reached. Check the address and port.");
  if (e?.mailboxMissing || /nonexistent|not exist|unknown mailbox|no such mailbox/i.test(`${e?.responseText ?? ""} ${e?.message ?? ""}`)) {
    return new Error(`The folder "${folder}" was not found in this mailbox. For a Gmail label, use the label's name.`);
  }
  return new Error(`The mail server answered with an error: ${e?.responseText || e?.message || "unknown error"}.`);
}

export function createImapMailbox(config: MailboxConfig): AlertMailbox {
  async function withFolder<T>(fn: (client: ImapFlow, uidValidity: string) => Promise<T>): Promise<T> {
    const client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.pass },
      logger: false,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
    try {
      await client.connect();
      const box = await client.mailboxOpen(config.folder, { readOnly: true });
      return await fn(client, String(box.uidValidity));
    } catch (err) {
      throw friendlyError(err, config.folder);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  const fromAlertSender = (extra: Record<string, unknown>) => ({ ...extra, or: ALERT_SENDERS.map((from) => ({ from })) });
  const lookback = (now: Date) => new Date(now.getTime() - config.lookbackDays * 86_400_000);

  return {
    async fetchNew(since, now) {
      return withFolder(async (client, uidValidity) => {
        // A changed UIDVALIDITY means the server renumbered the folder: start again from the look-back window.
        const resume = since && since.uidValidity === uidValidity ? since.lastUid : null;
        const query = resume !== null ? fromAlertSender({ uid: `${resume + 1}:*` }) : fromAlertSender({ since: lookback(now) });
        const found = ((await client.search(query, { uid: true })) || []) as number[];
        // "N:*" always matches the newest message, even when it is older than N.
        const uids = found.filter((uid) => resume === null || uid > resume).sort((a, b) => a - b).slice(0, config.max);
        const messages: { id: string; raw: string }[] = [];
        if (uids.length > 0) {
          for await (const msg of client.fetch(uids, { source: true, uid: true }, { uid: true })) {
            if (msg.source) messages.push({ id: `imap:${msg.uid}`, raw: msg.source.toString("utf8") });
          }
        }
        const lastUid = uids.length > 0 ? uids[uids.length - 1] : (resume ?? Math.max(0, ...found));
        return { messages, position: { uidValidity, lastUid } };
      });
    },

    async test(now) {
      return withFolder(async (client) => {
        const found = ((await client.search(fromAlertSender({ since: lookback(now) }), { uid: true })) || []) as number[];
        return { count: found.length };
      });
    },
  };
}
