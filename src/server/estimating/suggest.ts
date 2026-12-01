import type { ContractTerms } from '../../shared/schemas.js';
import { TASKS, type EstimateLine, type TaskKey } from '../../shared/estimating.js';

/** The task in the catalogue a frequency read from a notice belongs to. */
const TASK_FOR: Record<string, TaskKey> = {
  mowing: 'mowing',
  'trimming and edging': 'trimming',
  'bed and shrub maintenance': 'beds',
  'litter pickup': 'litter',
  irrigation: 'irrigation',
  sweeping: 'litter',
  'snow and ice': 'snow',
  'leaf clean-up': 'leaves',
  fertilizing: 'fertilizing',
};

const TURF = /turf|lawn|grass|sod|field/;
const BEDS = /bed|shrub|planting/;
const HEDGE = /hedge/;

/**
 * A first set of estimate lines from what the notice says: one line per task
 * with a visit count, quantities filled in where an area or length matches.
 * Every number is a suggestion for a person to check against the documents.
 */
export function suggestLines(terms: ContractTerms | null | undefined): EstimateLine[] {
  if (!terms) return [];
  const area = (re: RegExp) => terms.quantities.find((q) => q.unit === 'm2' && re.test(q.what))?.value;
  const turf = area(TURF);
  const beds = area(BEDS);
  const anyArea = terms.quantities.find((q) => q.unit === 'm2')?.value;
  const hedge = terms.quantities.find((q) => q.unit === 'm' && HEDGE.test(q.what))?.value ?? terms.quantities.find((q) => q.unit === 'm')?.value;
  const sites = terms.siteCount?.value ?? 1;

  const out: EstimateLine[] = [];
  for (const [i, f] of terms.frequencies.entries()) {
    const key = TASK_FOR[f.task];
    if (!key || out.some((l) => l.task === key)) continue;
    let quantity = 0;
    if (key === 'mowing') quantity = turf ?? anyArea ?? 0;
    else if (key === 'beds') quantity = beds ?? 0;
    else if (key === 'trimming') quantity = hedge ?? 0;
    else if (key === 'litter' || key === 'snow' || key === 'leaves') quantity = turf ?? anyArea ?? 0;
    out.push({
      id: `s${i + 1}`,
      task: key,
      label: TASKS[key].label,
      quantity: Math.round(quantity),
      visitsPerYear: f.perYear ?? 0,
      sites,
      rateOverride: null,
      note: `From the notice: “${f.text}”`,
    });
  }
  return out;
}
