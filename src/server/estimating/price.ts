import { TASKS, type EstimateInput, type EstimateLine, type EstimateLineResult, type EstimateResult, type EstimateYear, type EstimatingSettings } from '../../shared/estimating.js';

/**
 * Turns quantities and visit counts into hours, cost and price.
 * Pure arithmetic: no I/O, no clock. Money is rounded to the cent only when a
 * result is built, never in between.
 */

const cents = (n: number) => Math.round(n * 100) / 100;
const hours = (n: number) => Math.round(n * 100) / 100;

/** Units a crew gets done in an hour for a line: its own override, else the company's rate, else the starting point. */
export function rateFor(line: EstimateLine, settings: EstimatingSettings): { rate: number; isDefault: boolean } {
  if (line.rateOverride) return { rate: line.rateOverride, isDefault: false };
  const own = settings.rates[line.task];
  if (own) return { rate: own, isDefault: false };
  return { rate: TASKS[line.task].defaultRate, isDefault: true };
}

/** What one crew hour costs: everyone's loaded wages plus equipment. */
export function crewHourCost(settings: EstimatingSettings): number {
  const labour = settings.crewSize * settings.hourlyWage * (1 + settings.labourBurdenPercent / 100);
  return labour + settings.equipmentPerCrewHour;
}

/** Price that leaves `marginPercent` of the price as profit once overhead is covered. */
export function priceFromCost(cost: number, settings: EstimatingSettings): number {
  const withOverhead = cost * (1 + settings.overheadPercent / 100);
  const share = 1 - settings.marginPercent / 100;
  return share > 0 ? withOverhead / share : withOverhead;
}

function priceLine(line: EstimateLine, settings: EstimatingSettings): EstimateLineResult {
  const { rate, isDefault } = rateFor(line, settings);
  // A line with nothing to do adds neither cost nor price, so no travel is counted for it either.
  const active = line.quantity > 0;
  const work = active ? line.quantity / rate : 0;
  const travel = active ? (line.sites * settings.travelMinutesPerSite) / 60 : 0;
  const hourCost = crewHourCost(settings);
  const costPerVisit = (work + travel) * hourCost;
  const wanted = priceFromCost(costPerVisit, settings);
  const minimum = settings.minimumPerVisit * line.sites;
  const minimumApplied = line.quantity > 0 && wanted < minimum;
  const pricePerVisit = line.quantity > 0 ? Math.max(wanted, minimum) : 0;
  return {
    id: line.id,
    label: line.label || TASKS[line.task].label,
    rateUsed: rate,
    rateIsDefault: isDefault,
    workHoursPerVisit: hours(work),
    travelHoursPerVisit: hours(travel),
    crewHoursPerYear: hours((work + travel) * line.visitsPerYear),
    costPerVisit: cents(costPerVisit),
    pricePerVisit: cents(pricePerVisit),
    visitsPerYear: line.visitsPerYear,
    costPerYear: cents(costPerVisit * line.visitsPerYear),
    pricePerYear: cents(pricePerVisit * line.visitsPerYear),
    minimumApplied,
  };
}

/** Price for each year of a term; later years rise by the yearly increase, and a last part-year is pro-rated. */
export function termYears(firstYearPrice: number, months: number, yearlyIncreasePercent: number, startYear = 1): EstimateYear[] {
  const out: EstimateYear[] = [];
  let remaining = months;
  let year = startYear;
  while (remaining > 0 && out.length < 20) {
    const m = Math.min(12, remaining);
    const price = firstYearPrice * (1 + yearlyIncreasePercent / 100) ** (year - 1) * (m / 12);
    out.push({ year, months: m, price: cents(price) });
    remaining -= m;
    year += 1;
  }
  return out;
}

export function estimate(input: EstimateInput, settings: EstimatingSettings): EstimateResult {
  const warnings: string[] = [];
  const lines = input.lines.map((l) => priceLine(l, settings));
  const crewHours = lines.reduce((s, l) => s + l.crewHoursPerYear, 0);
  const costYear = lines.reduce((s, l) => s + l.costPerYear, 0);
  const priceYear = lines.reduce((s, l) => s + l.pricePerYear, 0);
  const visits = lines.reduce((s, l) => s + l.visitsPerYear, 0);
  const costWithOverhead = costYear * (1 + settings.overheadPercent / 100);
  const margin = priceYear > 0 ? ((priceYear - costWithOverhead) / priceYear) * 100 : 0;

  for (const [i, line] of input.lines.entries()) {
    const r = lines[i]!;
    if (line.quantity <= 0) warnings.push(`“${r.label}” has no quantity yet, so it adds nothing to the price.`);
    else if (line.visitsPerYear <= 0) warnings.push(`“${r.label}” has no visits a year, so it adds nothing to the price.`);
    if (r.rateIsDefault && line.quantity > 0) warnings.push(`“${r.label}” uses a starting production rate of ${r.rateUsed} a crew hour. Set your own before relying on the price.`);
    if (r.minimumApplied) warnings.push(`“${r.label}” is priced at your minimum per visit, not by the work.`);
  }
  if (settings.hourlyWage === 0) warnings.push('The hourly wage is zero. Enter your crew’s real wage in your costs.');
  if (input.lines.length === 0) warnings.push('There are no lines yet. Add the work this contract asks for.');

  const years = termYears(priceYear, input.termMonths, settings.yearlyIncreasePercent);
  const option = input.optionMonths > 0 ? termYears(priceYear, input.optionMonths, settings.yearlyIncreasePercent, Math.ceil(input.termMonths / 12) + 1) : [];
  const base = years.reduce((s, y) => s + y.price, 0);
  return {
    lines,
    crewHoursPerYear: hours(crewHours),
    personHoursPerYear: hours(crewHours * settings.crewSize),
    costPerYear: cents(costYear),
    pricePerYear: cents(priceYear),
    pricePerVisitAverage: visits > 0 ? cents(priceYear / visits) : 0,
    marginPercent: Math.round(margin * 10) / 10,
    years,
    basePriceTotal: cents(base),
    withOptionsTotal: cents(base + option.reduce((s, y) => s + y.price, 0)),
    taxPerYear: cents((priceYear * settings.taxPercent) / 100),
    warnings,
  };
}
