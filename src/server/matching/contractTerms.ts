import type { ContractFrequency, ContractQuantity, ContractTerms, EvaluationCriterion } from '../../shared/schemas.js';
import { collapse } from '../util/text.js';

/**
 * Reads what a notice says about a recurring contract: how long it runs, the
 * season, how often each task is done, how many sites and how big they are,
 * how the price is asked for and how bids are judged.
 *
 * Pure text matching. Every value keeps the words it came from so a person
 * can check it, and anything unclear is left out rather than guessed.
 */

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
};
const NUM = '(?:\\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

function toNumber(word: string): number | null {
  const w = word.toLowerCase();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}

function monthIndex(name: string): number {
  const key = name.toLowerCase().slice(0, 3);
  return MONTHS.findIndex((m) => m.startsWith(key)) + 1;
}

/** The words around a match, tidied, for showing where a value came from. */
function around(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 50);
  const end = Math.min(text.length, index + length + 70);
  return `${start > 0 ? '…' : ''}${collapse(text.slice(start, end))}${end < text.length ? '…' : ''}`;
}

function sentenceAt(text: string, index: number): string {
  const before = text.lastIndexOf('.', index);
  const after = text.indexOf('.', index);
  return collapse(text.slice(before === -1 ? 0 : before + 1, after === -1 ? text.length : after + 1));
}

function readTerm(text: string): Pick<ContractTerms, 'termMonths'> {
  const patterns: RegExp[] = [
    new RegExp(`\\b(${NUM})\\s*(?:\\(\\d+\\)\\s*)?[- ]?(year|month)s?[- ](?:initial )?(?:term|contract|agreement|period)\\b`, 'i'),
    new RegExp(`\\b(?:term|duration|period)\\b[^.\\n]{0,50}?\\b(?:of|is|will be|shall be|for)\\s+(?:(?:approximately|a minimum of|up to)\\s+)?(${NUM})\\s*(?:\\(\\d+\\)\\s*)?[- ]?(year|month)s?\\b`, 'i'),
    new RegExp(`\\b(?:for|over)\\s+(?:a (?:period|term) of\\s+)?(${NUM})\\s*(?:\\(\\d+\\)\\s*)?[- ]?(year|month)s?\\b[^.\\n]{0,30}(?:term|contract|agreement)`, 'i'),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const n = toNumber(m[1]!);
    if (n === null || n <= 0) continue;
    const months = /year/i.test(m[2]!) ? n * 12 : n;
    if (months > 120) continue;
    return { termMonths: { value: months, source: around(text, m.index, m[0].length) } };
  }
  return { termMonths: null };
}

function readOptions(text: string): Pick<ContractTerms, 'optionCount' | 'optionMonths'> {
  // "two (2) one-year options", "up to two additional one-year renewals", "options to renew for two additional 1-year terms"
  const re = new RegExp(
    `\\b(${NUM})\\s*(?:\\(\\d+\\)\\s*)?(?:additional |optional |further |successive )*(?:(${NUM})[- ]?(year|month)[- ]?)?(?:option|renewal|extension)s?\\b`,
    'i',
  );
  const m = re.exec(text);
  if (m) {
    const count = toNumber(m[1]!);
    if (count !== null && count > 0 && count <= 10) {
      const length = m[2] && m[3] ? toNumber(m[2]) : null;
      const months = length !== null ? (/year/i.test(m[3]!) ? length * 12 : length) : null;
      return { optionCount: { value: count, source: around(text, m.index, m[0].length) }, optionMonths: months };
    }
  }
  const alt = new RegExp(`\\boption(?:s)? to (?:renew|extend)[^.\\n]{0,40}?(${NUM})\\s*(?:\\(\\d+\\)\\s*)?(?:additional )?[- ]?(year|month)`, 'i').exec(text);
  if (alt) {
    const length = toNumber(alt[1]!);
    if (length !== null) return { optionCount: { value: 1, source: around(text, alt.index, alt[0].length) }, optionMonths: /year/i.test(alt[2]!) ? length * 12 : length };
  }
  return { optionCount: null, optionMonths: null };
}

