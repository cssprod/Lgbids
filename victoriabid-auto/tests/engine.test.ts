import { describe, expect, it } from "vitest";
import { parseAlertEmail } from "@/lib/connectors/alerts";
import { sampleTenders } from "@/lib/connectors/sample";
import { buildCompliance } from "@/lib/compliance";
import { extractRfp } from "@/lib/extract";
import { detectLocality, driveEstimate } from "@/lib/geo";
import { classify } from "@/lib/keywords";
import { writeLetter } from "@/lib/letter";
import { autoPrice, repriceSheet, type RateCard } from "@/lib/pricing";
import { scoreTender, type ContractorRules } from "@/lib/scoring";

// Summer dates keep results independent of the time zone data version.
const NOW = new Date("2026-06-01T17:00:00Z");
const samples = sampleTenders(NOW);
const byId = (id: string) => samples.find((s) => s.externalId === id)!;
const textOf = (id: string) => { const t = byId(id); return [t.title, t.description, ...(t.documents ?? []).map((d) => d.text)].join("\n\n"); };

const rules: ContractorRules = {
  yardLocality: "saanich", serviceRadiusKm: 45, maxDriveMinutes: 50, scoreThreshold: 70, cglCoverageMillions: 5,
  hasWorksafeClearance: true, certifications: ["cor"], equipment: ["riding_mowers", "salter"],
  services: ["groundskeeping", "turf", "landscaping", "invasive", "irrigation", "snow"],
};
const rates: RateCard = { labourRate: 42, leadRate: 52, equipmentRate: 28, overheadPct: 12, targetMarginPct: 22, annualEscalationPct: 3, maxCrewSize: 4, equipment: rules.equipment };

describe("document extraction", () => {
  const x = extractRfp(textOf("sample-saanich-turf"));
  it("reads reference, deadline, submission and term", () => {
    expect(x.referenceNo).toMatch(/^RFP-\d{4}-0412$/);
    expect(new Date(x.closingAt!).getTime()).toBe(byId("sample-saanich-turf").closingAt!.getTime());
    expect(x.submission).toMatchObject({ method: "email", email: "purchasing@saanich-sample.example" });
    expect(x.termMonths).toBe(36);
    expect(x.optionYears).toBe(2);
    expect(x.estimatedValue).toBe(165000);
  });
  it("reads scope items with acreage and frequency", () => {
    const mowing = x.scope.find((s) => s.activity === "mowing")!;
    expect(mowing).toMatchObject({ acres: 42, visitsPerYear: 30, season: "growing" });
    expect(x.scope.find((s) => s.activity === "litter")).toMatchObject({ count: 64, visitsPerYear: 52 });
    expect(x.scope.find((s) => s.activity === "leaf_cleanup")).toMatchObject({ season: "dormant", visitsPerYear: 4 });
  });
  it("reads hard compliance gates", () => {
    expect(x.gates.find((g) => g.kind === "insurance")?.amount).toBe(5);
    expect(x.gates.some((g) => g.kind === "worksafe")).toBe(true);
  });
  it("tells mandatory from optional site meetings and finds addenda", () => {
    const v = extractRfp(textOf("sample-victoria-boulevards"));
    expect(v.siteVisit.mandatory).toBe(true);
    expect(v.submission.method).toBe("bonfire");
    expect(v.addenda.map((a) => a.number)).toEqual(["1"]);
    expect(v.addenda[0].date).not.toBeNull();
    expect(v.gates.find((g) => g.key === "isa_arborist")?.mandatory).toBe(false);
    expect(x.siteVisit.mandatory).toBe(false);
  });
  it("converts hectares to acres", () => {
    const sd62 = extractRfp(textOf("sample-sd62-sportsfields"));
    expect(sd62.scope.find((s) => s.activity === "mowing")?.acres).toBeCloseTo(18.53, 1);
  });
  it("finds pesticide, arborist and bucket-truck requirements", () => {
    const keys = extractRfp(textOf("sample-sd63-hazard-trees")).gates.map((g) => g.key);
    expect(keys).toEqual(expect.arrayContaining(["isa_arborist", "tree_risk", "utility_arborist", "bucket_truck"]));
    expect(extractRfp(textOf("sample-islandhealth-campuses")).gates.map((g) => g.key)).toContain("pesticide");
  });
});

describe("keyword and code filter", () => {
  it("keeps grounds work and drops janitorial", () => {
    expect(classify("Snow Clearing and Sanding Standby", "").categories).toContain("snow");
    expect(classify("Janitorial Services — City Hall", "grounds maintenance of the front lawn").relevant).toBe(false);
    expect(classify("Services contract", "", ["77312000"])).toMatchObject({ relevant: true, categories: ["invasive"] });
  });
});

describe("geography", () => {
  it("prefers the longest locality name and estimates drive time", () => {
    expect(detectLocality("District of Central Saanich")).toBe("central-saanich");
    expect(detectLocality("University of Victoria")).toBe("saanich");
    expect(driveEstimate("saanich", "sooke")!.minutes).toBeGreaterThan(driveEstimate("saanich", "oak-bay")!.minutes);
  });
});

