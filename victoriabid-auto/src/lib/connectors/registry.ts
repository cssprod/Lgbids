import { sampleConnector } from "./sample";
import type { Connector } from "./types";
import { htmlListConnector, rssConnector } from "./web";

export interface DefaultSource {
  key: string;
  name: string;
  kind: "sample" | "rss" | "html" | "alerts";
  url: string;
  buyers: string[];
  enabled: boolean;
  notes: string;
}

/**
 * Built-in sources. Live checks (Nov 2026): the Saanich RSS feed and the
 * Esquimalt page are readable; CivicInfo BC answers with a Cloudflare bot
 * check and BC Bid / Bonfire ask automated readers to stay out, so those
 * notices come in through the portals' own alert e-mails instead.
 */
export const DEFAULT_SOURCES: DefaultSource[] = [
  { key: "sample", name: "Sample tenders (demo data)", kind: "sample", url: "", buyers: [], enabled: true, notes: "Invented notices from real Greater Victoria buyers so you can see the full workflow. Turn off when your live sources are set up." },
  { key: "saanich-rss", name: "District of Saanich — tenders feed", kind: "rss", url: "https://www.saanich.ca/EN/main/business/selling-to-saanich/bid-opportunities/data/tenders.rss", buyers: ["District of Saanich"], enabled: true, notes: "Saanich's public RSS feed of bid opportunities." },
  { key: "esquimalt", name: "Township of Esquimalt — bids & tenders", kind: "html", url: "https://www.esquimalt.ca/business-development/bids-tenders", buyers: ["Township of Esquimalt"], enabled: true, notes: "Esquimalt's own bids page." },
  { key: "oak-bay", name: "District of Oak Bay — tenders", kind: "html", url: "https://www.oakbay.ca/municipal-hall/tenders-grants/tenders", buyers: ["District of Oak Bay"], enabled: false, notes: "Not yet checked against the live page. Oak Bay usually posts on BC Bid, so BC Bid alerts cover most of its notices." },
  { key: "civicinfo", name: "CivicInfo BC — bids (Greater Victoria, Langford, Colwood...)", kind: "html", url: "https://www.civicinfo.bc.ca/bids", buyers: [], enabled: false, notes: "CivicInfo answers automated readers with a Cloudflare check, so it is off. Subscribe to CivicInfo's e-mail bid notices and save them to the alerts inbox instead." },
  { key: "bcbid-alerts", name: "BC Bid — alert e-mails", kind: "alerts", url: "bcbid", buyers: [], enabled: true, notes: "Save BC Bid opportunity notification e-mails (.eml) in the alerts-inbox folder. BC Bid's site has a browser check and is never read directly." },
  { key: "bonfire-alerts", name: "Bonfire portals — alert e-mails (Victoria, Saanich, Central & North Saanich)", kind: "alerts", url: "bonfire", buyers: [], enabled: true, notes: "Save Bonfire \"new opportunity\" e-mails (.eml) in the alerts-inbox folder. Bonfire's robots.txt disallows automated reading." },
  { key: "canadabuys-alerts", name: "CanadaBuys — alert e-mails (federal: DND Esquimalt, Parks Canada, PSPC...)", kind: "alerts", url: "canadabuys", buyers: [], enabled: true, notes: "Save or route CanadaBuys tender notification e-mails here. CanadaBuys asks automated readers to stay out, so its site is never read. Closing times without a zone are read as Eastern time." },
  { key: "merx-alerts", name: "MERX — alert e-mails", kind: "alerts", url: "merx", buyers: [], enabled: true, notes: "Save or route MERX opportunity e-mails here. MERX requires a login, so its site is never read." },
  { key: "civicinfo-alerts", name: "CivicInfo BC — alert e-mails (Langford, Colwood, Sooke, View Royal...)", kind: "alerts", url: "civicinfo", buyers: [], enabled: true, notes: "Subscribe to CivicInfo's bid notices; the e-mails are read here. Its website has a Cloudflare check and is never read." },
  { key: "sd61", name: "SD61 Greater Victoria Schools", kind: "alerts", url: "any", buyers: ["School District No. 61", "SD61", "SD 61", "Greater Victoria School District"], enabled: true, notes: "Posts on BC Bid; notices arrive through BC Bid alert e-mails and are filed here." },
  { key: "sd62", name: "SD62 Sooke Schools", kind: "alerts", url: "any", buyers: ["School District No. 62", "SD62", "SD 62", "Sooke School District"], enabled: true, notes: "Posts on BC Bid; filed from BC Bid alert e-mails." },
  { key: "sd63", name: "SD63 Saanich Schools", kind: "alerts", url: "any", buyers: ["School District No. 63", "SD63", "SD 63", "Saanich School District", "Saanich Schools"], enabled: true, notes: "Posts on BC Bid; filed from BC Bid alert e-mails." },
  { key: "uvic", name: "University of Victoria", kind: "alerts", url: "any", buyers: ["University of Victoria", "UVic"], enabled: true, notes: "Posts on its Bonfire portal; filed from Bonfire alert e-mails." },
  { key: "island-health", name: "Island Health", kind: "alerts", url: "any", buyers: ["Island Health", "Vancouver Island Health Authority", "VIHA"], enabled: true, notes: "Posts on BC Bid; filed from BC Bid alert e-mails." },
];

export function connectorFor(kind: string): Connector | null {
  if (kind === "sample") return sampleConnector;
  if (kind === "rss") return rssConnector;
  if (kind === "html") return htmlListConnector;
  return null; // "alerts" sources are fed by the shared inbox reader in the pipeline.
}