function readSeason(text: string): ContractTerms['season'] {
  const re = new RegExp(`\\b${MONTH_RE}\\.?\\s*(?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:,\\s*\\d{4})?\\s*)?(?:to|through|thru|until|and|[-–—])\\s*${MONTH_RE}\\b`, 'gi');
  for (const m of text.matchAll(re)) {
    const sentence = sentenceAt(text, m.index);
    if (!/season|growing|mow|mowing|maintenance|service|visits?|turf|grass|sweeping|schedule/i.test(sentence)) continue;
    const startMonth = monthIndex(m[1]!);
    const endMonth = monthIndex(m[2]!);
    if (startMonth && endMonth && startMonth !== endMonth) return { value: { startMonth, endMonth }, source: around(text, m.index, m[0].length) };
  }
  return null;
}

/** Whole months in a season, counting both ends and wrapping over the new year. */
export function seasonMonths(season: { startMonth: number; endMonth: number }): number {
  const { startMonth, endMonth } = season;
  return endMonth >= startMonth ? endMonth - startMonth + 1 : 12 - startMonth + 1 + endMonth;
}

const WEEKS_PER_MONTH = 4.33;

const TASKS: { task: string; re: string }[] = [
  { task: 'mowing', re: 'mow(?:ing|ed|s)?|lawn cuts?|grass cutting|turf (?:cutting|maintenance)|cuts?' },
  { task: 'trimming and edging', re: 'trimming|edging|string[- ]?trimm(?:ing|er)|whipper' },
  { task: 'bed and shrub maintenance', re: 'weed(?:ing|ed|s)?|shrub beds?|bed (?:care|maintenance)|shrub (?:bed )?maintenance|prun(?:ing|ed)|hedges?' },
  { task: 'litter pickup', re: 'litter|garbage|waste (?:pick[- ]?up|collection)|debris' },
  { task: 'irrigation', re: 'irrigation|sprinkler' },
  { task: 'sweeping', re: 'sweeping|blowing' },
  { task: 'snow and ice', re: 'snow|ice control|salting|sanding' },
  { task: 'leaf clean-up', re: 'leaf|leaves|fall clean[- ]?up' },
  { task: 'fertilizing', re: 'fertili[sz](?:ing|ation|er)|aerat(?:ing|ion)|overseed' },
];

const INTERVALS: { re: RegExp; perWeek: number | null; perYear?: number; label: string }[] = [
  { re: /\btwice (?:a|per|each) week\b|\b2 (?:times|x) (?:a|per) week\b/i, perWeek: 2, label: 'twice a week' },
  { re: /\bweekly\b|\bonce (?:a|per|each) week\b|\bevery week\b|\bper week\b/i, perWeek: 1, label: 'weekly' },
  { re: /\bbi-?weekly\b|\bfortnightly\b|\bevery (?:two|2) weeks\b|\bevery other week\b|\bonce every two weeks\b/i, perWeek: 0.5, label: 'every two weeks' },
  { re: /\bevery (?:ten|10) days\b/i, perWeek: 0.7, label: 'every ten days' },
  { re: /\bevery (?:three|3) weeks\b/i, perWeek: 1 / 3, label: 'every three weeks' },
  { re: /\bmonthly\b|\bonce (?:a|per|each) month\b|\bevery month\b/i, perWeek: null, perYear: 12, label: 'monthly' },
  { re: /\bquarterly\b|\bfour times (?:a|per) year\b/i, perWeek: null, perYear: 4, label: 'quarterly' },
  { re: /\btwice (?:a|per|each) year\b|\bsemi-?annual(?:ly)?\b/i, perWeek: null, perYear: 2, label: 'twice a year' },
  { re: /\bannual(?:ly)?\b|\bonce (?:a|per|each) year\b|\bevery year\b/i, perWeek: null, perYear: 1, label: 'once a year' },
];

