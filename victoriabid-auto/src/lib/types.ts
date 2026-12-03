import { z } from "zod";

/** Work activities the pricing engine knows production rates for. */
export const ACTIVITIES = [
  "mowing", "trimming", "bed_maintenance", "litter", "leaf_cleanup", "pruning", "tree_work",
  "invasive_removal", "irrigation_service", "snow_standby", "snow_event", "planting", "general",
] as const;
export const Activity = z.enum(ACTIVITIES);
export type Activity = z.infer<typeof Activity>;

export const Season = z.enum(["growing", "dormant", "year", "winter"]);
export type Season = z.infer<typeof Season>;

export const ScopeItem = z.object({
  activity: Activity,
  description: z.string(),
  /** Area in acres, when the notice gives one (hectares and m² are converted). */
  acres: z.number().nonnegative().nullable(),
  /** Count for non-area work: trees, sites, events, hours. */
  count: z.number().nonnegative().nullable(),
  /** Visits per year (or snow events per winter). */
  visitsPerYear: z.number().nonnegative().nullable(),
  season: Season,
});
export type ScopeItem = z.infer<typeof ScopeItem>;

export const GateKind = z.enum(["worksafe", "insurance", "certification", "equipment", "bond", "other"]);
export const ComplianceGate = z.object({
  kind: GateKind,
  /** Certification or equipment key from constants.ts, or a short id. */
  key: z.string(),
  label: z.string(),
  /** For insurance: required CGL limit in millions. */
  amount: z.number().nullable(),
  mandatory: z.boolean(),
  evidence: z.string(),
});
export type ComplianceGate = z.infer<typeof ComplianceGate>;

export const SubmissionMethod = z.enum(["email", "bonfire", "bcbid", "portal", "hardcopy", "unknown"]);
export type SubmissionMethod = z.infer<typeof SubmissionMethod>;

export const ExtractedRfp = z.object({
  referenceNo: z.string().nullable(),
  closingAt: z.string().nullable(),
  siteVisit: z.object({
    at: z.string().nullable(),
    mandatory: z.boolean(),
    location: z.string().nullable(),
  }),
  submission: z.object({ method: SubmissionMethod, email: z.string().nullable(), detail: z.string().nullable() }),
  scope: z.array(ScopeItem),
  totalAcres: z.number().nullable(),
  termMonths: z.number().nullable(),
  optionYears: z.number().nullable(),
  sites: z.array(z.string()),
  gates: z.array(ComplianceGate),
  addenda: z.array(z.object({ number: z.string(), date: z.string().nullable() })),
  estimatedValue: z.number().nullable(),
  extractor: z.enum(["rules", "ai"]),
  notes: z.array(z.string()),
});
export type ExtractedRfp = z.infer<typeof ExtractedRfp>;

export const ScoreFactor = z.object({
  key: z.enum(["geography", "capability", "value", "timeline"]),
  label: z.string(),
  points: z.number(),
  max: z.number(),
  reasons: z.array(z.string()),
});
export type ScoreFactor = z.infer<typeof ScoreFactor>;

export const ScoreResult = z.object({
  score: z.number(),
  decision: z.enum(["go", "review", "nogo"]),
  factors: z.array(ScoreFactor),
  blockers: z.array(z.string()),
  driveMinutes: z.number().nullable(),
  distanceKm: z.number().nullable(),
});
export type ScoreResult = z.infer<typeof ScoreResult>;

export const PricingLine = z.object({
  id: z.string(),
  label: z.string(),
  season: Season,
  activity: Activity,
  crewSize: z.number().int().positive(),
  hoursPerVisit: z.number().nonnegative(),
  visitsPerYear: z.number().nonnegative(),
  labourHours: z.number().nonnegative(),
  labourCost: z.number().nonnegative(),
  equipmentCost: z.number().nonnegative(),
  materialsCost: z.number().nonnegative(),
  /** Annual cost of this line before overhead and margin. */
  directCost: z.number().nonnegative(),
});
export type PricingLine = z.infer<typeof PricingLine>;

export const PricingSheet = z.object({
  lines: z.array(PricingLine),
  travelHours: z.number(),
  travelCost: z.number(),
  directCostPerYear: z.number(),
  overheadPct: z.number(),
  overheadCost: z.number(),
  marginPct: z.number(),
  annualPrice: z.number(),
  years: z.number(),
  escalationPct: z.number(),
  yearlyPrices: z.array(z.number()),
  totalPrice: z.number(),
  totalCost: z.number(),
  seasonSplit: z.object({ growing: z.number(), dormant: z.number() }),
  assumptions: z.array(z.string()),
});
export type PricingSheet = z.infer<typeof PricingSheet>;

export const ComplianceItem = z.object({
  key: z.string(),
  label: z.string(),
  status: z.enum(["met", "missing", "expired", "attention"]),
  detail: z.string(),
  /** Stored document attached to the package for this item, if any. */
  docId: z.string().nullable(),
  blocking: z.boolean(),
});
export type ComplianceItem = z.infer<typeof ComplianceItem>;

/** A notice as a connector hands it over, before extraction. */
export interface RawTender {
  externalId: string;
  title: string;
  buyer: string;
  url?: string;
  referenceNo?: string;
  description?: string;
  publishedAt?: Date | null;
  closingAt?: Date | null;
  classificationCodes?: string[];
  documents?: { kind: "rfp" | "addendum" | "drawing" | "form"; fileName: string; url?: string; text: string }[];
  isSample?: boolean;
}

export function parseJson<T>(schema: z.ZodType<T>, text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    const r = schema.safeParse(JSON.parse(text));
    return r.success ? r.data : fallback;
  } catch {
    return fallback;
  }
}

export const StringList = z.array(z.string());
