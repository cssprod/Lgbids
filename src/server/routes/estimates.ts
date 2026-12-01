import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { estimateInputSchema, estimatingSettingsSchema, type EstimateInput, type EstimateResponse } from '../../shared/estimating.js';
import type { ApplicationStatus } from '../../shared/schemas.js';
import { estimate } from '../../shared/estimatePrice.js';
import { suggestLines } from '../../shared/estimateSuggest.js';
import { ApiError, idParam, notFound, parseBody, type RouteContext } from './util.js';

const OPEN_STATUSES: ApplicationStatus[] = ['needs_input', 'ready'];

export function registerEstimates(app: FastifyInstance, ctx: RouteContext): void {
  const { store, settings, now } = ctx.deps;
  const { pipeline } = ctx;

  function respond(opportunityId: number): EstimateResponse {
    const opp = store.getOpportunity(opportunityId);
    if (!opp) throw notFound('opportunity');
    const saved = store.getEstimate(opportunityId);
    const parsed = saved ? estimateInputSchema.safeParse(saved.input) : null;
    const contract = opp.analysis?.contract ?? null;
    const input: EstimateInput = parsed?.success
      ? parsed.data
      : estimateInputSchema.parse({ termMonths: contract?.termMonths?.value ?? 12, optionMonths: contract?.optionCount && contract.optionMonths ? contract.optionCount.value * contract.optionMonths : 0 });
    const cfg = settings.getEstimating();
    return { opportunityId, input, result: estimate(input, cfg), settings: cfg, updatedAt: saved?.updatedAt ?? null, suggested: suggestLines(contract) };
  }

  app.get('/api/settings/estimating', async () => settings.getEstimating());
  app.put('/api/settings/estimating', async (req) => settings.setEstimating(parseBody(estimatingSettingsSchema, req.body)));

  app.get('/api/opportunities/:id/estimate', async (req) => respond(idParam(req, 'opportunity')));

  app.put('/api/opportunities/:id/estimate', async (req) => {
    const id = idParam(req, 'opportunity');
    if (!store.getOpportunity(id)) throw notFound('opportunity');
    const input = parseBody(estimateInputSchema, req.body);
    const ids = new Set(input.lines.map((l) => l.id));
    if (ids.size !== input.lines.length) throw new ApiError(400, 'Two lines of the estimate share the same id. Reload the page and try again.');
    // An approval only counts for the figures that were on screen when it was given:
    // any change to them (or a first save) withdraws it, and the person ticks again.
    const before = store.getEstimate(id);
    const previous = before ? estimateInputSchema.safeParse(before.input) : null;
    const figures = (i: EstimateInput) => JSON.stringify({ ...i, approved: false, note: '' });
    const unchanged = previous?.success === true && figures(previous.data) === figures(input);
    store.saveEstimate(id, { ...input, approved: input.approved && unchanged }, now());
    return respond(id);
  });

  /** Put the approved yearly price on the application, with a note of how it was worked out. */
  const applySchema = z.object({ basis: z.enum(['year', 'term']).default('year') });
  app.post('/api/opportunities/:id/estimate/apply', async (req) => {
    const id = idParam(req, 'opportunity');
    const current = respond(id);
    if (!current.updatedAt) throw new ApiError(409, 'Save the estimate first.');
    if (!current.input.approved) throw new ApiError(409, 'Tick “I have checked these figures” on the estimate before using its price.');
    const application = store.getApplicationByOpportunity(id);
    if (!application) throw new ApiError(409, 'There is no application for this notice yet. Choose “Pursue” first.');
    if (!OPEN_STATUSES.includes(application.status)) throw new ApiError(409, 'This application can no longer be edited.');
    const { basis } = parseBody(applySchema, req.body ?? {});
    const r = current.result;
    const money = (n: number) => n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
    const years = current.input.termMonths / 12;
    const priceTotal = basis === 'term' ? r.basePriceTotal : r.pricePerYear;
    const notes =
      basis === 'term'
        ? `Total for the ${years === Math.round(years) ? `${years}-year` : `${current.input.termMonths}-month`} term (${money(r.basePriceTotal)}, before GST). First-year price ${money(r.pricePerYear)}.`
        : `Yearly price (${money(r.pricePerYear)}, before GST) for ${r.lines.length === 1 ? 'the work described' : `${r.lines.length} services`}; about ${money(r.pricePerVisitAverage)} a visit.`;
    store.updateApplication(application.id, { priceTotal, priceNotes: notes }, now());
    pipeline.reassess(application.id);
    return store.getApplication(application.id);
  });
}
