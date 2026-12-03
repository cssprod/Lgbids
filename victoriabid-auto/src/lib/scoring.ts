import { CATEGORIES, type CategoryKey } from "./constants";
import { formatLocal, hoursUntil } from "./dates";
import { driveEstimate } from "./geo";
import type { ExtractedRfp, ScoreFactor, ScoreResult } from "./types";

export interface ContractorRules {
  yardLocality: string;
  serviceRadiusKm: number;
  maxDriveMinutes: number;
  scoreThreshold: number;
  cglCoverageMillions: number;
  hasWorksafeClearance: boolean;
  certifications: string[];
  equipment: string[];
  services: string[];
}

export interface ScoreInput {
  locality: string;
  categories: CategoryKey[];
  extracted: ExtractedRfp;
  closingAt: Date | null;
  /** Annual value: the buyer's estimate, or our own auto-priced figure. */
  annualValue: number | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function geography(input: ScoreInput, rules: ContractorRules) {
  const max = 25;
  const drive = input.locality ? driveEstimate(rules.yardLocality, input.locality) : null;
  if (!drive) {
    const factor: ScoreFactor = { key: "geography", label: "Geographic fit", points: 12, max, reasons: ["Work location not recognised; scored as neutral."] };
    return { factor, drive };
  }
  let points: number;
  const reasons = [drive.km < 1 ? `Same area as your yard (about ${drive.minutes} min).` : `About ${drive.km} km / ${drive.minutes} min from your yard.`];
  if (drive.minutes <= 15) points = 25;
  else if (drive.minutes <= 25) points = 21;
  else if (drive.minutes <= 35) points = 16;
  else if (drive.minutes <= rules.maxDriveMinutes) points = 10;
  else {
    points = 3;
    reasons.push(`Beyond your ${rules.maxDriveMinutes}-minute drive limit.`);
  }
  if (drive.km > rules.serviceRadiusKm) {
    points = Math.min(points, 3);
    reasons.push(`Outside your ${rules.serviceRadiusKm} km service radius.`);
  }
  const factor: ScoreFactor = { key: "geography", label: "Geographic fit", points, max, reasons };
  return { factor, drive };
}

function capability(input: ScoreInput, rules: ContractorRules): ScoreFactor {
  const max = 30;
  let points = max;
  const reasons: string[] = [];
  for (const gate of input.extracted.gates) {
    if (gate.kind === "certification" && !rules.certifications.includes(gate.key)) {
      const loss = gate.mandatory ? 15 : 4;
      points -= loss;
      reasons.push(`${gate.mandatory ? "Requires" : "Prefers"} ${gate.label}, which you do not hold (−${loss}).`);
    } else if (gate.kind === "equipment" && !rules.equipment.includes(gate.key)) {
      const loss = gate.mandatory ? 10 : 4;
      points -= loss;
      reasons.push(`Needs a ${gate.label.toLowerCase()} you do not own; rent or subcontract (−${loss}).`);
    } else if (gate.kind === "insurance" && gate.amount !== null && gate.amount > rules.cglCoverageMillions) {
      points -= 12;
      reasons.push(`Requires $${gate.amount}M CGL; you carry $${rules.cglCoverageMillions}M (−12).`);
    } else if (gate.kind === "worksafe" && !rules.hasWorksafeClearance) {
      points -= 12;
      reasons.push("Requires a WorkSafeBC clearance letter, which your profile says you do not have (−12).");
    }
  }
  const outside = input.categories.filter((c) => !rules.services.includes(c));
  if (rules.services.length > 0 && outside.length > 0) {
    const loss = Math.min(12, outside.length * 6);
    points -= loss;
    reasons.push(`Includes work you do not list as a service: ${outside.map((c) => CATEGORIES[c].label.toLowerCase()).join(", ")} (−${loss}).`);
  }
  if (reasons.length === 0) reasons.push("Your certifications, equipment and insurance cover every stated requirement.");
  return { key: "capability", label: "Capability match", points: clamp(points, 0, max), max, reasons };
}

function value(input: ScoreInput): ScoreFactor {
  const max = 25;
  const reasons: string[] = [];
  const months = input.extracted.termMonths;
  const options = input.extracted.optionYears ?? 0;
  let termPts: number;
  if (months !== null && months >= 24) {
    termPts = 10;
    reasons.push(`Multi-year contract (${Math.round(months / 12)} years${options ? ` + ${options} option years` : ""}).`);
  } else if (months !== null && months >= 12) {
    termPts = options > 0 ? 8 : 6;
    reasons.push(`One-year term${options ? ` with ${options} option years` : ""}.`);
  } else {
    termPts = 2;
    reasons.push("One-off or short job.");
  }
  let valuePts = 6;
  const v = input.annualValue;
  if (v !== null) {
    valuePts = v >= 150_000 ? 15 : v >= 75_000 ? 12 : v >= 30_000 ? 9 : v >= 10_000 ? 6 : 3;
    reasons.push(`About $${Math.round(v).toLocaleString("en-CA")} per year.`);
  } else reasons.push("No value stated.");
  return { key: "value", label: "Contract value", points: clamp(termPts + valuePts, 0, max), max, reasons };
}

function timeline(input: ScoreInput, now: Date, blockers: string[]): ScoreFactor {
  const max = 20;
  const reasons: string[] = [];
  let points: number;
  const hours = hoursUntil(input.closingAt, now);
  if (hours === null) {
    points = 10;
    reasons.push("Closing date not found; check the notice.");
  } else if (hours <= 0) {
    points = 0;
    blockers.push("The closing date has passed.");
    reasons.push("Closed.");
  } else if (hours < 48) {
    points = 0;
    blockers.push(`Closes in under 48 hours (${formatLocal(input.closingAt)}).`);
    reasons.push("Less than 48 hours to prepare.");
  } else if (hours < 24 * 7) {
    points = 9;
    reasons.push(`Closes in ${Math.round(hours / 24)} days.`);
  } else if (hours < 24 * 14) {
    points = 15;
    reasons.push(`Closes in ${Math.round(hours / 24)} days.`);
  } else {
    points = 20;
    reasons.push(`Closes in ${Math.round(hours / 24)} days; plenty of time.`);
  }
  const sv = input.extracted.siteVisit;
  if (sv.at && sv.mandatory) {
    const svHours = hoursUntil(new Date(sv.at), now) ?? 0;
    if (svHours < 0) {
      points = 0;
      blockers.push(`The mandatory site meeting was on ${formatLocal(sv.at)}; it has passed.`);
    } else {
      points -= svHours < 72 ? 4 : 1;
      reasons.push(`Mandatory site meeting ${formatLocal(sv.at)}.`);
    }
  }
  return { key: "timeline", label: "Timeline feasibility", points: clamp(points, 0, max), max, reasons };
}

/** Go / no-go score (0–100) with reasons. Hard blockers force "nogo" whatever the score. */
export function scoreTender(input: ScoreInput, rules: ContractorRules, now = new Date()): ScoreResult {
  const blockers: string[] = [];
  const geo = geography(input, rules);
  const factors = [geo.factor, capability(input, rules), value(input), timeline(input, now, blockers)];
  const score = Math.round(factors.reduce((s, f) => s + f.points, 0));
  const decision = blockers.length > 0 ? "nogo" : score >= rules.scoreThreshold ? "go" : score >= rules.scoreThreshold - 15 ? "review" : "nogo";
  return { score, decision, factors, blockers, driveMinutes: geo.drive?.minutes ?? null, distanceKm: geo.drive?.km ?? null };
}