describe("go / no-go scoring", () => {
  const score = (id: string, r = rules) => {
    const x = extractRfp(textOf(id));
    const t = byId(id);
    const loc = detectLocality(t.buyer, t.title, x.sites.join(" "));
    return scoreTender({ locality: loc, categories: classify(t.title, textOf(id)).categories, extracted: x, closingAt: x.closingAt ? new Date(x.closingAt) : null, annualValue: x.estimatedValue }, r, NOW);
  };
  it("rates a close multi-year municipal contract as go", () => {
    const r = score("sample-saanich-turf");
    expect(r.decision).toBe("go");
    expect(r.score).toBeGreaterThanOrEqual(90);
  });
  it("is no-go when the deadline is under 48 hours", () => {
    const r = score("sample-esquimalt-irrigation");
    expect(r.decision).toBe("nogo");
    expect(r.blockers.join(" ")).toMatch(/48 hours/);
  });
  it("is no-go when a mandatory site meeting has passed", () => {
    expect(score("sample-oakbay-windsor").blockers.join(" ")).toMatch(/site meeting/);
  });
  it("penalises missing certifications and equipment", () => {
    const capability = score("sample-sd63-hazard-trees").factors.find((f) => f.key === "capability")!;
    expect(capability.points).toBeLessThan(10);
    const withCerts = score("sample-sd63-hazard-trees", { ...rules, certifications: ["isa_arborist", "tree_risk", "utility_arborist"], equipment: ["bucket_truck", "chipper", "stump_grinder"], services: [...rules.services, "arboriculture"] });
    expect(withCerts.factors.find((f) => f.key === "capability")!.points).toBe(30);
  });
  it("penalises far-away work", () => {
    expect(score("sample-sooke-roadside").factors.find((f) => f.key === "geography")!.points).toBeLessThan(15);
  });
});

describe("pricing", () => {
  const x = extractRfp(textOf("sample-saanich-turf"));
  const sheet = autoPrice(x, rates, 5);
  it("applies overhead and the target margin", () => {
    const cost = sheet.directCostPerYear + sheet.overheadCost;
    expect(sheet.annualPrice).toBeCloseTo(cost / 0.78, -1);
    expect(sheet.overheadCost).toBeCloseTo(sheet.directCostPerYear * 0.12, 0);
  });
  it("splits the work by season and escalates later years", () => {
    expect(sheet.seasonSplit.growing + sheet.seasonSplit.dormant).toBe(100);
    expect(sheet.seasonSplit.growing).toBeGreaterThan(sheet.seasonSplit.dormant);
    expect(sheet.years).toBe(3);
    expect(sheet.yearlyPrices[2]).toBeGreaterThan(sheet.yearlyPrices[0]);
  });
  it("recomputes totals after an edit", () => {
    const edited = repriceSheet({ ...sheet, lines: sheet.lines.map((l) => (l.activity === "mowing" ? { ...l, visitsPerYear: 15 } : l)) }, rates, 5, 36);
    expect(edited.totalPrice).toBeLessThan(sheet.totalPrice);
  });
});

describe("compliance and letter", () => {
  const x = extractRfp(textOf("sample-victoria-boulevards"));
  const profile = { hasWorksafeClearance: true, cglCoverageMillions: 5, certifications: ["cor"], equipment: [] };
  it("blocks until the addendum is acknowledged and documents are uploaded", () => {
    const items = buildCompliance(x, profile, [], [], null, NOW);
    expect(items.find((i) => i.key === "addendum:1")?.blocking).toBe(true);
    expect(items.find((i) => i.key === "doc:worksafe")?.status).toBe("missing");
    const docs = [{ id: "w", kind: "worksafe", fileName: "ws.pdf", expiresAt: null }, { id: "i", kind: "insurance", fileName: "coi.pdf", expiresAt: new Date("2026-01-01") }];
    const after = buildCompliance(x, profile, docs, ["1"], null, NOW);
    expect(after.find((i) => i.key === "addendum:1")?.status).toBe("met");
    expect(after.find((i) => i.key === "doc:worksafe")?.status).toBe("met");
    expect(after.find((i) => i.key === "doc:insurance")?.status).toBe("expired");
  });
  it("writes only profile facts", () => {
    const pricing = autoPrice(x, rates, 11);
    const base = { companyName: "Acme Grounds", contactName: "Sam", contactTitle: "", email: "sam@acme.example", phone: "", address: "", website: "", yearsInBusiness: null, worksafeAccount: "", hasWorksafeClearance: false, cglCoverageMillions: 0, certifications: [], safetyRecord: "", environmentalPolicy: "", referencesText: "" };
    const letter = writeLetter({ profile: base, tender: { title: "Boulevards", buyer: "City of Victoria", referenceNo: "ITT-2027-07", locality: "victoria", categories: ["landscaping"] }, extracted: x, pricing, compliance: [], acknowledgedAddenda: ["1"] });
    expect(letter).toContain("ITT-2027-07");
    expect(letter).toContain("Addendum No. 1");
    expect(letter).toContain("Integrated Pest Management");
    expect(letter).not.toMatch(/years|WorkSafeBC account|Commercial General Liability|Certified Arborist/);
  });
});

describe("alert e-mails", () => {
  it("reads notices from a BC Bid alert without opening links", () => {
    const eml = [
      "From: BC Bid <noreply@bcbid.gov.bc.ca>",
      "Subject: New opportunities matching your commodity codes",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<table><tr><td><a href=\"https://bcbid.gov.bc.ca/page.aspx/en/bpm/process_manage_extranet/1\">Grounds Maintenance Services for Elementary Schools</a>",
      "<br>Organization: School District No. 61 (Greater Victoria)<br>Opportunity ID: SD61-2026-07<br>Closing Date: July 15, 2026 2:00 PM</td></tr></table>",
    ].join("\r\n");
    const [item] = parseAlertEmail(eml);
    expect(item.portal).toBe("bcbid");
    expect(item.title).toBe("Grounds Maintenance Services for Elementary Schools");
    expect(item.referenceNo).toBe("SD61-2026-07");
    expect(item.buyer).toMatch(/School District No. 61/);
    expect(item.closingAt?.toISOString()).toBe("2026-07-15T21:00:00.000Z");
  });
});
