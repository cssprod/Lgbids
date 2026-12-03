import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import path from "node:path";
import { parseLocalDate } from "../dates";
import type { RawTender } from "../types";

/**
 * BC Bid and Bonfire do not allow automated reading of their sites (browser
 * check / robots.txt), so their notices arrive the way they intend: as alert
 * e-mails. Save or forward those alerts as .eml files into ALERTS_DIR
 * (default ./alerts-inbox); each run reads new files, then moves them to
 * ./alerts-inbox/processed. Links in the e-mails are never opened.
 */

export const ALERTS_DIR = process.env.ALERTS_DIR ?? path.join(process.cwd(), "alerts-inbox");

export interface AlertItem extends RawTender {
  portal: "bcbid" | "bonfire" | "other";
}

interface Part {
  headers: Record<string, string>;
  body: string;
}

function splitHeaders(raw: string): Part {
  const idx = raw.search(/\r?\n\r?\n/);
  const head = idx >= 0 ? raw.slice(0, idx) : raw;
  const body = idx >= 0 ? raw.slice(idx).replace(/^\r?\n\r?\n/, "") : "";
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { headers, body };
}

function decode(part: Part): string {
  const enc = (part.headers["content-transfer-encoding"] ?? "").toLowerCase();
  if (enc === "base64") return Buffer.from(part.body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (enc === "quoted-printable") {
    const bytes = part.body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(bytes, "latin1").toString("utf8");
  }
  return part.body;
}

/** Returns the best readable body of a MIME message: HTML as text, else plain text. */
function bodyText(part: Part): { html: string; text: string } {
  const type = part.headers["content-type"] ?? "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (/multipart\//i.test(type) && boundary) {
    let html = "";
    let text = "";
    for (const chunk of part.body.split(`--${boundary}`).slice(1)) {
      if (chunk.startsWith("--")) break;
      const sub = bodyText(splitHeaders(chunk.replace(/^\r?\n/, "")));
      html ||= sub.html;
      text ||= sub.text;
    }
    return { html, text };
  }
  const decoded = decode(part);
  return /text\/html/i.test(type) ? { html: decoded, text: "" } : { html: "", text: decoded };
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function labelled(block: string, label: RegExp): string | null {
  const m = new RegExp(`(?:${label.source})\\s*[:\\-]\\s*([^\\n|]{2,120})`, "i").exec(block);
  return m ? clean(m[1]) : null;
}

function noticeFromBlock(block: string, title: string, portal: AlertItem["portal"], fallbackBuyer: string, link?: string): AlertItem | null {
  if (title.length < 10) return null;
  const ref = labelled(block, /opportunity id|reference(?: number| no\.?)?|solicitation (?:number|no\.?)|project (?:id|number)/) ?? undefined;
  const buyer = labelled(block, /organi[sz]ation|issued by|buyer|owner|agency|ministry/) ?? fallbackBuyer;
  const closingText = labelled(block, /closing (?:date|time)|closes|due date|deadline/);
  const closing = closingText ? parseLocalDate(closingText) : parseLocalDate(block);
  return {
    externalId: createHash("sha1").update(`${portal}:${ref ?? title}`).digest("hex").slice(0, 16),
    title,
    buyer,
    referenceNo: ref,
    url: link,
    description: clean(block).slice(0, 1500),
    closingAt: closing?.date ?? null,
    portal,
  };
}

export function parseAlertEmail(raw: string): AlertItem[] {
  const msg = splitHeaders(raw);
  const from = (msg.headers.from ?? "").toLowerCase();
  const subject = msg.headers.subject ?? "";
  const { html, text } = bodyText(msg);
  const portal: AlertItem["portal"] = /bcbid|bc bid/.test(from + subject.toLowerCase()) ? "bcbid" : /bonfire/.test(from + subject.toLowerCase()) ? "bonfire" : "other";
  const fallbackBuyer = portal === "bcbid" ? "BC Bid notice" : portal === "bonfire" ? (/^(.+?) (?:via|on) bonfire/i.exec(msg.headers.from ?? "")?.[1] ?? "Bonfire notice") : "Alert e-mail";
  const items: AlertItem[] = [];
  if (html) {
    const $ = cheerio.load(html);
    $("a[href]").each((_, el) => {
      const a = $(el);
      const title = clean(a.text());
      if (title.length < 10 || /unsubscribe|view (?:in|online)|log ?in|preferences|privacy|click here/i.test(title)) return;
      // Keep line breaks between labelled fields ("Organization: ...<br>Closing Date: ...").
      const blockHtml = $.html(a.closest("tr, li, table, div, p")).replace(/<br\s*\/?>|<\/(?:p|div|tr|li|td|th)>/gi, "\n");
      const block = cheerio.load(blockHtml).text();
      const item = noticeFromBlock(block, title, portal, fallbackBuyer, a.attr("href"));
      if (item) items.push(item);
    });
  } else {
    for (const block of text.split(/\n\s*\n/)) {
      const lines = block.split("\n").map(clean).filter(Boolean);
      const title = labelled(block, /title|opportunity|project/) ?? lines.find((l) => l.length > 15 && !l.includes(":")) ?? "";
      if (!parseLocalDate(block)) continue;
      const item = noticeFromBlock(block, title, portal, fallbackBuyer);
      if (item) items.push(item);
    }
  }
  return [...new Map(items.map((i) => [i.externalId, i])).values()];
}

/** Reads every new .eml in the inbox and moves it to processed/. */
export async function readAlertInbox(): Promise<{ items: AlertItem[]; files: number; errors: string[] }> {
  const processed = path.join(/*turbopackIgnore: true*/ ALERTS_DIR, "processed");
  await mkdir(/*turbopackIgnore: true*/ processed, { recursive: true });
  const files = (await readdir(/*turbopackIgnore: true*/ ALERTS_DIR)).filter((f) => f.toLowerCase().endsWith(".eml"));
  const items: AlertItem[] = [];
  const errors: string[] = [];
  for (const file of files) {
    try {
      const from = path.join(/*turbopackIgnore: true*/ ALERTS_DIR, file);
      items.push(...parseAlertEmail(await readFile(from, "utf8")));
      await rename(from, path.join(/*turbopackIgnore: true*/ processed, file));
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { items, files: files.length, errors };
}
