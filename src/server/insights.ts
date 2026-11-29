import type { ResultsInsights } from '../shared/schemas.js';
import { computeResultsInsights } from '../shared/scorecard.js';
import type { AppDeps } from './contracts.js';
import { opportunityDto } from './routes/util.js';

export function emptyResultsInsights(): ResultsInsights {
  return { submitted: 0, won: 0, lost: 0, awaiting: 0, winRate: null, decided: 0, valueWon: 0, byBuyer: [], byType: [], recent: [] };
}

/** Win/loss record for the Results tab (UX-12 / Wave 3). */
export function resultsInsights(deps: AppDeps): ResultsInsights {
  const now = deps.now();
  const apps = deps.store.listApplications({});
  const opps = deps.store.listOpportunities({ view: 'all', limit: 2000 }, now).items.map(opportunityDto);
  const awards = deps.store.listAwards();
  return computeResultsInsights(apps, opps, awards, now);
}
