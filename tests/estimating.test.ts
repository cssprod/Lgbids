import { describe, expect, it } from 'vitest';
import { estimateInputSchema, estimatingSettingsSchema, type EstimateInput } from '../src/shared/estimating.js';
import { crewHourCost, estimate, priceFromCost, termYears } from '../src/server/estimating/price.js';
import { suggestLines } from '../src/server/estimating/suggest.js';
import { readContractTerms } from '../src/server/matching/contractTerms.js';

const settings = estimatingSettingsSchema.parse({
  crewSize: 2, hourlyWage: 30, labourBurdenPercent: 20, equipmentPerCrewHour: 20, overheadPercent: 10, marginPercent: 20,
  travelMinutesPerSite: 30, minimumPerVisit: 0, yearlyIncreasePercent: 3, taxPercent: 5,
});

function input(over: Partial<EstimateInput> = {}): EstimateInput {
  return estimateInputSchema.parse({
    lines: [{ id: 'a', task: 'mowing', quantity: 20000, visitsPerYear: 30, sites: 1, rateOverride: 2000 }],
    termMonths: 36,
    optionMonths: 12,
    ...over,
  });
}

describe('pricing arithmetic', () => {
  it('costs a crew hour from wages, extras and equipment', () => {
    expect(crewHourCost(settings)).toBe(92); // 2 × 30 × 1.2 + 20
  });
  it('prices so profit is a share of the price after overhead', () => {
    expect(priceFromCost(1000, settings)).toBeCloseTo(1375, 6); // 1000 × 1.1 / 0.8
  });
  it('prices one weekly-style line by hand-checked numbers', () => {
    const r = estimate(input(), settings);
    const line = r.lines[0]!;
    expect(line.workHoursPerVisit).toBe(10);
    expect(line.travelHoursPerVisit).toBe(0.5);
    expect(line.costPerVisit).toBe(966); // 10.5 × 92
    expect(line.pricePerVisit).toBe(1328.25); // 966 × 1.1 / 0.8
    expect(r.crewHoursPerYear).toBe(315);
    expect(r.personHoursPerYear).toBe(630);
    expect(r.pricePerYear).toBe(39847.5);
    expect(r.marginPercent).toBe(20);
    expect(r.taxPerYear).toBe(1992.38);
    expect(r.pricePerVisitAverage).toBe(1328.25);
  });
  it('adds yearly increases over the term and options', () => {
    const r = estimate(input(), settings);
    expect(r.years.map((y) => y.price)).toEqual([39847.5, 41042.93, 42274.21]);
    expect(r.basePriceTotal).toBe(123164.64);
    expect(r.withOptionsTotal).toBe(166707.08); // + year 4 at 3% a year
  });
  it('pro-rates a part year', () => {
    expect(termYears(12000, 18, 0).map((y) => [y.months, y.price])).toEqual([[12, 12000], [6, 6000]]);
  });
  it('applies the minimum per visit and says so', () => {
    const r = estimate(input({ lines: [{ id: 'b', task: 'trimming', label: 'Edge', quantity: 100, visitsPerYear: 10, sites: 2, rateOverride: 500, note: '' }] }), { ...settings, minimumPerVisit: 400 });
    expect(r.lines[0]!.pricePerVisit).toBe(800);
    expect(r.lines[0]!.minimumApplied).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/minimum per visit/);
  });
  it('warns about starting rates, empty lines and a zero wage', () => {
    const r = estimate(input({ lines: [{ id: 'c', task: 'mowing', label: '', quantity: 1000, visitsPerYear: 10, sites: 1, rateOverride: null, note: '' }, { id: 'd', task: 'beds', label: 'Beds', quantity: 0, visitsPerYear: 5, sites: 1, rateOverride: null, note: '' }] }), { ...settings, hourlyWage: 0 });
    const text = r.warnings.join('\n');
    expect(text).toMatch(/starting production rate of 2000/);
    expect(text).toMatch(/“Beds” has no quantity/);
    expect(text).toMatch(/wage is zero/);
  });
  it('uses the company rate over the starting point, and an override over both', () => {
    const own = { ...settings, rates: { mowing: 4000 } };
    const line = { id: 'e', task: 'mowing' as const, label: '', quantity: 8000, visitsPerYear: 1, sites: 1, rateOverride: null, note: '' };
    expect(estimate(input({ lines: [line] }), own).lines[0]!.workHoursPerVisit).toBe(2);
    expect(estimate(input({ lines: [{ ...line, rateOverride: 1000 }] }), own).lines[0]!.workHoursPerVisit).toBe(8);
  });
  it('counts no cost or travel for a line with no quantity', () => {
    const r = estimate(input({ lines: [{ id: 'a', task: 'mowing', label: '', quantity: 20000, visitsPerYear: 30, sites: 1, rateOverride: 2000, note: '' }, { id: 'z', task: 'beds', label: '', quantity: 0, visitsPerYear: 15, sites: 14, rateOverride: null, note: '' }] }), settings);
    expect(r.lines[1]!.costPerYear).toBe(0);
    expect(r.crewHoursPerYear).toBe(315);
    expect(r.marginPercent).toBe(20);
  });
  it('is empty and quiet with no lines', () => {
    const r = estimate(input({ lines: [] }), settings);
    expect(r.pricePerYear).toBe(0);
    expect(r.marginPercent).toBe(0);
    expect(r.warnings[0]).toMatch(/no lines/);
  });
});

describe('suggested lines', () => {
  it('builds lines from a notice with turf, beds and a hedge', () => {
    const terms = readContractTerms(
      'The season is April to October. Turf shall be mowed weekly, shrub beds weeded every two weeks. There are 8 sites. Turf area is approximately 3 hectares; shrub beds 1,200 m2; hedges 400 linear metres. Hedges trimmed twice a year.',
    );
    const lines = suggestLines(terms);
    const byTask = Object.fromEntries(lines.map((l) => [l.task, l]));
    expect(byTask.mowing).toMatchObject({ quantity: 30000, visitsPerYear: 30, sites: 8 });
    expect(byTask.beds).toMatchObject({ quantity: 1200, visitsPerYear: 15 });
    expect(suggestLines(null)).toEqual([]);
  });
});
