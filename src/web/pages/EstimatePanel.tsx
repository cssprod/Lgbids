import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { TASK_KEYS, TASKS, type EstimateInput, type EstimateLine, type EstimateResponse, type EstimatingSettings, type TaskKey } from '../../shared/estimating.js';
import { formatMoney } from '../format.js';
import { useAction } from '../hooks.js';
import { Check, ErrorBox, Field, Live, Loading, Section } from '../components/ui.js';

/** A number box that keeps what is typed and reports a number (empty = 0). */
function Num({ value, onChange, step = 'any', min = 0, label, disabled }: { value: number; onChange: (n: number) => void; step?: string; min?: number; label: string; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      min={min}
      step={step}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(Number.isFinite(n) && e.target.value !== '' ? n : 0);
      }}
    />
  );
}

const money = (n: number) => formatMoney(n);

function newId(lines: EstimateLine[]): string {
  let n = lines.length + 1;
  while (lines.some((l) => l.id === `l${n}`)) n += 1;
  return `l${n}`;
}

function CostsForm({ settings, onSaved }: { settings: EstimatingSettings; onSaved: () => void }) {
  const [s, setS] = useState(settings);
  const action = useAction();
  const set = <K extends keyof EstimatingSettings>(k: K, v: EstimatingSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const num = (k: Exclude<keyof EstimatingSettings, 'rates'>, label: string, hint?: string, step = 'any') => (
    <Field label={label} hint={hint}>
      <Num label={label} value={s[k] as number} step={step} onChange={(n) => set(k, n as never)} />
    </Field>
  );
  return (
    <details className="card-sub">
      <summary>Your costs and production rates</summary>
      <p className="small muted">These are yours, not the notice’s. Every price on this page comes from them. The production rates start from rough guesses; replace them with what your crews really do.</p>
      <div className="form-grid">
        {num('crewSize', 'People on a crew', undefined, '1')}
        {num('hourlyWage', 'Wage per person per hour ($)')}
        {num('labourBurdenPercent', 'Extras on wages (%)', 'Vacation pay, CPP/EI, WorkSafeBC and benefits.')}
        {num('equipmentPerCrewHour', 'Equipment per crew hour ($)', 'Truck, mowers and tools.')}
        {num('overheadPercent', 'Overhead (%)', 'Office and other costs, as a share of cost.')}
        {num('marginPercent', 'Profit (% of the price)')}
        {num('travelMinutesPerSite', 'Travel per site visit (minutes)', 'Round trip.')}
        {num('minimumPerVisit', 'Least you charge per site visit ($)', '0 for none.')}
        {num('yearlyIncreasePercent', 'Price increase each later year (%)')}
        {num('taxPercent', 'Sales tax shown (%)', 'GST.')}
      </div>
      <h3 className="small">Units one crew does in an hour</h3>
      <div className="form-grid">
        {TASK_KEYS.map((k) => (
          <Field key={k} label={`${TASKS[k].label} (${TASKS[k].per})`} hint={s.rates[k] ? undefined : `Starting guess: ${TASKS[k].defaultRate}`}>
            <Num
              label={`${TASKS[k].label} per crew hour`}
              value={s.rates[k] ?? TASKS[k].defaultRate}
              onChange={(n) => set('rates', { ...s.rates, [k]: n > 0 ? n : TASKS[k].defaultRate })}
            />
          </Field>
        ))}
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={action.busy}
          onClick={() => void action.run(async () => { await api.put('/api/settings/estimating', s); onSaved(); }, 'Your costs were saved and the price worked out again.')}
        >
          Save my costs
        </button>
      </div>
      <Live message={action.message} />
    </details>
  );
}

export function EstimatePanel({ opportunityId, hasApplication, onApplied }: { opportunityId: number; hasApplication: boolean; onApplied: () => void }) {
  const [data, setData] = useState<EstimateResponse | null>(null);
  const [draft, setDraft] = useState<EstimateInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const action = useAction();

  async function load() {
    try {
      const d = await api.get<EstimateResponse>(`/api/opportunities/${opportunityId}/estimate`);
      setData(d);
      setDraft(d.input);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The estimate could not be loaded.');
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opportunityId]);

  const dirty = useMemo(() => (data && draft ? JSON.stringify({ ...draft, approved: false }) !== JSON.stringify({ ...data.input, approved: false }) : false), [data, draft]);

  if (error) return <Section title="Price estimate"><ErrorBox message={error} onRetry={() => void load()} /></Section>;
  if (!data || !draft) return <Section title="Price estimate"><Loading label="Loading the estimate…" /></Section>;

  const r = data.result;
  const setLine = (i: number, patch: Partial<EstimateLine>) => setDraft({ ...draft, approved: false, lines: draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const save = (next: EstimateInput, success: string) =>
    action.run(async () => {
      const d = await api.put<EstimateResponse>(`/api/opportunities/${opportunityId}/estimate`, next);
      setData(d);
      setDraft(d.input);
    }, success);

  return (
    <Section title="Price estimate">
      <p className="small muted">
        Works out hours, cost and price from your own rates. The price is only as good as the quantities and rates you give it, so check them against the bid documents.
      </p>

      {draft.lines.length === 0 ? (
        <div className="actions">
          {data.suggested.length > 0 ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDraft({ ...draft, approved: false, lines: data.suggested })}>
              Fill from the notice ({data.suggested.length} {data.suggested.length === 1 ? 'task' : 'tasks'})
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={() => setDraft({ ...draft, lines: [{ id: 'l1', task: 'mowing', label: '', quantity: 0, visitsPerYear: 0, sites: 1, rateOverride: null, note: '' }] })}>
            Add a line
          </button>
        </div>
      ) : (
        <div className="estimate-lines">
          {draft.lines.map((l, i) => {
            const lr = r.lines.find((x) => x.id === l.id);
            const saved = data.input.lines.some((x) => JSON.stringify(x) === JSON.stringify(l));
            return (
              <div className="estimate-line" key={l.id} role="group" aria-label={`${TASKS[l.task].label} line`}>
                <div className="estimate-fields">
                  <Field label="Work">
                    <select value={l.task} onChange={(e) => setLine(i, { task: e.target.value as TaskKey })}>
                      {TASK_KEYS.map((k) => (
                        <option key={k} value={k}>{TASKS[k].label}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={`Quantity (${TASKS[l.task].per})`}>
                    <Num label={`Quantity for ${TASKS[l.task].label}`} value={l.quantity} onChange={(n) => setLine(i, { quantity: n })} />
                  </Field>
                  <Field label="Visits a year">
                    <Num label={`Visits a year for ${TASKS[l.task].label}`} value={l.visitsPerYear} onChange={(n) => setLine(i, { visitsPerYear: n })} />
                  </Field>
                  <Field label="Sites each visit">
                    <Num label={`Sites for ${TASKS[l.task].label}`} value={l.sites} step="1" min={1} onChange={(n) => setLine(i, { sites: Math.max(1, Math.round(n)) })} />
                  </Field>
                </div>
                <div className="estimate-foot">
                  <span>
                    {saved && lr ? (
                      <>
                        <strong>{money(lr.pricePerVisit)}</strong> a visit · <strong>{money(lr.pricePerYear)}</strong> a year
                      </>
                    ) : (
                      <span className="muted">Save to see the price</span>
                    )}
                    {l.note ? <span className="small muted"> · {l.note}</span> : null}
                  </span>
                  <button type="button" className="btn btn-ghost" onClick={() => setDraft({ ...draft, approved: false, lines: draft.lines.filter((_, j) => j !== i) })}>
                    Remove<span className="visually-hidden"> {TASKS[l.task].label}</span>
                  </button>
                </div>
              </div>
            );
          })}
          <button type="button" className="btn btn-ghost" onClick={() => setDraft({ ...draft, approved: false, lines: [...draft.lines, { id: newId(draft.lines), task: 'mowing', label: '', quantity: 0, visitsPerYear: 0, sites: 1, rateOverride: null, note: '' }] })}>
            Add a line
          </button>
        </div>
      )}

      <div className="form-grid">
        <Field label="Contract length (months)" hint="The base term; 12 for a one-year job.">
          <Num label="Contract length in months" value={draft.termMonths} step="1" min={1} onChange={(n) => setDraft({ ...draft, approved: false, termMonths: Math.max(1, Math.round(n)) })} />
        </Field>
        <Field label="Option months the buyer may add" hint="For example 24 for two one-year options.">
          <Num label="Option months" value={draft.optionMonths} step="1" onChange={(n) => setDraft({ ...draft, approved: false, optionMonths: Math.max(0, Math.round(n)) })} />
        </Field>
      </div>

      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={action.busy || !dirty && data.updatedAt !== null} onClick={() => void save(draft, 'The estimate was saved.')}>
          {dirty || data.updatedAt === null ? 'Save and price' : 'Saved'}
        </button>
        {dirty ? <span className="small muted">You have changes that are not saved. The prices above are from the last save.</span> : null}
      </div>
      <Live message={action.message} />

      {data.updatedAt && !dirty ? (
        <>
          <dl className="facts">
            <div><dt>Price a year</dt><dd><strong>{money(r.pricePerYear)}</strong> <span className="small muted">plus {money(r.taxPerYear)} tax</span></dd></div>
            <div><dt>Average a visit</dt><dd>{money(r.pricePerVisitAverage)}</dd></div>
            <div><dt>Crew hours a year</dt><dd>{r.crewHoursPerYear.toLocaleString('en-CA')} <span className="small muted">({r.personHoursPerYear.toLocaleString('en-CA')} person hours)</span></dd></div>
            <div><dt>Your cost a year</dt><dd>{money(r.costPerYear)} <span className="small muted">before overhead</span></dd></div>
            <div><dt>Profit</dt><dd>{r.marginPercent}% of the price, after overhead</dd></div>
            {r.years.length > 1 ? (
              <div>
                <dt>Whole term</dt>
                <dd>
                  <strong>{money(r.basePriceTotal)}</strong> over {draft.termMonths} months<br />
                  <span className="small muted block"> {r.years.map((y) => `Year ${y.year}: ${money(y.price)}`).join(' · ')}</span>
                </dd>
              </div>
            ) : null}
            {draft.optionMonths > 0 ? <div><dt>With every option</dt><dd>{money(r.withOptionsTotal)}</dd></div> : null}
          </dl>
          {r.warnings.length > 0 ? (
            <ul className="reasons">
              {r.warnings.map((w) => (
                <li key={w} className="reason reason-warn"><span className="chip chip-warn"><span className="chip-symbol" aria-hidden="true">!</span>Check</span> {w}</li>
              ))}
            </ul>
          ) : null}

          <Check
            label="I have checked these figures"
            hint="Needed before the price can be put on the application. Changing anything takes the tick away."
            checked={draft.approved}
            onChange={(v) => {
              setDraft({ ...draft, approved: v });
              void save({ ...draft, approved: v }, v ? 'Marked as checked.' : 'Check removed.');
            }}
          />
          <div className="actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={action.busy || !draft.approved || !hasApplication}
              onClick={() => void action.run(async () => { await api.post(`/api/opportunities/${opportunityId}/estimate/apply`, { basis: 'year' }); onApplied(); }, 'The yearly price was put on the application.')}
            >
              Use the yearly price on the application
            </button>
            {draft.termMonths > 12 ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={action.busy || !draft.approved || !hasApplication}
                onClick={() => void action.run(async () => { await api.post(`/api/opportunities/${opportunityId}/estimate/apply`, { basis: 'term' }); onApplied(); }, 'The whole-term price was put on the application.')}
              >
                Use the whole-term price
              </button>
            ) : null}
            {!hasApplication ? <span className="small muted">Choose “Pursue” first so there is an application to put it on.</span> : null}
          </div>
        </>
      ) : null}

      <CostsForm settings={data.settings} onSaved={() => void load()} />
    </Section>
  );
}
