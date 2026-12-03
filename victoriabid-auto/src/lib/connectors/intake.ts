import { parseAlertEmail, readAlertInbox, type AlertItem } from "./alerts";
import { createImapMailbox, mailboxConfig, type AlertMailbox, type MailboxPosition } from "./mailbox";

/**
 * Collects alert notices from both places they can arrive: the alerts-inbox
 * folder (.eml files saved by hand) and, when IMAP_URL is set, the mailbox
 * itself (read-only). A problem with one never stops the other.
 */

export interface AlertIntake {
  items: AlertItem[];
  /** Plain-language lines for the source health message and run log. */
  summary: string;
  errors: string[];
  /** New mailbox position, to be saved once the notices are stored. */
  position: MailboxPosition | null;
  emails: number;
}

export interface IntakeDeps {
  readFolder?: typeof readAlertInbox;
  mailbox?: AlertMailbox | null;
  position?: MailboxPosition | null;
  now?: Date;
}

export function defaultMailbox(): AlertMailbox | null {
  const config = mailboxConfig();
  return config ? createImapMailbox(config) : null;
}

export async function collectAlerts({ readFolder = readAlertInbox, mailbox = defaultMailbox(), position = null, now = new Date() }: IntakeDeps = {}): Promise<AlertIntake> {
  const items: AlertItem[] = [];
  const errors: string[] = [];
  const parts: string[] = [];
  let emails = 0;
  let nextPosition: MailboxPosition | null = position;

  try {
    const folder = await readFolder();
    items.push(...folder.items);
    errors.push(...folder.errors);
    emails += folder.files;
    if (folder.files > 0) parts.push(`${folder.files} e-mail(s) from the inbox folder`);
  } catch (error) {
    errors.push(`Inbox folder: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (mailbox) {
    try {
      const res = await mailbox.fetchNew(position, now);
      for (const m of res.messages) {
        try {
          items.push(...parseAlertEmail(m.raw));
        } catch (error) {
          errors.push(`${m.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      emails += res.messages.length;
      nextPosition = res.position;
      parts.push(`${res.messages.length} new alert e-mail(s) in the mailbox`);
    } catch (error) {
      errors.push(`Mailbox: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const unique = [...new Map(items.map((i) => [i.externalId, i])).values()];
  const summary = emails === 0 && parts.length === 0 ? "No new alert e-mails." : `${parts.join("; ") || "No new alert e-mails"}.`;
  return { items: unique, summary, errors, position: nextPosition, emails };
}
