import { useEffect, useState } from 'react';
import {
  defaultScorecard,
  SCORECARD_FACTORS,
  SCORECARD_RECOMMENDATION_LABELS,
  SCORECARD_RECOMMENDATIONS,
  scorecardSummary,
  type BidScorecard,
  type ScorecardFactorKey,
  type ScorecardRecommendation,
} from '../../../shared/scorecard.js';
import type { Opportunity } from '../../../shared/schemas.js';
import { saveOpportunityMeta } from '../../api.js';
import { useAction } from '../../hooks.js';
import { Chip, Field, Live, Section } from '../ui.js';

const RATING_STEPS = [1, 2, 3, 4, 5] as const;

export function ScorecardSection({
  opportunity,
  onChange,
}: {
  opportunity: Opportunity;
  onChange: (updated: Opportunity) => void;
}) {
  const [card, setCard] = useState<BidScorecard>(() => opportunity.scorecard ?? defaultScorecard());
  const save = useAction();

  useEffect(() => {
    setCard(opportunity.scorecard ?? defaultScorecard());
  }, [opportunity.id, opportunity.scorecard]);

  const summary = scorecardSummary(card);

  function setFactor(key: ScorecardFactorKey, value: number) {
    setCard((prev) => ({ ...prev, [key]: prev[key] === value ? 0 : value }));
  }

  function setRec(rec: ScorecardRecommendation) {
    setCard((prev) => ({ ...prev, recommendation: rec }));
  }

  async function persist() {
    const updated = await save.run(() => saveOpportunityMeta(opportunity.id, { scorecard: card }), 'Bid/no-bid scorecard saved.');
    if (updated) onChange(updated);
  }

  const toneClass = summary.tone === 'neutral' ? 'neutral' : summary.tone;

  return (
    <Section
      title="Bid / no-bid scorecard"
      id="scorecard"
      actions={
        <Chip tone={toneClass}>
          {card.recommendation !== 'undecided'
            ? SCORECARD_RECOMMENDATION_LABELS[card.recommendation]
            : summary.average !== null
              ? `${summary.average.toFixed(1)} / 5`
              : 'Not scored'}
        </Chip>
      }
    >
      <p className="muted small">
        Advisory only — private to your team. Ratings never change the suitability score, automatic rules, or buyer documents.
      </p>

      <div className={`scorecard-banner scorecard-${toneClass}`} role="status">
        <strong>{summary.summary}</strong>
      </div>

      <ul className="scorecard-factors">
        {SCORECARD_FACTORS.map((factor) => {
          const val = card[factor.key];
          return (
            <li key={factor.key} className="scorecard-row">
              <div className="scorecard-label">
                <strong>{factor.label}</strong>
                <span className="muted small">{factor.hint}</span>
              </div>
              <div className="rating-group" role="group" aria-label={factor.label}>
                {RATING_STEPS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`rating-btn ${val === n ? 'is-active' : ''}`}
                    aria-pressed={val === n}
                    onClick={() => setFactor(factor.key, n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="scorecard-decision">
        <span className="label-like">Your call</span>
        <div className="button-row" role="group" aria-label="Bid recommendation">
          {SCORECARD_RECOMMENDATIONS.map((rec) => (
            <button
              key={rec}
              type="button"
              className={`btn btn-small ${card.recommendation === rec ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={card.recommendation === rec}
              onClick={() => setRec(rec)}
            >
              {SCORECARD_RECOMMENDATION_LABELS[rec]}
            </button>
          ))}
        </div>
      </div>

      <Field label="Scorecard notes" hint="Risks, competitor notes, or margin assumptions (private)." optional>
        <textarea rows={2} value={card.notes} onChange={(e) => setCard((prev) => ({ ...prev, notes: e.target.value }))} />
      </Field>

      <div className="button-row">
        <button type="button" className="btn btn-primary btn-small" disabled={save.busy} onClick={() => void persist()}>
          {save.busy ? 'Saving…' : 'Save scorecard'}
        </button>
      </div>
      <Live message={save.message} />
    </Section>
  );
}