function readFrequencies(text: string, season: ContractTerms['season']): ContractFrequency[] {
  const out: ContractFrequency[] = [];
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map(collapse).filter(Boolean);
  const seasonWeeks = season ? seasonMonths(season.value) * WEEKS_PER_MONTH : null;
  for (const sentence of sentences) {
    for (const { task, re } of TASKS) {
      const taskRe = new RegExp(`\\b(?:${re})\\b`, 'i');
      if (!taskRe.test(sentence)) continue;
      if (out.some((f) => f.task === task && f.source === sentence)) continue;
      // "mowed weekly, shrub beds weeded every two weeks": read each task against its own clause when it has a rate of its own.
      const clause = sentence.split(/[,;]/).find((c) => taskRe.test(c) && (INTERVALS.some((i) => i.re.test(c)) || /\b\d{1,3}\s*(?:cuts?|mows?|visits?|times)\b|\bevery \d{1,2} days\b/i.test(c)));
      const scope = clause ?? sentence;

      // An explicit count: "26 cuts", "a minimum of 20 visits".
      const count = new RegExp(`\\b(\\d{1,3})\\s*(?:cuts?|mows?|mowings?|visits?|services?|applications?|occasions?|times)\\b`, 'i').exec(scope);
      if (count) {
        const n = Number(count[1]);
        if (n >= 1 && n <= 400) {
          out.push({ task, text: count[0], perYear: n, source: sentence.slice(0, 220) });
          continue;
        }
      }
      const every = /\bevery (\d{1,2}) days\b/i.exec(scope);
      if (every && seasonWeeks) {
        out.push({ task, text: every[0], perYear: Math.round((seasonWeeks * 7) / Number(every[1])), source: sentence.slice(0, 220) });
        continue;
      }
      const interval = INTERVALS.find((i) => i.re.test(scope));
      if (interval) {
        let perYear: number | null = interval.perYear ?? null;
        if (perYear === null && interval.perWeek !== null && seasonWeeks) perYear = Math.round(interval.perWeek * seasonWeeks);
        out.push({ task, text: interval.label, perYear, source: sentence.slice(0, 220) });
      }
    }
    if (out.length >= 12) break;
  }
  return out;
}

const AREA_UNITS: { re: string; factor: number; unit: 'm2' | 'm' }[] = [
  { re: 'hectares?|ha', factor: 10_000, unit: 'm2' },
  { re: 'acres?|ac', factor: 4046.86, unit: 'm2' },
  { re: 'm2|m²|sq\\.? ?m|sq\\.? ?metres?|sq\\.? ?meters?|square metres?|square meters?', factor: 1, unit: 'm2' },
  { re: 'sq\\.? ?ft|sf|square feet|square foot|ft2|ft²', factor: 0.092903, unit: 'm2' },
  { re: 'lin(?:ear)?\\.? ?(?:m|metres?|meters?)|l\\.?m\\.?|linear metres?|linear meters?', factor: 1, unit: 'm' },
  { re: 'km|kilomet(?:re|er)s?', factor: 1000, unit: 'm' },
  { re: 'lin(?:ear)?\\.? ?(?:ft|feet)|linear (?:feet|foot)', factor: 0.3048, unit: 'm' },
];

