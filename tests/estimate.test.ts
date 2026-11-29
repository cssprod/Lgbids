import { afterEach, describe, expect, it } from 'vitest';
import {
  buildEstimateFromScope,
  estimateTotal,
  formatEstimateBreakdown,
  lineSubtotal,
  newEstimateLine,
  roundMoney,
  type EstimateLine,
  type ScopeItem,
} from '../src/shared/estimate.js';
import type { Rate } from '../src/shared/schemas.js';
import { closeHarnesses, createApp, harness, seedOpportunity } from './helpers/apiHarness.js';

afterEach(closeHarnesses);

describe('scope & estimate pricing math (Wave 3)', () => {
  it('computes subtotals and grand totals with cent-accurate rounding', () => {
    expect(roundMoney(10.005)).toBe(10.01);
    expect(roundMoney(Number.NaN)).toBe(0);
    expect(lineSubtotal({ qty: 3, rate: 145.333 })).toBe(436);
    expect(lineSubtotal({ qty: -5, rate: 100 })).toBe(0);

    const lines: EstimateLine[] = [
      { id: '1', item: 'Mowing', unit: 'acre', qty: 12.5, rate: 165, notes: '' },
      { id: '2', item: 'Mulch', unit: 'cu yd', qty: 40, rate: 118.25, notes: 'Internal margin 28%' },
    ];
    expect(estimateTotal(lines)).toBe(6792.5);
  });

  it('formats a customer-safe breakdown that omits internal notes', () => {
    const lines: EstimateLine[] = [
      { id: '1', item: 'Boulevard mowing', unit: 'visit', qty: 16, rate: 420, notes: 'CONFIDENTIAL COST $240' },
      { id: '2', item: '', unit: 'hour', qty: 2, rate: 80, notes: '' },
    ];
    const text = formatEstimateBreakdown(lines);
    expect(text).toContain('Boulevard mowing: 16 visit');
    expect(text).toContain('$6,720.00');
    expect(text).toContain('Subtotal (before GST)');
    expect(text).not.toContain('CONFIDENTIAL');
  });

  it('returns empty string when no valid lines exist', () => {
    expect(formatEstimateBreakdown([])).toBe('');
    expect(formatEstimateBreakdown([newEstimateLine()])).toBe('');
  });

  it('builds editable estimate lines from scope items matched against profile rates', () => {
    const scope: ScopeItem[] = [
      { id: 's1', description: 'Commercial turf mowing on arterial medians', site: 'Saanich', quantity: 24, unit: 'acre', frequency: 'Bi-weekly' },
      { id: 's2', description: 'Custom boulder placement', site: 'Park entrance', quantity: null, unit: 'lump sum', frequency: '' },
    ];
    const rates: Rate[] = [
      { label: 'Commercial turf mowing', unit: 'acre', rate: 165 },
      { label: 'Foreman with truck', unit: 'hour', rate: 98 },
    ];
    const lines = buildEstimateFromScope(scope, rates);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ unit: 'acre', qty: 24, rate: 165 });
    expect(lines[0]!.item).toContain('Saanich');
    expect(lines[0]!.item).toContain('Bi-weekly');
    // Unmatched item leaves rate at 0 for explicit human entry.
    expect(lines[1]).toMatchObject({ unit: 'lump sum', qty: 1, rate: 0 });
  });
});

describe('estimate persistence & priceTotal guardrail', () => {
  it('saves estimateLines on an application without ever auto-filling priceTotal', async () => {
    const h = await harness();
    const oppId = seedOpportunity(h.deps, { title: 'Saanich Boulevard Maintenance' });
    const app = createApp(h.deps, oppId, 'needs_input');
    expect(app.priceTotal).toBeNull();

    const lines: EstimateLine[] = [
      { id: 'e1', item: 'Turf mowing', unit: 'acre', qty: 20, rate: 150, notes: '' },
      { id: 'e2', item: 'Mulch install', unit: 'cu yd', qty: 50, rate: 110, notes: '' },
    ];
    const patchRes = await h.app.inject({
      method: 'PATCH',
      url: `/api/applications/${app.id}`,
      payload: { estimateLines: lines },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json();
    expect(updated.estimateLines).toHaveLength(2);
    // CRITICAL GUARDRAIL: saving estimate lines MUST NEVER auto-fill priceTotal!
    expect(updated.priceTotal).toBeNull();
    expect(updated.status).toBe('needs_input');

    // Explicit user action sets priceTotal while preserving estimateLines.
    const applyRes = await h.app.inject({
      method: 'PATCH',
      url: `/api/applications/${app.id}`,
      payload: { priceTotal: estimateTotal(lines) },
    });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.json().priceTotal).toBe(8500);
    expect(applyRes.json().estimateLines).toHaveLength(2);
  });
});
