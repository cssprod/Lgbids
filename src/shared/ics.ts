import './zodConfig.js';
import { z } from 'zod';
import type { Opportunity } from './schemas.js';

/**
 * Standards-compliant RFC 5545 (.ics) calendar builder & calendar event schema.
 * Runs identically in Node.js and the browser (zero Node-only dependencies).
 */

export const CALENDAR_EVENT_KINDS = ['closing', 'site_meeting', 'questions_deadline', 'follow_up', 'other'] as const;
export type CalendarEventKind = (typeof CALENDAR_EVENT_KINDS)[number];

export const CALENDAR_EVENT_KIND_LABELS: Record<CalendarEventKind, string> = {
  closing: 'Closing date',
  site_meeting: 'Site meeting',
  questions_deadline: 'Questions deadline',
  follow_up: 'Follow-up',
  other: 'Other',
};

export interface CalendarEventRecord {
  id: number;
  /** Hanzo Base record id when synced to cloud. */
  baseId?: string;
  opportunityId: number | null;
  opportunityTitle?: string;
  title: string;
  kind: CalendarEventKind;
  startsAt: string;
  location: string;
  notes: string;
  completed: boolean;
}

export const calendarEventInputSchema = z.object({
  opportunityId: z.number().int().positive().nullable().default(null),
  title: z.string().trim().min(1, 'Enter an event title.').max(240),
  kind: z.enum(CALENDAR_EVENT_KINDS).default('site_meeting'),
  startsAt: z
    .string()
    .trim()
    .min(8, 'Choose a date and time for this event.')
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid date and time.'),
  location: z.string().trim().max(300).default(''),
  notes: z.string().trim().max(2000).default(''),
  completed: z.boolean().default(false),
});
export type CalendarEventInput = z.infer<typeof calendarEventInputSchema>;

export const calendarEventPatchSchema = calendarEventInputSchema.partial();
export type CalendarEventPatch = z.infer<typeof calendarEventPatchSchema>;

const utf8 = new TextEncoder();

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function icsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 UTF-8 octets without splitting a multi-byte character (RFC 5545 §3.1). */
export function icsFold(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = utf8.encode(char).length;
    // Continuation lines begin with a single space, which counts toward 75 octets.
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

function utcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** Local YYYYMMDD for an instant in an IANA zone, plus next calendar day. */
function localDateBounds(date: Date, zone: string): { start: string; end: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? date.getUTCDate());
  const pad = (n: number) => String(n).padStart(2, '0');
  const start = `${year}${pad(month)}${pad(day)}`;
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`;
  return { start, end };
}

export interface BuildIcsOptions {
  opportunities?: readonly Opportunity[];
  events?: readonly CalendarEventRecord[];
  now?: Date;
  zone?: string;
  calName?: string;
  /** Include completed tracked events (default false so exported calendars stay focused). */
  includeCompleted?: boolean;
}

/**
 * Build an RFC 5545 VCALENDAR containing opportunity closing dates and tracked
 * calendar events (site meetings, questions deadlines, follow-ups).
 */
export function buildIcsCalendar(opts: BuildIcsOptions): string {
  const now = opts.now ?? new Date();
  const zone = opts.zone ?? 'America/Vancouver';
  const calName = opts.calName ?? 'Bid closing dates';
  const includeCompleted = opts.includeCompleted ?? false;
  const stamp = utcStamp(now);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lgbids//Bid closing dates//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(calName)}`,
  ];

  const seenUids = new Set<string>();

  for (const opp of opts.opportunities ?? []) {
    if (!opp.closesAt) continue;
    const closes = new Date(opp.closesAt);
    if (Number.isNaN(closes.getTime())) continue;
    const uid = `opportunity-${opp.id}@lgbids`;
    if (seenUids.has(uid)) continue;
    seenUids.add(uid);

    lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`);
    if (opp.closesAtPrecision === 'date') {
      const { start, end } = localDateBounds(closes, zone);
      lines.push(`DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`);
    } else {
      lines.push(`DTSTART:${utcStamp(closes)}`, `DTEND:${utcStamp(new Date(closes.getTime() + 30 * 60_000))}`);
    }
    const details = [
      opp.organization && `Buyer: ${opp.organization}`,
      opp.referenceNumber && `Reference: ${opp.referenceNumber}`,
      opp.closesAtRaw && `Closing as stated: ${opp.closesAtRaw}`,
      opp.url,
    ].filter(Boolean);
    lines.push(`SUMMARY:${icsEscape(`Bid closes: ${opp.title}`)}`, `DESCRIPTION:${icsEscape(details.join('\n'))}`);
    if (opp.location) lines.push(`LOCATION:${icsEscape(opp.location)}`);
    if (/^https?:\/\//i.test(opp.url)) lines.push(`URL:${opp.url}`);
    lines.push('END:VEVENT');
  }

  for (const evt of opts.events ?? []) {
    if (evt.completed && !includeCompleted) continue;
    const start = new Date(evt.startsAt);
    if (Number.isNaN(start.getTime())) continue;
    const uid = evt.baseId ? `cal-event-${evt.baseId}@lgbids` : `cal-event-${evt.id}@lgbids`;
    if (seenUids.has(uid)) continue;
    seenUids.add(uid);

    const durationMinutes = evt.kind === 'site_meeting' ? 60 : 30;
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    const kindPrefix = evt.kind === 'closing' ? 'Bid closes' : CALENDAR_EVENT_KIND_LABELS[evt.kind];
    const summary = evt.title.toLowerCase().startsWith(kindPrefix.toLowerCase()) ? evt.title : `${kindPrefix}: ${evt.title}`;
    const descParts = [
      evt.opportunityTitle && `Bid: ${evt.opportunityTitle}`,
      evt.notes,
      evt.completed && 'Status: Completed',
    ].filter(Boolean);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(start)}`,
      `DTEND:${utcStamp(end)}`,
      `SUMMARY:${icsEscape(summary)}`,
    );
    if (descParts.length > 0) lines.push(`DESCRIPTION:${icsEscape(descParts.join('\n'))}`);
    if (evt.location) lines.push(`LOCATION:${icsEscape(evt.location)}`);
    lines.push(`STATUS:${evt.completed ? 'COMPLETED' : 'CONFIRMED'}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(icsFold).join('\r\n')}\r\n`;
}
