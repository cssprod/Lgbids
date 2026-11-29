import { useState } from 'react';
import {
  buildEstimateFromScope,
  estimateTotal,
  formatEstimateBreakdown,
  lineSubtotal,
  newEstimateLine,
  type EstimateLine,
  type ScopeItem,
} from '../../../shared/estimate.js';
import type { Rate } from '../../../shared/schemas.js';
import { formatMoney } from '../../format.js';
import { ConfirmDialog } from '../Dialog.js';
import { Icon } from '../Icon.js';
import { Section } from '../ui.js';

interface EstimateEditorProps {
  lines: EstimateLine[];
  rates: Rate[];
  scopeItems: ScopeItem[];
  currentPriceTotal: number | null;
  locked: boolean;
  onChangeLines: (lines: EstimateLine[]) => void;
  /** Explicit user-confirmed callback to copy calculated estimate into `priceTotal`. */
  onApplyTotal: (total: number) => void;
  /** Explicit user-initiated callback to append customer-safe breakdown to `priceNotes`. */
  onCopyBreakdown: (breakdown: string) => void;
}

/**
 * Interactive scope & line-item pricing editor (Wave 3).
 *
 * Guardrail: editing lines NEVER modifies `priceTotal` or ticks any checklist
 * item on its own. Applying the calculated total requires an explicit button
 * click and confirmation from the user.
 */
export function EstimateEditor({
  lines,
  rates,
  scopeItems,
  currentPriceTotal,
  locked,
  onChangeLines,
  onApplyTotal,
  onCopyBreakdown,
}: EstimateEditorProps) {
  const [selectedRateIdx, setSelectedRateIdx] = useState('');
  const [confirmApply, setConfirmApply] = useState(false);

  const total = estimateTotal(lines);
  const hasLines = lines.length > 0;
  const breakdown = formatEstimateBreakdown(lines);

  function updateLine(id: string, patch: Partial<EstimateLine>) {
    onChangeLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLine(id: string) {
    onChangeLines(lines.filter((l) => l.id !== id));
  }

  function addBlankLine() {
    onChangeLines([...lines, newEstimateLine()]);
  }

  function addFromRate(idxText: string) {
    setSelectedRateIdx('');
    const idx = Number(idxText);
    const rate = rates[idx];
    if (!rate) return;
    onChangeLines([
      ...lines,
      {
        id: `rate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        item: rate.label,
        unit: rate.unit || 'hour',
        qty: 1,
        rate: rate.rate,
        notes: '',
      },
    ]);
  }

  function populateFromScope() {
    if (scopeItems.length === 0) return;
    const generated = buildEstimateFromScope(scopeItems, rates);
    onChangeLines([...lines, ...generated]);
  }

  return (
    <Section
      title="Scope & working estimate"
      id="working-estimate"
      actions={
        !locked ? (
          <div className="button-row">
            {scopeItems.length > 0 ? (
              <button type="button" className="btn btn-secondary btn-small" onClick={populateFromScope}>
                Add from scope ({scopeItems.length})
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary btn-small" onClick={addBlankLine}>
              + Add line item
            </button>
          </div>
        ) : undefined
      }
    >
      <p className="muted small">
        Private working estimate for your team. Editing line items never fills the buyer’s <strong>Total price</strong> automatically — click{' '}
        <strong>Use this total</strong> when you are ready to apply it.
      </p>

      {!locked && rates.length > 0 ? (
        <div className="estimate-rate-bar">
          <label htmlFor="estimate-add-rate" className="small muted">
            Quick add from company rates:
          </label>
          <select
            id="estimate-add-rate"
            value={selectedRateIdx}
            onChange={(e) => addFromRate(e.target.value)}
          >
            <option value="">Choose a rate…</option>
            {rates.map((r, i) => (
              <option key={`${r.label}-${i}`} value={String(i)}>
                {r.label} — {formatMoney(r.rate)} / {r.unit || 'unit'}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {hasLines ? (
        <div className="table-wrap">
          <table className="data-table estimate-table">
            <thead>
              <tr>
                <th scope="col">Work item</th>
                <th scope="col">Unit</th>
                <th scope="col" className="num">Qty</th>
                <th scope="col" className="num">Rate (CAD)</th>
                <th scope="col" className="num">Subtotal</th>
                {!locked ? <th scope="col"><span className="visually-hidden">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const sub = lineSubtotal(line);
                return (
                  <tr key={line.id}>
                    <td>
                      <input
                        type="text"
                        aria-label="Estimate item description"
                        value={line.item}
                        disabled={locked}
                        placeholder="e.g. Boulevard turf mowing (16 cuts)"
                        onChange={(e) => updateLine(line.id, { item: e.target.value })}
                      />
                    </td>
                    <td className="est-unit">
                      <input
                        type="text"
                        aria-label="Unit"
                        value={line.unit}
                        disabled={locked}
                        placeholder="hour"
                        onChange={(e) => updateLine(line.id, { unit: e.target.value })}
                      />
                    </td>
                    <td className="num est-num">
                      <input
                        type="number"
                        aria-label="Quantity"
                        min={0}
                        step="any"
                        value={Number.isFinite(line.qty) ? line.qty : 0}
                        disabled={locked}
                        onChange={(e) => updateLine(line.id, { qty: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) })}
                      />
                    </td>
                    <td className="num est-num">
                      <input
                        type="number"
                        aria-label="Unit rate in CAD"
                        min={0}
                        step="any"
                        value={Number.isFinite(line.rate) ? line.rate : 0}
                        disabled={locked}
                        onChange={(e) => updateLine(line.id, { rate: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) })}
                      />
                    </td>
                    <td className="num strong">{formatMoney(sub)}</td>
                    {!locked ? (
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          aria-label={`Remove ${line.item || 'line item'}`}
                          onClick={() => removeLine(line.id)}
                        >
                          <Icon name="close" size={14} />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4} className="strong">
                  Working estimate total (before GST)
                </td>
                <td className="num strong estimate-grand-total">{formatMoney(total)}</td>
                {!locked ? <td /> : null}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p className="muted small">No estimate lines yet. Add line items manually, pick from your company rates, or pull from the bid scope.</p>
      )}

      {!locked && hasLines ? (
        <div className="estimate-footer">
          <div className="button-row">
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={total <= 0}
              onClick={() => setConfirmApply(true)}
            >
              Use this total ({formatMoney(total)})
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              disabled={!breakdown}
              onClick={() => onCopyBreakdown(breakdown)}
            >
              Copy breakdown to price notes
            </button>
          </div>
          {currentPriceTotal !== null && currentPriceTotal !== total ? (
            <p className="small muted">
              Current bid Total price is <strong>{formatMoney(currentPriceTotal)}</strong> (differs from working estimate by{' '}
              {formatMoney(total - currentPriceTotal)}).
            </p>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmApply}
        title="Copy working estimate to Total price?"
        confirmLabel={`Set Total price to ${formatMoney(total)}`}
        onClose={() => setConfirmApply(false)}
        onConfirm={() => {
          onApplyTotal(total);
          setConfirmApply(false);
        }}
      >
        <p>
          This sets the bid’s <strong>Total price (CAD)</strong> field to <strong>{formatMoney(total)}</strong>. Review the letter and tick{' '}
          “Price entered and checked” yourself before submitting.
        </p>
      </ConfirmDialog>
    </Section>
  );
}
