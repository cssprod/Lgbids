import type { Activity, ExtractedRfp, PricingLine, PricingSheet, ScopeItem, Season } from "./types";

export interface RateCard {
  labourRate: number;
  leadRate: number;
  equipmentRate: number;
  overheadPct: number;
  targetMarginPct: number;
  annualEscalationPct: number;
  maxCrewSize: number;
  equipment: string[];
}

/**
 * Production rates for Greater Victoria conditions (crew-hours per unit per
 * visit). Area rates are per acre; count rates per tree / site / event.
 * Materials are dollars per unit per visit.
 */
const RATES: Record<Activity, { perAcre: number; perCount: number; defaultVisits: number; minCrew: number; equipFactor: number; materialsPerAcre: number; materialsPerCount: number; label: string }> = {
  mowing: { perAcre: 0.9, perCount: 1.5, defaultVisits: 30, minCrew: 2, equipFactor: 1.2, materialsPerAcre: 0, materialsPerCount: 0, label: "Turf mowing" },
  trimming: { perAcre: 0.4, perCount: 1, defaultVisits: 15, minCrew: 1, equipFactor: 0.6, materialsPerAcre: 0, materialsPerCount: 0, label: "Trimming & edging" },
  bed_maintenance: { perAcre: 6, perCount: 2.5, defaultVisits: 12, minCrew: 2, equipFactor: 0.4, materialsPerAcre: 25, materialsPerCount: 10, label: "Shrub & planting bed maintenance" },
  litter: { perAcre: 0.3, perCount: 0.1, defaultVisits: 52, minCrew: 1, equipFactor: 0.3, materialsPerAcre: 0, materialsPerCount: 2, label: "Litter & receptacle service" },
  leaf_cleanup: { perAcre: 1.5, perCount: 3, defaultVisits: 4, minCrew: 2, equipFactor: 1, materialsPerAcre: 40, materialsPerCount: 30, label: "Leaf collection & fall clean-up" },
  pruning: { perAcre: 4, perCount: 0.75, defaultVisits: 1, minCrew: 2, equipFactor: 0.8, materialsPerAcre: 30, materialsPerCount: 4, label: "Pruning & hedge work" },
  tree_work: { perAcre: 8, perCount: 3, defaultVisits: 1, minCrew: 3, equipFactor: 2.5, materialsPerAcre: 60, materialsPerCount: 45, label: "Tree work" },
  invasive_removal: { perAcre: 25, perCount: 8, defaultVisits: 3, minCrew: 3, equipFactor: 0.6, materialsPerAcre: 120, materialsPerCount: 60, label: "Invasive species removal" },
  irrigation_service: { perAcre: 1, perCount: 1.5, defaultVisits: 8, minCrew: 1, equipFactor: 0.4, materialsPerAcre: 15, materialsPerCount: 20, label: "Irrigation service" },
  snow_standby: { perAcre: 0, perCount: 0, defaultVisits: 21, minCrew: 1, equipFactor: 0.5, materialsPerAcre: 0, materialsPerCount: 0, label: "Snow & ice standby (weekly on-call)" },
  snow_event: { perAcre: 1.2, perCount: 1.5, defaultVisits: 4, minCrew: 2, equipFactor: 2, materialsPerAcre: 90, materialsPerCount: 85, label: "Snow clearing & salting call-outs" },
  planting: { perAcre: 20, perCount: 0.25, defaultVisits: 1, minCrew: 2, equipFactor: 0.6, materialsPerAcre: 1500, materialsPerCount: 18, label: "Planting" },
  general: { perAcre: 2, perCount: 4, defaultVisits: 12, minCrew: 2, equipFactor: 0.6, materialsPerAcre: 0, materialsPerCount: 0, label: "General grounds maintenance" },
};

/** Weekly on-call premium for snow standby, in crew-hours. */
const STANDBY_HOURS_PER_WEEK = 2;

const money = (n: number) => Math.round(n * 100) / 100;

