import './zodConfig.js';
import { z } from 'zod';
import type { Rate } from './schemas.js';

/**
 * Scope items and line-item pricing estimator (Wave 3).
 *
 * Guardrail: estimates are working calculations for the estimator only.
 * Nothing in this module ever sets `priceTotal` or ticks a checklist item;
 * the user explicitly applies an estimate total to a bid when ready.
 */

export const scopeItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(300),
  site: z.string().trim().max(160).default(''),
  quantity: z.number().min(0).max(1_000_000).nullable().default(null),
  unit: z.string().trim().max(40).default(''),
  frequency: z.string().trim().max(80).default(''),
});
export type ScopeItem = z.infer<typeof scopeItemSchema>;

export const estimateLineSchema = z.object({
  id: z.string().trim().min(1).max(64),
  item: z.string().trim().max(300).default(''),
  unit: z.string().trim().max(40).default(''),
  qty: z.number().min(0).max(1_000_000).default(1),
  rate: z.number().min(0).max(10_000_000).default(0),
  /** Optional internal note (never copied into customer price notes). */
  notes: z.string().trim().max(500).default(''),
});
export type EstimateLine = z.infer<typeof estimateLineSchema>;

/** Round a CAD dollar figure to two decimal places without floating-point drift. */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Subtotal for a single estimate line (qty * rate, rounded to cents). */
export function lineSubtotal(line: Pick<EstimateLine, 'qty' | 'rate'>): number {
  const qty = Number.isFinite(line.qty) ? Math.max(0, line.qty) : 0;
  const rate = Number.isFinite(line.rate) ? Math.max(0, line.rate) : 0;
  return roundMoney(qty * rate);
}

/** Sum of all line-item subtotals, rounded to cents. */
export function estimateTotal(lines: readonly Pick<EstimateLine, 'qty' | 'rate'>[]): number {
  let sum = 0;
  for (const line of lines) sum += lineSubtotal(line);
  return roundMoney(sum);
}

/**
 * Customer-safe plain-text breakdown suitable for pasting into `priceNotes`.
 * Private `notes` on each line are intentionally omitted so internal costs or
 * assumptions never leak to the buyer.
 */
export function formatEstimateBreakdown(lines: readonly EstimateLine[]): string {
  const valid = lines.filter((l) => l.item.trim() !== '' && (l.qty > 0 || l.rate > 0));
  if (valid.length === 0) return '';
  const fmt = (n: number) =>
    n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows = valid.map((l) => {
    const unit = l.unit.trim() ? ` ${l.unit.trim()}` : '';
    const sub = lineSubtotal(l);
    return `- ${l.item.trim()}: ${l.qty}${unit} × ${fmt(l.rate)} = ${fmt(sub)}`;
  });
  rows.push(`Subtotal (before GST): ${fmt(estimateTotal(valid))}`);
  return rows.join('\n');
}

function normUnit(u: string): string {
  return u.trim().toLowerCase().replace(/^per\s+/, '').replace(/s$/, '');
}

/** Match a scope item against the company's rate sheet by unit or keyword overlap. */
function matchRate(scope: ScopeItem, rates: readonly Rate[]): Rate | null {
  if (rates.length === 0) return null;
  const desc = scope.description.toLowerCase();
  const scopeUnit = normUnit(scope.unit);
  let best: { rate: Rate; score: number } | null = null;
  for (const r of rates) {
    if (!r.label.trim() || r.rate <= 0) continue;
    let score = 0;
    const words = r.label
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    for (const w of words) {
      if (desc.includes(w)) score += 2;
    }
    if (scopeUnit && normUnit(r.unit) === scopeUnit) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { rate: r, score };
  }
  return best?.rate ?? null;
}

/**
 * Convert parsed or hand-entered scope items into editable working estimate lines.
 * Leaves rates at 0 when no company rate matches so the estimator fills them in.
 */
export function buildEstimateFromScope(scopeItems: readonly ScopeItem[], rates: readonly Rate[]): EstimateLine[] {
  return scopeItems.map((s, idx) => {
    const matched = matchRate(s, rates);
    const labelParts = [s.description.trim(), s.site.trim() ? `(${s.site.trim()})` : '', s.frequency.trim() ? `— ${s.frequency.trim()}` : ''].filter(Boolean);
    return {
      id: `est-${s.id || idx + 1}`,
      item: labelParts.join(' '),
      unit: s.unit.trim() || matched?.unit.trim() || 'lump sum',
      qty: s.quantity !== null && s.quantity > 0 ? s.quantity : 1,
      rate: matched ? matched.rate : 0,
      notes: matched ? `Suggested from rate: ${matched.label}` : '',
    };
  });
}

/** Create a blank editable estimate line with a unique client id. */
export function newEstimateLine(seed = Date.now()): EstimateLine {
  return {
    id: `line-${seed}-${Math.random().toString(36).slice(2, 6)}`,
    item: '',
    unit: 'hour',
    qty: 1,
    rate: 0,
    notes: '',
  };
}
