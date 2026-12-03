import { DateTime } from "luxon";
import { ZONE } from "./constants";

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?|noon)?";

/** "December 18, 2026 at 2:00 PM", "Dec. 18 2026 14:00", "18 December 2026", "2026-12-18 14:00", "2026/12/18 14:00". */
const DATE_PATTERNS: RegExp[] = [
  new RegExp(`\\b(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?:[,\\s]+(?:at|@|by|-)?\\s*${TIME})?`, "i"),
  new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\.?,?\\s+(\\d{4})(?:[,\\s]+(?:at|@|by|-)?\\s*${TIME})?`, "i"),
  /\b(\d{4})[-/](\d{2})[-/](\d{2})(?:[T\s]+(\d{1,2}):(\d{2}))?/,
];

function monthIndex(name: string): number {
  return ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

function hour24(h: string | undefined, ampm: string | undefined): number | null {
  if (h === undefined) return null;
  let hour = Number(h);
  const a = (ampm ?? "").toLowerCase().replace(/\./g, "");
  if (a === "noon") return 12;
  if (a === "pm" && hour < 12) hour += 12;
  if (a === "am" && hour === 12) hour = 0;
  return hour > 23 ? null : hour;
}

export interface FoundDate {
  date: Date;
  hasTime: boolean;
  index: number;
}

/** Reads the first date in the text as local time in `zone` (Pacific unless told otherwise). Date-only values become end of day (cautious for deadlines). */
export function parseLocalDate(text: string, endOfDayIfNoTime = true, zone: string = ZONE): FoundDate | null {
  for (const [i, re] of DATE_PATTERNS.entries()) {
    const m = re.exec(text);
    if (!m) continue;
    let y: number, mo: number, d: number, h: number | null, min: number;
    if (i === 0) {
      [mo, d, y] = [monthIndex(m[1]), Number(m[2]), Number(m[3])];
      h = hour24(m[4], m[6]);
      min = Number(m[5] ?? 0);
    } else if (i === 1) {
      [d, mo, y] = [Number(m[1]), monthIndex(m[2]), Number(m[3])];
      h = hour24(m[4], m[6]);
      min = Number(m[5] ?? 0);
    } else {
      [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      h = m[4] !== undefined ? Number(m[4]) : null;
      min = Number(m[5] ?? 0);
    }
    const base = DateTime.fromObject({ year: y, month: mo, day: d }, { zone });
    if (!base.isValid) continue;
    const dt = h === null ? (endOfDayIfNoTime ? base.endOf("day") : base.startOf("day")) : base.set({ hour: h, minute: min });
    return { date: dt.toJSDate(), hasTime: h !== null, index: m.index };
  }
  return null;
}

/** Finds a date that follows one of the labels (within ~160 characters). */
export function dateAfterLabel(text: string, label: RegExp): FoundDate | null {
  const re = new RegExp(label.source, label.flags.includes("g") ? label.flags : label.flags + "g");
  for (const m of text.matchAll(re)) {
    const window = text.slice(m.index! + m[0].length, m.index! + m[0].length + 160);
    const found = parseLocalDate(window);
    if (found) return found;
  }
  return null;
}

export function formatLocal(date: Date | string | null | undefined, withTime = true): string {
  if (!date) return "Not stated";
  const dt = DateTime.fromJSDate(typeof date === "string" ? new Date(date) : date).setZone(ZONE);
  return dt.toFormat(withTime ? "ccc, LLL d, yyyy 'at' h:mm a" : "LLLL d, yyyy");
}

export function hoursUntil(date: Date | null | undefined, now = new Date()): number | null {
  if (!date) return null;
  return (date.getTime() - now.getTime()) / 3_600_000;
}
