import { describe, expect, it } from "vitest";
import { buildDigest, selectNotices, type NoticeCandidate } from "@/lib/notify";

const NOW = new Date("2026-06-01T17:00:00Z");
const inHours = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const tender = (over: Partial<NoticeCandidate>): NoticeCandidate => ({
  tenderId: "t1", title: "Boulevard Mowing", buyer: "City of Victoria", referenceNo: "RFP-26-01", closingAt: inHours(24 * 10),
  tenderStatus: "drafted", packageStatus: "draft", submission: "none", siteVisit: { at: null, mandatory: false, location: null }, score: 82, ...over,
});
const kinds = (c: NoticeCandidate[], sent = new Set<string>()) => selectNotices(c, sent, NOW).map((n) => `${n.tender.tenderId}:${n.kind}`);

describe("notices", () => {
  it("announces a new draft once", () => {
    expect(kinds([tender({})])).toEqual(["t1:ready"]);
    expect(kinds([tender({})], new Set(["t1:ready"]))).toEqual([]);
  });

  it("warns when an unapproved bid closes within 72 hours, but not after closing", () => {
    expect(kinds([tender({ closingAt: inHours(60) })], new Set(["t1:ready"]))).toEqual(["t1:closing_soon"]);
    expect(kinds([tender({ closingAt: inHours(-1) })])).toEqual([]);
  });

  it("reminds about approved bids that still need uploading, not sent or submitted ones", () => {
    const approved = { tenderStatus: "approved", packageStatus: "approved", closingAt: inHours(30) };
    expect(kinds([tender({ ...approved, submission: "ready_to_upload" })])).toEqual(["t1:not_submitted"]);
    expect(kinds([tender({ ...approved, submission: "email_sent" })])).toEqual([]);
    expect(kinds([tender({ ...approved, submission: "submitted" })])).toEqual([]);
    expect(kinds([tender({ ...approved, submission: "email_sending" })])).toEqual([]);
  });

  it("flags a mandatory site meeting in the next 72 hours only", () => {
    const meeting = (h: number, mandatory = true) => ({ siteVisit: { at: inHours(h).toISOString(), mandatory, location: "Beacon Hill Park" } });
    expect(kinds([tender(meeting(48))], new Set(["t1:ready"]))).toEqual(["t1:site_meeting"]);
    expect(kinds([tender(meeting(100))], new Set(["t1:ready"]))).toEqual([]);
    expect(kinds([tender(meeting(48, false))], new Set(["t1:ready"]))).toEqual([]);
  });

  it("writes a digest with the urgent items first and links when APP_URL is set", () => {
    const due = selectNotices([tender({}), tender({ tenderId: "t2", title: "Hazard Tree Removal", closingAt: inHours(50) })], new Set(), NOW);
    const { subject, text } = buildDigest(due, "https://bids.example/");
    expect(subject).toBe("VictoriaBid Auto: 2 bids ready to approve, 1 closing soon");
    expect(text.indexOf("CLOSING SOON")).toBeLessThan(text.indexOf("NEW BID PACKAGES"));
    expect(text).toContain("https://bids.example/bids/t2");
    expect(text).toContain("Nothing has been sent to any buyer.");
  });
});
