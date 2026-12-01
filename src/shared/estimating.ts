import './zodConfig.js';
import { z } from 'zod';

/**
 * Types and validation for pricing a maintenance contract: the company's own
 * costs and production rates (settings), and one estimate per notice.
 * All money is in dollars, rounded to the cent where it is shown.
 */

export const TASK_KEYS = ['mowing', 'trimming', 'beds', 'hedges', 'litter', 'leaves', 'fertilizing', 'irrigation', 'snow', 'other'] as const;
export type TaskKey = (typeof TASK_KEYS)[number];
export type QuantityUnit = 'm2' | 'm' | 'each' | 'hour';

export interface TaskDefinition {
  key: TaskKey;
  label: string;
  unit: QuantityUnit;
  /** What "quantity" means for this task, in words. */
  per: string;
  /** Starting production rate: units one crew gets done in an hour. The company must set its own. */
  defaultRate: number;
}

/** Starting points only. They are shown as such and never appear in a bid. */
export const TASKS: Record<TaskKey, TaskDefinition> = {
  mowing: { key: 'mowing', label: 'Mowing', unit: 'm2', per: 'square metres of turf', defaultRate: 2000 },
  trimming: { key: 'trimming', label: 'Trimming and edging', unit: 'm', per: 'metres of edge', defaultRate: 500 },
  beds: { key: 'beds', label: 'Bed weeding and care', unit: 'm2', per: 'square metres of beds', defaultRate: 120 },
  hedges: { key: 'hedges', label: 'Hedge trimming', unit: 'm', per: 'metres of hedge', defaultRate: 40 },
  litter: { key: 'litter', label: 'Litter pickup', unit: 'm2', per: 'square metres of site', defaultRate: 5000 },
  leaves: { key: 'leaves', label: 'Leaf clean-up', unit: 'm2', per: 'square metres cleared', defaultRate: 400 },
  fertilizing: { key: 'fertilizing', label: 'Fertilizing and aeration', unit: 'm2', per: 'square metres treated', defaultRate: 3000 },
  irrigation: { key: 'irrigation', label: 'Irrigation check', unit: 'each', per: 'zones', defaultRate: 6 },
  snow: { key: 'snow', label: 'Snow and ice', unit: 'm2', per: 'square metres cleared', defaultRate: 1200 },
  other: { key: 'other', label: 'Other work', unit: 'hour', per: 'crew hours', defaultRate: 1 },
};

const money = (max = 1_000_000) => z.number().min(0).max(max).default(0);

export const estimatingSettingsSchema = z.object({
  /** People on a crew. */
  crewSize: z.number().int().min(1).max(50).default(2),
  /** Wage per person per hour before the extras below. */
  hourlyWage: money(500).default(25),
  /** Vacation pay, CPP/EI, WorkSafeBC and benefits, as a percentage on top of the wage. */
  labourBurdenPercent: z.number().min(0).max(200).default(22),
  /** Trucks, mowers and tools, per crew hour. */
  equipmentPerCrewHour: money(2000).default(20),
  /** Office and other overhead, as a percentage of cost. */
  overheadPercent: z.number().min(0).max(200).default(12),
  /** Profit as a percentage of the price. */
  marginPercent: z.number().min(0).max(80).default(15),
  /** Round trip to and from a site, per site per visit. */
  travelMinutesPerSite: z.number().min(0).max(600).default(20),
  /** Least the company will charge for one site visit; 0 for none. */
  minimumPerVisit: money(100_000),
  /** Yearly price increase offered on later years of a multi-year term. */
  yearlyIncreasePercent: z.number().min(0).max(30).default(0),
  /** Sales tax shown beside the price (GST). */
  taxPercent: z.number().min(0).max(30).default(5),
  /** Units per crew hour for each task; a task with no entry uses the starting point. */
  rates: z.record(z.string(), z.number().min(0.0001).max(1_000_000)).default({}),
});
export type EstimatingSettings = z.infer<typeof estimatingSettingsSchema>;

export const estimateLineSchema = z.object({
  id: z.string().trim().min(1).max(40),
  task: z.enum(TASK_KEYS),
  label: z.string().trim().max(200).default(''),
  quantity: z.number().min(0).max(100_000_000).default(0),
  /** Times the work is done in a year. */
  visitsPerYear: z.number().min(0).max(1000).default(0),
  /** Separate sites visited each time; sets travel. */
  sites: z.number().int().min(1).max(500).default(1),
  /** Overrides the company's production rate for this line only. */
  rateOverride: z.number().min(0.0001).max(1_000_000).nullable().default(null),
  note: z.string().trim().max(500).default(''),
});
export type EstimateLine = z.infer<typeof estimateLineSchema>;

export const estimateInputSchema = z.object({
  lines: z.array(estimateLineSchema).max(60).default([]),
  /** Length of the base term in months; 12 for a one-year job. */
  termMonths: z.number().int().min(1).max(120).default(12),
  /** Option years the buyer may add, in months. */
  optionMonths: z.number().int().min(0).max(120).default(0),
  /** A person has looked at the figures and accepts them. */
  approved: z.boolean().default(false),
  note: z.string().trim().max(2000).default(''),
});
export type EstimateInput = z.infer<typeof estimateInputSchema>;

export interface EstimateLineResult {
  id: string;
  label: string;
  /** Units a crew does in an hour, as used. */
  rateUsed: number;
  rateIsDefault: boolean;
  workHoursPerVisit: number;
  travelHoursPerVisit: number;
  crewHoursPerYear: number;
  costPerVisit: number;
  pricePerVisit: number;
  visitsPerYear: number;
  costPerYear: number;
  pricePerYear: number;
  /** The minimum charge, not the work, set this price. */
  minimumApplied: boolean;
}

export interface EstimateYear {
  year: number;
  /** Months of this year inside the term (the last year may be partial). */
  months: number;
  price: number;
}

export interface EstimateResult {
  lines: EstimateLineResult[];
  crewHoursPerYear: number;
  /** Person hours: crew hours times crew size. */
  personHoursPerYear: number;
  costPerYear: number;
  pricePerYear: number;
  /** Average price of one visit across all lines. */
  pricePerVisitAverage: number;
  /** Profit as a percentage of price, after overhead; below the target when a minimum charge or rounding intervenes. */
  marginPercent: number;
  years: EstimateYear[];
  basePriceTotal: number;
  /** Base term plus every option year, at the stated yearly increase. */
  withOptionsTotal: number;
  taxPerYear: number;
  warnings: string[];
}

export interface EstimateResponse {
  opportunityId: number;
  input: EstimateInput;
  result: EstimateResult;
  settings: EstimatingSettings;
  updatedAt: string | null;
  /** Lines suggested from the notice, for a first estimate. */
  suggested: EstimateLine[];
}
