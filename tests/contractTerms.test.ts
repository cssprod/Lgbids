import { describe, expect, it } from 'vitest';
import { maximumTermMonths, readContractTerms, seasonMonths } from '../src/server/matching/contractTerms.js';

// Invented notices in the style of municipal grounds-maintenance tenders.
const PARKS = `
Request for Proposals: Parks and Boulevard Grounds Maintenance
The District invites proposals for grounds maintenance of 14 parks and boulevards.
The term of the contract is three (3) years, with two (2) one-year options to renew at the District's sole discretion.
The mowing season runs from April 1 to October 31. Turf areas shall be mowed weekly during the season.
Shrub beds are to be weeded every two weeks. Litter shall be picked up twice a week at all sites.
Total turf area is approximately 12.5 hectares, plus 3,200 m2 of shrub beds and 1,850 linear metres of hedge.
There are 240 street trees to be watered. Proponents shall submit a schedule of prices showing a price per visit and an annual price.
Evaluation: Price 40%, Experience 25%, Work plan 20%, Safety 15%.
Prices are subject to annual CPI adjustment. The District may terminate the contract for convenience on 30 days notice.
`;

const ONE_OFF = `
Request for Quotation: Replace turf at the fire hall front lawn. Supply and install 450 m2 of sod. Work to be completed by June 30.
`;

describe('readContractTerms', () => {
  const t = readContractTerms(PARKS);

  it('recognises recurring maintenance and says why', () => {
    expect(t.recurring).toBe(true);
    expect(t.signals).toContain('a 3-year term');
    expect(t.signals).toContain('renewal options');
    expect(t.signals).toContain('a seasonal schedule');
  });
  it('reads the term and options with their source words', () => {
    expect(t.termMonths?.value).toBe(36);
    expect(t.termMonths?.source).toMatch(/three \(3\) years/);
    expect(t.optionCount?.value).toBe(2);
    expect(t.optionMonths).toBe(12);
    expect(maximumTermMonths(t)).toBe(60);
  });
  it('reads the season', () => {
    expect(t.season?.value).toEqual({ startMonth: 4, endMonth: 10 });
    expect(seasonMonths({ startMonth: 4, endMonth: 10 })).toBe(7);
    expect(seasonMonths({ startMonth: 11, endMonth: 2 })).toBe(4);
  });
  it('turns frequencies into visits per year using the season', () => {
    const mow = t.frequencies.find((f) => f.task === 'mowing');
    expect(mow?.text).toBe('weekly');
    expect(mow?.perYear).toBe(30); // 7 months × 4.33 weeks
    const weed = t.frequencies.find((f) => f.task === 'bed and shrub maintenance');
    expect(weed?.perYear).toBe(15);
    expect(t.frequencies.find((f) => f.task === 'litter pickup')?.perYear).toBe(61);
  });
  it('reads sites and quantities in square metres and metres', () => {
    expect(t.siteCount?.value).toBe(14);
    const area = t.quantities.filter((q) => q.unit === 'm2').map((q) => q.value);
    expect(area).toContain(125000);
    expect(area).toContain(3200);
    expect(t.quantities.find((q) => q.unit === 'm')?.value).toBe(1850);
    expect(t.quantities.find((q) => q.unit === 'count')).toMatchObject({ value: 240, what: 'street trees' });
  });
  it('reads how the price is asked for and how bids are judged', () => {
    expect(t.priceBasis?.value).toEqual(expect.arrayContaining(['unit_rates', 'per_visit', 'annual']));
    const weights = Object.fromEntries(t.evaluation.map((e) => [e.criterion, e.weight]));
    expect(weights).toMatchObject({ price: 40, experience: 25, 'work plan': 20, safety: 15 });
    expect(t.priceEscalation?.value.toLowerCase()).toContain('cpi');
    expect(t.terminationForConvenience?.source).toMatch(/for convenience/);
  });
  it('does not call a one-off job recurring', () => {
    const o = readContractTerms(ONE_OFF);
    expect(o.recurring).toBe(false);
    expect(o.termMonths).toBeNull();
    expect(o.frequencies).toEqual([]);
    expect(o.quantities[0]).toMatchObject({ value: 450, unit: 'm2' });
  });
  it('reads two tasks with their own rates in one sentence', () => {
    const x = readContractTerms('The season is April to October. Turf shall be mowed weekly during the season, shrub beds weeded every two weeks.');
    expect(x.frequencies.find((f) => f.task === 'mowing')?.perYear).toBe(30);
    expect(x.frequencies.find((f) => f.task === 'bed and shrub maintenance')?.perYear).toBe(15);
  });
  it('reads explicit visit counts and other wordings', () => {
    const x = readContractTerms('Contractor shall provide 26 cuts per year. This is a 24 month agreement for snow removal and ongoing maintenance of 6 sites. Sanding twice a year.');
    expect(x.frequencies.find((f) => f.task === 'mowing')?.perYear).toBe(26);
    expect(x.termMonths?.value).toBe(24);
    expect(x.siteCount?.value).toBe(6);
    expect(x.recurring).toBe(true);
  });
  it('leaves out what is not there', () => {
    const e = readContractTerms('');
    expect(e).toMatchObject({ recurring: false, termMonths: null, season: null, siteCount: null, priceBasis: null, evaluation: [] });
  });
});