function readQuantities(text: string): ContractQuantity[] {
  const out: ContractQuantity[] = [];
  for (const { re, factor, unit } of AREA_UNITS) {
    const rx = new RegExp(`(?<![\\w.])(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(?:${re})(?![a-z0-9])`, 'gi');
    for (const m of text.matchAll(rx)) {
      const n = Number(m[1]!.replace(/,/g, ''));
      if (!Number.isFinite(n) || n <= 0) continue;
      const value = Math.round(n * factor * 100) / 100;
      const sentence = sentenceAt(text, m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
      const NOUN = /\b(turf|lawn|grass|sod|hedges?|beds?|shrubs?|planting|paving|sidewalks?|trails?|pathways?|boulevards?|fields?)\b/g;
      // "12 ha of turf" names it after the number; "shrub beds 1,200 m2" names it before.
      const before = text.slice(Math.max(0, m.index - 30), m.index).toLowerCase().split(/[.;]/).pop() ?? '';
      const what = /\b(?:of )?(turf|lawn|grass|sod|hedges?|beds?|shrubs?|planting|paving|sidewalks?|trails?|pathways?|boulevards?|fields?)\b/.exec(after.split(/[.;]/)[0] ?? '')?.[1] ?? [...before.matchAll(NOUN)].pop()?.[1] ?? '';
      if (out.some((q) => q.value === value && q.unit === unit)) continue;
      out.push({ value, unit, what, source: collapse(sentence).slice(0, 220) });
      if (out.length >= 12) return out;
    }
  }
  const trees = new RegExp(`\\b(\\d{1,5})\\s*(?:\\(\\d+\\)\\s*)?(trees|street trees|boulevard trees|planters|hanging baskets|benches|bins|receptacles)\\b`, 'gi');
  for (const m of text.matchAll(trees)) {
    out.push({ value: Number(m[1]), unit: 'count', what: m[2]!.toLowerCase(), source: collapse(sentenceAt(text, m.index)).slice(0, 220) });
    if (out.length >= 12) break;
  }
  return out;
}

function readSiteCount(text: string): ContractTerms['siteCount'] {
  const re = new RegExp(`\\b(${NUM})\\s*(?:\\(\\d+\\)\\s*)?(?:separate |individual |different )?(sites|locations|parks|properties|facilities|buildings|boulevards|medians|sports ?fields|playing fields|fields)\\b`, 'i');
  const m = re.exec(text);
  if (!m) return null;
  const n = toNumber(m[1]!);
  if (n === null || n < 1 || n > 500) return null;
  return { value: n, source: around(text, m.index, m[0].length) };
}

function readPriceBasis(text: string): ContractTerms['priceBasis'] {
  const found = new Set<'annual' | 'per_visit' | 'unit_rates' | 'hourly'>();
  let first = Infinity;
  const check = (kind: 'annual' | 'per_visit' | 'unit_rates' | 'hourly', re: RegExp) => {
    const m = re.exec(text);
    if (m) {
      found.add(kind);
      first = Math.min(first, m.index);
    }
  };
  check('unit_rates', /\bunit (?:price|rate)s?\b|\bschedule of (?:prices|rates|quantities)\b|\bprice schedule\b|\bpricing schedule\b/i);
  check('per_visit', /\bper (?:visit|cut|mow(?:ing)?|occurrence|service)\b|\bprice per visit\b/i);
  check('annual', /\b(?:annual|yearly) (?:price|cost|fee|total|amount)\b|\bprice per (?:year|annum)\b|\bper annum\b|\blump sum\b.{0,40}\b(?:year|annual)\b/i);
  check('hourly', /\bhourly rates?\b|\brate per hour\b|\bper hour\b/i);
  if (found.size === 0) return null;
  return { value: [...found], source: around(text, first, 40) };
}

const CRITERIA = 'price|cost|fee|experience|qualifications?|references?|methodology|approach|work plan|safety|environment(?:al)?|sustainab\\w+|schedule|local\\w*|equipment|team|staffing|understanding|proposal quality|interview';

function readEvaluation(text: string): EvaluationCriterion[] {
  const out: EvaluationCriterion[] = [];
  const forward = new RegExp(`\\b(${CRITERIA})\\b[^.\\n%]{0,40}?[-:–(]?\\s*(\\d{1,3})\\s*(%|points|pts|marks)`, 'gi');
  const backward = new RegExp(`\\b(\\d{1,3})\\s*(%|points|pts|marks)\\s*[-:–)]?\\s*(?:for |–\\s*)?(${CRITERIA})\\b`, 'gi');
  const add = (criterion: string, weight: number, unit: string, index: number, length: number) => {
    if (weight < 1 || weight > 100) return;
    const name = criterion.toLowerCase();
    if (out.some((c) => c.criterion === name)) return;
    out.push({ criterion: name, weight, unit: unit === '%' ? '%' : 'points', source: around(text, index, length) });
  };
  for (const m of text.matchAll(forward)) add(m[1]!, Number(m[2]), m[3]!, m.index, m[0].length);
  for (const m of text.matchAll(backward)) add(m[3]!, Number(m[1]), m[2]!, m.index, m[0].length);
  return out.slice(0, 10);
}

function readEscalation(text: string): ContractTerms['priceEscalation'] {
  const m = /\b(?:CPI|consumer price index)\b|\bprice (?:adjustment|escalation)\b|\bannual (?:price )?(?:increase|adjustment)s?\b|\bescalat(?:ion|e)\b/i.exec(text);
  return m ? { value: collapse(m[0]), source: around(text, m.index, m[0].length) } : null;
}

function readTermination(text: string): ContractTerms['terminationForConvenience'] {
  const m = /\bterminat\w+[^.\n]{0,80}?(?:for convenience|without cause|(?:\d+|thirty|sixty|ninety)[- ]days?'? (?:written )?notice)/i.exec(text);
  return m ? { value: collapse(m[0]), source: around(text, m.index, m[0].length) } : null;
}

const MAINTENANCE_WORDS = /\b(?:maintenance|grounds keeping|groundskeeping|grounds care|greenskeeping|turf care|landscap\w+ services|janitorial|mowing|snow removal|snow clearing|horticultural services)\b/i;

/** Read the contract terms out of a notice's text (title, description and any bid documents). */
export function readContractTerms(input: string): ContractTerms {
  const text = input.replace(/[ \t]+/g, ' ');
  const { termMonths } = readTerm(text);
  const { optionCount, optionMonths } = readOptions(text);
  const season = readSeason(text);
  const frequencies = readFrequencies(text, season);

  const signals: string[] = [];
  if (termMonths && termMonths.value >= 12) signals.push(`a ${termMonths.value / 12 === Math.round(termMonths.value / 12) ? `${termMonths.value / 12}-year` : `${termMonths.value}-month`} term`);
  if (optionCount) signals.push('renewal options');
  if (frequencies.length > 0) signals.push('repeat visits');
  if (season) signals.push('a seasonal schedule');
  if (/\b(?:multi-?year|annual (?:maintenance )?contract|ongoing|as and when required|standing offer|term contract|routine maintenance|regular maintenance)\b/i.test(text)) signals.push('ongoing-work wording');
  const maintenance = MAINTENANCE_WORDS.test(text);
  // Maintenance wording alone is not enough; it needs a schedule or a term as well.
  const recurring = signals.length >= 2 || (signals.length >= 1 && maintenance && (frequencies.length > 0 || (termMonths?.value ?? 0) >= 12));

  return {
    recurring,
    signals,
    termMonths,
    optionCount,
    optionMonths,
    season,
    frequencies,
    siteCount: readSiteCount(text),
    quantities: readQuantities(text),
    priceBasis: readPriceBasis(text),
    evaluation: readEvaluation(text),
    priceEscalation: readEscalation(text),
    terminationForConvenience: readTermination(text),
  };
}

/** Months the contract could run if every option is taken, or null when the term is unknown. */
export function maximumTermMonths(terms: ContractTerms): number | null {
  if (!terms.termMonths) return null;
  const options = terms.optionCount && terms.optionMonths ? terms.optionCount.value * terms.optionMonths : 0;
  return terms.termMonths.value + options;
}
