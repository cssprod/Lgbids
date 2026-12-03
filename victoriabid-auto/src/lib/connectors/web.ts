import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { parseLocalDate } from "../dates";
import type { RawTender } from "../types";
import { BlockedError, politeGet } from "./http";
import type { Connector, ConnectorResult } from "./types";

const idOf = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function failure(error: unknown): ConnectorResult {
  if (error instanceof BlockedError) return { items: [], status: "blocked", message: error.message };
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : "";
  const message = error instanceof Error ? (error.message === "fetch failed" ? `Could not connect to the site${cause ? ` (${cause})` : ""}. Check the network and try again.` : error.message) : String(error);
  return { items: [], status: "error", message };
}

/** RSS 2.0 / Atom feed of bid notices (Saanich publishes one). */
export const rssConnector: Connector = async (source) => {
  try {
    const xml = await politeGet(source.url);
    const $ = cheerio.load(xml, { xml: true });
    const items: RawTender[] = [];
    $("item, entry").each((_, el) => {
      const e = $(el);
      const title = clean(e.find("title").first().text());
      const link = clean(e.find("link").first().attr("href") ?? e.find("link").first().text());
      const description = clean(cheerio.load(e.find("description, summary, content").first().text()).text());
      const published = e.find("pubDate, published, updated").first().text();
      if (!title) return;
      items.push({
        externalId: idOf(link || title),
        title,
        buyer: source.buyers[0] ?? source.name,
        url: link,
        description,
        publishedAt: published ? new Date(published) : null,
        closingAt: parseLocalDate(description)?.date ?? null,
      });
    });
    return { items, status: items.length ? "ok" : "empty", message: `${items.length} notices in the feed.` };
  } catch (error) {
    return failure(error);
  }
};

/**
 * A municipal "bids & tenders" page: every link whose text reads like a
 * notice title becomes an item; the closing date is read from the text
 * around the link.
 */
export const htmlListConnector: Connector = async (source) => {
  try {
    const html = await politeGet(source.url);
    const $ = cheerio.load(html);
    const base = new URL(source.url);
    const seen = new Set<string>();
    const items: RawTender[] = [];
    $("main a[href], #content a[href], article a[href], table a[href]").each((_, el) => {
      const a = $(el);
      const title = clean(a.text());
      const href = new URL(a.attr("href") ?? "", base).toString();
      if (title.length < 12 || seen.has(href) || href === source.url) return;
      if (!/tender|rfp|rfq|itt|request|quotation|bid|contract|services|maintenance/i.test(title)) return;
      seen.add(href);
      const context = clean(a.closest("tr, li, article, .views-row, p, div").text());
      items.push({
        externalId: idOf(href),
        title,
        buyer: source.buyers[0] ?? source.name,
        url: href,
        description: context.slice(0, 1000),
        closingAt: parseLocalDate(context.replace(title, ""))?.date ?? null,
      });
    });
    return { items, status: items.length ? "ok" : "empty", message: `${items.length} notice links on the page.` };
  } catch (error) {
    return failure(error);
  }
};
