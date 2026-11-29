import './zodConfig.js';
import { z } from 'zod';
import type { Application, Award, Opportunity, ResultsBreakdown, ResultsInsights } from './schemas.js';
import { NOTICE_TYPE_LABELS } from './schemas.js';

/**
 * Bid/no-bid scorecard, contract value filtering, and win/loss results (Wave 3).
 *
 * Guardrail: the scorecard is strictly advisory. It never changes the notice's
 * suitability score, decision, or auto-send eligibility, and never reaches buyers.
 */

export const SCORECARD_RECOMMENDATIONS = ['bid', 'review', 'no_bid', 'undecided'] as const;
export type ScorecardRecommendation = (typeof SCORECARD_RECOMMENDATIONS)[number];

export const SCORECARD_RECOMMENDATION_LABELS: Record<ScorecardRecommendation, string> = {
  bid: 'Bid',
  review: 'Needs review',
  no_bid: 'No-bid',
  undecided: 'Undecided',
};

export const SCORECARD_FACTOR_KEYS = ['fit', 'margin', 'capacity', 'relationship'] as const;
export type ScorecardFactorKey = (typeof SCORECARD_FACTOR_KEYS)[number];

export const SCORECARD_FACTORS: { key: ScorecardFactorKey; label: string; hint: string }[] = [
  { key: 'fit', label: 'Scope & service fit', hint: 'Matches our crews, equipment, and Greater Victoria service area.' },
  { key: 'margin', label: 'Margin potential', hint: 'Room for healthy gross margin after labour, fuel, disposal, and bonding.' },
  { key: 'capacity', label: 'Crew capacity', hint: 'We have crew hours and equipment available during the contract window.' },
  { key: 'relationship', label: 'Buyer relationship', hint: 'Prior work with this municipality/buyer or strong local references.' },
];

const rating = z.number().int().min(0).max(5).default(0);

export const bidScorecardSchema = z.object({
  fit: rating,
  margin: rating,
  capacity: rating,
  relationship: rating,
  recommendation: z.enum(SCORECARD_RECOMMENDATIONS).default('undecided'),
  notes: z.string().trim().max(2000).default(''),
  updatedAt: z.string().optional(),
});
export type BidScorecard = z.infer<typeof bidScorecardSchema>;

export function defaultScorecard(): BidScorecard {
  return { fit: 0, margin: 0, capacity: 0, relationship: 0, recommendation: 'undecided', notes: '' };
}

export interface ScorecardSummary {
  ratedCount: number;
  totalFactors: number;
  average: number | null;
  percent: number | null;
  strongCount: number;
  weakCount: number;
  suggested: ScorecardRecommendation;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
  summary: string;
}

/** Pure advisory rollup of the 4 bid/no-bid scorecard dimensions. */
export function scorecardSummary(card: BidScorecard | null | undefined): ScorecardSummary {
  if (!card) {
    return {
      ratedCount: 0,
      totalFactors: 4,
      average: null,
      percent: null,
      strongCount: 0,
      weakCount: 0,
      suggested: 'undecided',
      tone: 'neutral',
      summary: 'Not scored yet. Rate fit, margin, capacity, and relationship to guide your bid/no-bid call.',
    };
  }
  const scores = SCORECARD_FACTOR_KEYS.map((k) => card[k]).filter((v) => v >= 1 && v <= 5);
  if (scores.length === 0) {
    return {
      ratedCount: 0,
      totalFactors: 4,
      average: null,
      percent: null,
      strongCount: 0,
      weakCount: 0,
      suggested: 'undecided',
      tone: 'neutral',
      summary: 'Not scored yet. Rate fit, margin, capacity, and relationship to guide your bid/no-bid call.',
    };
  }
  const sum = scores.reduce((a, b) => a + b, 0);
  const average = Math.round((sum / scores.length) * 10) / 10;
  const percent = Math.round((sum / (scores.length * 5)) * 100);
  const strongCount = scores.filter((v) => v >= 4).length;
  const weakCount = scores.filter((v) => v <= 2).length;

  let suggested: ScorecardRecommendation;
  let tone: ScorecardSummary['tone'];
  if (average >= 3.75 && weakCount === 0) {
    suggested = 'bid';
    tone = 'good';
  } else if (average < 2.5 || weakCount >= 2) {
    suggested = 'no_bid';
    tone = 'bad';
  } else {
    suggested = 'review';
    tone = 'warn';
  }

  const label = suggested === 'bid' ? 'Looks like a Bid' : suggested === 'no_bid' ? 'Leans No-bid' : 'Worth a closer look';
  const summary = `${strongCount} of ${scores.length} rated factors strong (avg ${average.toFixed(1)}/5) — ${label}.`;
  return { ratedCount: scores.length, totalFactors: 4, average, percent, strongCount, weakCount, suggested, tone, summary };
}

/** Value filter steps (CAD) matching Wave 3 D53. */
export const VALUE_FILTER_STEPS = [10_000, 25_000, 50_000, 100_000, 250_000] as const;