function hoursPerVisit(item: ScopeItem, fallbackAcres: number): number {
  const r = RATES[item.activity];
  if (item.activity === "snow_standby") return STANDBY_HOURS_PER_WEEK;
  if (item.acres !== null && item.acres > 0) return r.perAcre * item.acres;
  if (item.count !== null && item.count > 0) return r.perCount * item.count;
  return r.perAcre > 0 ? r.perAcre * fallbackAcres : r.perCount;
}

function crewFor(activity: Activity, hours: number, maxCrew: number): number {
  const min = RATES[activity].minCrew;
  // Aim for a crew that finishes a visit in about one working day.
  return Math.max(min, Math.min(maxCrew, Math.ceil(hours / 7)));
}

/** Recomputes the money columns of one line from its editable fields. */
export function priceLine(line: Omit<PricingLine, "labourHours" | "labourCost" | "equipmentCost" | "directCost"> & { materialsCost: number }, rates: RateCard): PricingLine {
  const labourHours = line.hoursPerVisit * line.visitsPerYear;
  const siteHours = labourHours / line.crewSize;
  const labourCost = labourHours * rates.labourRate + siteHours * (rates.leadRate - rates.labourRate);
  const equipmentCost = siteHours * rates.equipmentRate * RATES[line.activity].equipFactor;
  return {
    ...line,
    labourHours: money(labourHours),
    labourCost: money(labourCost),
    equipmentCost: money(equipmentCost),
    materialsCost: money(line.materialsCost),
    directCost: money(labourCost + equipmentCost + line.materialsCost),
  };
}

export function buildLines(extracted: ExtractedRfp, rates: RateCard): { lines: PricingLine[]; assumptions: string[] } {
  const assumptions: string[] = [];
  let items = extracted.scope;
  // Work given without its own area (trimming, litter, leaves) is assumed to cover the largest stated area.
  const fallbackAcres = Math.max(1, ...extracted.scope.map((s) => s.acres ?? 0));
  if (items.length === 0) {
    items = [{ activity: "general", description: "General grounds maintenance (scope not itemised in the notice)", acres: extracted.totalAcres, count: null, visitsPerYear: null, season: "growing" }];
    assumptions.push("The notice did not itemise the work; priced as general grounds maintenance. Check the scope before approving.");
  }
  const lines = items.map((item, i) => {
    const r = RATES[item.activity];
    const hpv = hoursPerVisit(item, fallbackAcres);
    if (item.acres === null && item.count === null && item.activity !== "snow_standby") {
      assumptions.push(`${r.label}: no area or count given; assumed ${r.perAcre > 0 ? `${fallbackAcres} acre(s)` : "one site"}.`);
    }
    const visits = item.visitsPerYear ?? r.defaultVisits;
    if (item.visitsPerYear === null) assumptions.push(`${r.label}: frequency not stated; assumed ${visits} per year.`);
    let factor = 1;
    if (item.activity === "mowing" && rates.equipment.includes("wide_area_mower") && (item.acres ?? 0) >= 5) {
      factor = 0.55;
      assumptions.push("Mowing priced with your wide-area mower (45% faster on large turf).");
    }
    // Materials follow the same unit the hours were priced on: acres (stated or assumed) or a count.
    const byArea = (item.acres !== null && item.acres > 0) || ((item.count === null || item.count === 0) && r.perAcre > 0);
    const units = item.acres !== null && item.acres > 0 ? item.acres : item.count !== null && item.count > 0 ? item.count : byArea ? fallbackAcres : 1;
    const perUnit = byArea ? r.materialsPerAcre : r.materialsPerCount;
    const hours = Math.round(hpv * factor * 100) / 100;
    return priceLine(
      {
        id: `l${i + 1}`,
        label: `${r.label}${item.acres ? ` — ${item.acres} ac` : item.count ? ` — ${item.count}` : ""}`,
        season: item.season,
        activity: item.activity,
        crewSize: crewFor(item.activity, hours, rates.maxCrewSize),
        hoursPerVisit: hours,
        visitsPerYear: visits,
        materialsCost: perUnit * units * visits,
      },
      rates,
    );
  });
  return { lines, assumptions };
}

