import { describe, expect, it } from "vitest";
import { findAddendumTarget } from "@/lib/addenda";
import { backupsToPrune, databasePath } from "@/lib/backup";
import { addendumOf, alertPortal, alertZone, parseAlertEmail } from "@/lib/connectors/alerts";
import { buildDigest, selectNotices, selectSourceProblems, type NoticeCandidate, type SourceHealth } from "@/lib/notify";

const NOW = new Date("2026-06-01T17:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const eml = (from: string, subject: string, body: string) => [`From: ${from}`, `Subject: ${subject}`, "Content-Type: text/html; charset=utf-8", "", body].join("\r\n");

describe("addendum alerts", () => {
  it("recognises an addendum and the title it amends", () => {
    expect(addendumOf("Addendum No. 2 – Parks Turf and Grounds Maintenance")).toEqual({ number: "2", baseTitle: "Parks Turf and Grounds Maintenance" });
    expect(addendumOf("Parks Turf and Grounds Maintenance - Addendum #3 issued")).toEqual({ number: "3", baseTitle: "Parks Turf and Grounds Maintenance" });
    expect(addendumOf("Parks Turf and Grounds Maintenance", "Addendum 1 has been posted")).toEqual({ number: "1", baseTitle: "Parks Turf and Grounds Maintenance" });
    expect(addendumOf("Parks Turf and Grounds Maintenance")).toBeNull();
  });

  it("gives an addendum alert its own id, so it does not overwrite the original notice", () => {
    const body = (t: string) => `<table><tr><td><a href="https://x.example/1">${t}</a><br>Organization: District of Saanich<br>Opportunity ID: RFP-2027-0412<br>Closing Date: July 15, 2026 2:00 PM</td></tr></table>`;
    const [orig] = parseAlertEmail(eml("Saanich via Bonfire <noreply@gobonfire.com>", "New opportunity", body("Parks Turf and Grounds Maintenance")));
    const [add] = parseAlertEmail(eml("Saanich via Bonfire <noreply@gobonfire.com>", "Addendum issued", body("Addendum No. 1 - Parks Turf and Grounds Maintenance")));
    expect(orig.addendum).toBeNull();
    expect(add.addendum).toEqual({ number: "1", baseTitle: "Parks Turf and Grounds Maintenance" });
    expect(add.externalId).not.toBe(orig.externalId);
  });

  const bids = [
    { id: "a", title: "Parks Turf and Grounds Maintenance — Gordon Head", buyer: "District of Saanich", referenceNo: "RFP-2027-0412" },
    { id: "b", title: "Boulevard Mowing", buyer: "City of Victoria", referenceNo: "ITT-2027-07" },
    { id: "c", title: "Grounds Maintenance Services", buyer: "School District No. 61", referenceNo: "" },
    { id: "d", title: "Grounds Maintenance Services", buyer: "School District No. 63", referenceNo: "" },
  ];
  it("matches by reference number first, then by title, and refuses to guess", () => {
    expect(findAddendumTarget({ referenceNo: "rfp 2027 0412", title: "x", buyer: "", addendum: { number: "1", baseTitle: "x" } }, bids)?.id).toBe("a");
    expect(findAddendumTarget({ referenceNo: undefined, title: "Addendum 2 Boulevard Mowing", buyer: "", addendum: { number: "2", baseTitle: "Boulevard Mowing" } }, bids)?.id).toBe("b");
    expect(findAddendumTarget({ referenceNo: undefined, title: "", buyer: "School District No. 63", addendum: { number: "1", baseTitle: "Grounds Maintenance Services" } }, bids)?.id).toBe("d");
    expect(findAddendumTarget({ referenceNo: undefined, title: "", buyer: "", addendum: { number: "1", baseTitle: "Grounds Maintenance Services" } }, bids)).toBeNull();
    expect(findAddendumTarget({ referenceNo: undefined, title: "", buyer: "", addendum: { number: "1", baseTitle: "Snow Removal" } }, bids)).toBeNull();
  });

  const t = (over: Partial<NoticeCandidate>): NoticeCandidate => ({
    tenderId: "a", title: "Parks Turf", buyer: "District of Saanich", referenceNo: null, closingAt: new Date(NOW.getTime() + 20 * 86_400_000),
    tenderStatus: "drafted", packageStatus: "draft", submission: "none", siteVisit: { at: null, mandatory: false, location: null }, score: 90, ...over,
  });
  it("announces each unacknowledged addendum once, with advice that fits the bid's state", () => {
    const sent = new Set(["a:ready"]);
    expect(selectNotices([t({ alertAddenda: ["2"] })], sent, NOW).map((n) => n.kind)).toEqual(["addendum:2"]);
    expect(selectNotices([t({ alertAddenda: ["2"], acknowledged: ["2"] })], sent, NOW)).toEqual([]);
    expect(selectNotices([t({ alertAddenda: ["2"] })], new Set([...sent, "a:addendum:2"]), NOW)).toEqual([]);
    const late = selectNotices([t({ alertAddenda: ["3"], tenderStatus: "approved", packageStatus: "approved", submission: "submitted" })], sent, NOW);
    expect(buildDigest(late, null).text).toContain("issued after your bid went out");
    const both = selectNotices([t({ alertAddenda: ["1"] })], new Set(), NOW);
    expect(both.map((n) => `${n.kind}${n.silent ? " (silent)" : ""}`)).toEqual(["ready (silent)", "addendum:1"]);
    expect(buildDigest(both, null).subject).toBe("VictoriaBid Auto: 1 addendum issued");
  });
});

describe("source health", () => {
  const src = (over: Partial<SourceHealth>): SourceHealth => ({ key: "saanich-rss", name: "District of Saanich", kind: "rss", enabled: true, failingSince: null, lastMessage: "Could not connect.", ...over });
  it("warns once a source has failed for 6 hours, once per run of failures", () => {
    expect(selectSourceProblems([src({ failingSince: hoursAgo(2) })], new Set(), NOW)).toEqual([]);
    const [p] = selectSourceProblems([src({ failingSince: hoursAgo(7) })], new Set(), NOW);
    expect(p.name).toBe("District of Saanich");
    expect(selectSourceProblems([src({ failingSince: hoursAgo(7) })], new Set([`source:saanich-rss:failing:${hoursAgo(7).getTime()}`]), NOW)).toEqual([]);
    expect(selectSourceProblems([src({ failingSince: hoursAgo(7), enabled: false })], new Set(), NOW)).toEqual([]);
  });
  it("reports all alert sources as one mailbox problem", () => {
    const list = selectSourceProblems([src({ key: "bcbid-alerts", kind: "alerts", failingSince: hoursAgo(8) }), src({ key: "sd61", kind: "alerts", failingSince: hoursAgo(9) })], new Set(), NOW);
    expect(list).toHaveLength(1);
    expect(list[0].since).toEqual(hoursAgo(9));
    const { subject, text } = buildDigest([], null, list);
    expect(subject).toBe("VictoriaBid Auto: 1 source not working");
    expect(text).toContain("SOURCES NOT WORKING");
  });
});

describe("more alert senders", () => {
  it("knows CanadaBuys, MERX and CivicInfo", () => {
    expect(alertPortal("CanadaBuys <noreply@canadabuys.canada.ca> Tender notice")).toBe("canadabuys");
    expect(alertPortal("MERX <alerts@merx.com>")).toBe("merx");
    expect(alertPortal("CivicInfo BC <bids@civicinfo.bc.ca>")).toBe("civicinfo");
  });
  it("reads CanadaBuys times without a zone as Eastern, and a stated zone as given", () => {
    expect(alertZone("Closing date: 2026/07/15 14:00", "canadabuys")).toBe("America/Toronto");
    expect(alertZone("Closing date: 2026/07/15 14:00 PDT", "canadabuys")).toBe("America/Vancouver");
    expect(alertZone("Closing Date: July 15, 2026 2:00 PM", "bcbid")).toBe("America/Vancouver");
    const [item] = parseAlertEmail(eml("CanadaBuys <noreply@canadabuys.canada.ca>", "New tender notices",
      `<ul><li><a href="https://canadabuys.canada.ca/x">Grounds Maintenance, CFB Esquimalt</a><br>Organization: Department of National Defence<br>Solicitation number: W0127-26-GM01<br>Closing date: 2026/07/15 14:00</li></ul>`));
    expect(item.portal).toBe("canadabuys");
    expect(item.closingAt?.toISOString()).toBe("2026-07-15T18:00:00.000Z");
  });
});

describe("backups", () => {
  it("keeps the newest copies and ignores other files", () => {
    const files = ["victoriabid-2026-06-01.db", "victoriabid-2026-05-30.db", "victoriabid-2026-05-31.db", "notes.txt"];
    expect(backupsToPrune(files, 2)).toEqual(["victoriabid-2026-05-30.db"]);
  });
  it("finds the database file from DATABASE_URL", () => {
    expect(databasePath("file:/data/victoriabid.db")).toBe("/data/victoriabid.db");
    expect(databasePath("file:./prisma/dev.db")).toBe(`${process.cwd()}/prisma/dev.db`);
  });
});