/** Stated or fallback award value for an opportunity. */
export function effectiveEstimatedValue(opp: Pick<Opportunity, 'estimatedValue' | 'award'>, award?: Pick<Award, 'amount'> | null): number | null {
  if (typeof opp.estimatedValue === 'number' && Number.isFinite(opp.estimatedValue) && opp.estimatedValue >= 0) {
    return opp.estimatedValue;
  }
  const a = award ?? opp.award;
  if (a && typeof a.amount === 'number' && Number.isFinite(a.amount) && a.amount >= 0) return a.amount;
  return null;
}

/**
 * Wave 3 D53 value filter semantics:
 * - Bids without a stated value are KEPT by default unless `hideNoValue` is true.
 * - Bids with a stated value must be >= `minValue` when `minValue` is set.
 */
export function matchesValueFilter(value: number | null, minValue: number | null | undefined, hideNoValue = false): boolean {
  if (value === null) return !hideNoValue;
  if (minValue !== null && minValue !== undefined) return value >= minValue;
  return true;
}

const FOURTEEN_DAYS_MS = 14 * 86_400_000;

/** True when a submitted bid is 14+ days past closing with no win/loss recorded yet. */
export function isAwaitingResult(app: Pick<Application, 'status'>, closesAt: string | null | undefined, now: Date): boolean {
  if (app.status !== 'submitted' || !closesAt) return false;
  const ms = Date.parse(closesAt);
  if (Number.isNaN(ms)) return false;
  return now.getTime() - ms >= FOURTEEN_DAYS_MS;
}

/** Compute the Results / Win-Loss tab metrics from applications, opportunities, and awards. */
export function computeResultsInsights(
  applications: readonly Application[],
  opportunities: readonly Opportunity[],
  awards: readonly Award[],
  now = new Date(),
): ResultsInsights {
  const oppById = new Map(opportunities.map((o) => [o.id, o]));
  const awardByOppId = new Map<number, Award>();
  for (const aw of awards) {
    if (aw.opportunityId !== null) awardByOppId.set(aw.opportunityId, aw);
  }

  const submittedApps = applications.filter((a) => a.status === 'submitted' || a.status === 'won' || a.status === 'lost');
  const won = submittedApps.filter((a) => a.status === 'won').length;
  const lost = submittedApps.filter((a) => a.status === 'lost').length;
  const decided = won + lost;
  const winRate = decided >= 1 ? Math.round((won / decided) * 1000) / 1000 : null;

  let awaiting = 0;
  let valueWon = 0;

  const buyerMap = new Map<string, ResultsBreakdown>();
  const typeMap = new Map<string, ResultsBreakdown>();

  const bump = (map: Map<string, ResultsBreakdown>, key: string, label: string, status: Application['status']) => {
    const existing = map.get(key) ?? { key, label, submitted: 0, won: 0, lost: 0 };
    existing.submitted += 1;
    if (status === 'won') existing.won += 1;
    if (status === 'lost') existing.lost += 1;
    map.set(key, existing);
  };

  const recent: ResultsInsights['recent'] = [];

  for (const a of submittedApps) {
    const opp = a.opportunity ?? oppById.get(a.opportunityId);
    const aw = awardByOppId.get(a.opportunityId) ?? opp?.award ?? null;
    const closesAt = opp?.closesAt ?? null;
    if (isAwaitingResult(a, closesAt, now)) awaiting += 1;
    if (a.status === 'won') {
      const wonAmount = a.priceTotal ?? aw?.amount ?? 0;
      if (Number.isFinite(wonAmount) && wonAmount > 0) valueWon += wonAmount;
    }

    const buyer = opp?.organization?.trim() || 'Buyer not stated';
    const buyerKey = buyer.toLowerCase();
    bump(buyerMap, buyerKey, buyer, a.status);

    const noticeType = opp?.noticeType ?? 'OTHER';
    bump(typeMap, noticeType, NOTICE_TYPE_LABELS[noticeType] ?? noticeType, a.status);

    const winningPrice = aw?.amount ?? (a.status === 'won' ? a.priceTotal : null);
    let differencePct: number | null = null;
    if (a.priceTotal !== null && winningPrice !== null && winningPrice > 0) {
      differencePct = Math.round(((a.priceTotal - winningPrice) / winningPrice) * 1000) / 10;
    }

    recent.push({
      applicationId: a.id,
      opportunityId: a.opportunityId,
      title: opp?.title ?? `Application ${a.id}`,
      buyer,
      status: a.status,
      closesAt,
      yourPrice: a.priceTotal,
      winner: aw?.winner ?? (a.status === 'won' ? 'Your company' : ''),
      winningPrice,
      differencePct,
    });
  }

  recent.sort((x, y) => {
    const tx = x.closesAt ? Date.parse(x.closesAt) : 0;
    const ty = y.closesAt ? Date.parse(y.closesAt) : 0;
    return ty - tx || y.applicationId - x.applicationId;
  });

  const sortBreakdown = (list: ResultsBreakdown[]) =>
    list.sort((a, b) => b.submitted - a.submitted || b.won - a.won || a.label.localeCompare(b.label));

  return {
    submitted: submittedApps.length,
    won,
    lost,
    awaiting,
    winRate,
    decided,
    valueWon: Math.round(valueWon * 100) / 100,
    byBuyer: sortBreakdown([...buyerMap.values()]),
    byType: sortBreakdown([...typeMap.values()]),
    recent,
  };
}