/** Service days per year: the busiest line in each season sets how often a crew drives out. */
function serviceDays(lines: PricingLine[]): number {
  const bySeason = (s: Season) => Math.max(0, ...lines.filter((l) => l.season === s && l.activity !== "snow_standby").map((l) => l.visitsPerYear));
  return bySeason("growing") + bySeason("dormant") + bySeason("winter") + bySeason("year") * 0.3;
}

export function summarize(lines: PricingLine[], rates: RateCard, opts: { driveMinutes: number | null; termMonths: number | null; marginPct?: number; assumptions?: string[] }): PricingSheet {
  const assumptions = [...(opts.assumptions ?? [])];
  const drive = opts.driveMinutes ?? 30;
  if (opts.driveMinutes === null) assumptions.push("Drive time unknown; assumed 30 minutes each way.");
  const avgCrew = lines.length ? lines.reduce((s, l) => s + l.crewSize, 0) / lines.length : 2;
  const days = serviceDays(lines);
  const travelHours = money(((drive * 2) / 60) * avgCrew * days);
  const travelCost = money(travelHours * rates.labourRate + ((drive * 2) / 60) * days * rates.equipmentRate * 0.5);
  const lineCost = lines.reduce((s, l) => s + l.directCost, 0);
  const direct = money(lineCost + travelCost);
  const overheadCost = money((direct * rates.overheadPct) / 100);
  const marginPct = opts.marginPct ?? rates.targetMarginPct;
  const annualCost = direct + overheadCost;
  const annualPrice = Math.round(annualCost / (1 - marginPct / 100) / 10) * 10;
  const years = opts.termMonths && opts.termMonths >= 12 ? Math.round(opts.termMonths / 12) : 1;
  if (!opts.termMonths) assumptions.push("Term not stated; priced as one year.");
  const esc = 1 + rates.annualEscalationPct / 100;
  const yearlyPrices = Array.from({ length: years }, (_, y) => Math.round((annualPrice * esc ** y) / 10) * 10);
  const totalCost = money(Array.from({ length: years }, (_, y) => annualCost * esc ** y).reduce((a, b) => a + b, 0));
  const share = (pred: (l: PricingLine) => boolean, yearShare: number) => lines.filter(pred).reduce((s, l) => s + l.directCost, 0) + lines.filter((l) => l.season === "year").reduce((s, l) => s + l.directCost * yearShare, 0);
  const growing = share((l) => l.season === "growing", 7 / 12);
  const dormant = share((l) => l.season === "dormant" || l.season === "winter", 5 / 12);
  const splitTotal = growing + dormant || 1;
  return {
    lines,
    travelHours,
    travelCost,
    directCostPerYear: direct,
    overheadPct: rates.overheadPct,
    overheadCost,
    marginPct,
    annualPrice,
    years,
    escalationPct: rates.annualEscalationPct,
    yearlyPrices,
    totalPrice: yearlyPrices.reduce((a, b) => a + b, 0),
    totalCost,
    seasonSplit: { growing: Math.round((growing / splitTotal) * 100), dormant: Math.round((dormant / splitTotal) * 100) },
    assumptions,
  };
}

export function autoPrice(extracted: ExtractedRfp, rates: RateCard, driveMinutes: number | null): PricingSheet {
  const { lines, assumptions } = buildLines(extracted, rates);
  return summarize(lines, rates, { driveMinutes, termMonths: extracted.termMonths, assumptions });
}

/** Applies user edits (crew, hours, visits, materials, margin) and recomputes every total. */
export function repriceSheet(sheet: PricingSheet, rates: RateCard, driveMinutes: number | null, termMonths: number | null): PricingSheet {
  const lines = sheet.lines.map((l) => priceLine(l, rates));
  const kept = sheet.assumptions.filter((a) => !a.startsWith("Drive time unknown") && !a.startsWith("Term not stated"));
  return summarize(lines, rates, { driveMinutes, termMonths, marginPct: sheet.marginPct, assumptions: kept });
}

export function seasonLabel(s: Season): string {
  return { growing: "Apr–Oct", dormant: "Nov–Mar", winter: "Nov–Mar (snow)", year: "Year-round" }[s];
}
