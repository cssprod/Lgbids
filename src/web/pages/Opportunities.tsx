import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api.js';
import type { OpportunityList, OpportunityViewName } from '../../shared/api.js';
import type { Opportunity, SourceRecord } from '../../shared/schemas.js';
import { NOTICE_TYPE_LABELS, SUBMISSION_METHOD_LABELS } from '../../shared/schemas.js';
import { SCORECARD_RECOMMENDATION_LABELS } from '../../shared/scorecard.js';
import { formatMoney } from '../format.js';
import { isNewSince, lastVisit, useDocumentTitle, useFormat, useResource } from '../hooks.js';
import { ManualAddDialog } from '../components/ManualAddDialog.js';
import { apiQuery, filterFromParams, MoreFilters, SavedSearches } from '../components/OpportunityToolbar.js';
import { ChangedChip } from '../components/opportunity/ChangedChip.js';
import { ReportMissedLink } from '../components/opportunity/ReportMissedLink.js';
import { FEEDBACK_THANKS } from '../components/opportunity/FeedbackButtons.js';
import { FeedbackDialog } from '../components/FeedbackDialog.js';
import { ApplicationChip, DecisionChip, ScoreWithReasons } from '../components/status.js';
import { Term } from '../components/Popover.js';
import { Chip, Empty, ErrorBox, PageHeader, SkeletonList } from '../components/ui.js';
import { Icon } from '../components/Icon.js';
import { useToast } from '../components/Toast.js';

const VIEWS: { key: OpportunityViewName; label: string }[] = [
  { key: 'suitable', label: 'Suitable' },
  { key: 'review', label: 'Review' },
  { key: 'unsuitable', label: 'Not suitable' },
  { key: 'closed', label: 'Closed' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: 'all', label: 'All' },
];

const EMPTY_TEXT: Record<OpportunityViewName, string> = {
  suitable: 'No suitable open bids right now. Lgbids keeps looking; press “Run now” on the Today screen to check straight away.',
  review: 'Nothing needs a review. Bids that might fit but need your judgement show here.',
  unsuitable: 'No bids have been ruled out yet.',
  closed: 'No closed bids yet. Bids move here once their closing time has passed.',
  dismissed: 'You have not dismissed any bids.',
  all: 'No bids have been found yet. Check that your sources are turned on, then press “Run now” on the Today screen.',
};

const PAGE = 50;

function isView(v: string | null): v is OpportunityViewName {
  return VIEWS.some((x) => x.key === v);
}

export function OpportunitiesPage() {
  useDocumentTitle('Opportunities');
  const [params, setParams] = useSearchParams();
  const view: OpportunityViewName = isView(params.get('view')) ? (params.get('view') as OpportunityViewName) : 'suitable';
  const q = params.get('q') ?? '';
  const closing = ['7', '14', '30'].includes(params.get('closing') ?? '') ? params.get('closing')! : '';
  const sourceId = params.get('source') ?? '';
  const paramText = params.toString();
  // Every filter, as the API and a saved search take it (UX-13).
  const filter = useMemo(() => filterFromParams(new URLSearchParams(paramText)), [paramText]);
  const filterKey = apiQuery(filter).toString();
  const narrowed = !!(q || closing || sourceId || filter.minScore !== null || filter.minValue !== null || filter.hideNoValue || filter.service || filter.place);
  const sources = useResource<SourceRecord[]>('/api/sources');
  const since = lastVisit();
  const closingId = useId();
  const sourceSelectId = useId();

  const setParam = useCallback(
    (key: string, value: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const [search, setSearch] = useState(q);
  const [list, setList] = useState<OpportunityList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nonce, setNonce] = useState(0);
  const searchId = useId();
  const toast = useToast();
  // "Tell us why" from the toast after "Not for us": the row is gone by then, so the dialog lives here.
  const [tellWhy, setTellWhy] = useState<Opportunity | null>(null);

  // Search as the user types, after a short pause.
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() === q) return;
      const next = new URLSearchParams(params);
      if (search.trim()) next.set('q', search.trim());
      else next.delete('q');
      setParams(next, { replace: true });
    }, 350);
    return () => clearTimeout(t);
  }, [search, q, params, setParams]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const qs = apiQuery(filter, { limit: String(PAGE), offset: '0' });
    api.get<OpportunityList>(`/api/opportunities?${qs}`).then(
      (l) => {
        if (!cancelled) {
          setList(l);
          setLoading(false);
        }
      },
      (e: unknown) => {
        if (!cancelled) {
          setError(errorMessage(e));
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, nonce]);

  async function loadMore() {
    if (!list) return;
    setLoadingMore(true);
    try {
      const qs = apiQuery(filter, { limit: String(PAGE), offset: String(list.items.length) });
      const more = await api.get<OpportunityList>(`/api/opportunities?${qs}`);
      setList({ ...more, items: [...list.items, ...more.items] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  // The export takes the same filters as the list on screen.
  const csvQuery = apiQuery(filter).toString();

  function setView(v: OpportunityViewName) {
    const next = new URLSearchParams(params);
    next.set('view', v);
    setParams(next);
  }

  return (
    <>
      <PageHeader
        title="Opportunities"
        intro={<p>Bids found on your sources, scored for your company.</p>}
        actions={
          <a className="btn btn-secondary" href={`/api/opportunities.csv?${csvQuery}`} download title="Download this list, with the current filters, as a spreadsheet file.">
            <Icon name="download" size={16} /> Download CSV
          </a>
        }
      />
      <ManualAddDialog onAdded={() => setNonce((n) => n + 1)} />
      <SavedSearches filter={filter} />
      <div className="toolbar">
        <nav aria-label="Filter opportunities" className="tabs">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              className="tab"
              aria-current={v.key === view ? 'page' : undefined}
              onClick={() => setView(v.key)}
            >
              {v.label}
              {list ? <span className="tab-count">{list.counts[v.key]}</span> : null}
            </button>
          ))}
        </nav>
        <form
          role="search"
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
          }}
        >
          <label htmlFor={searchId} className="visually-hidden">
            Search opportunities
          </label>
          <Icon name="search" size={16} className="search-icon" />
          <input
            id={searchId}
            type="search"
            value={search}
            placeholder="Search title, buyer or reference"
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        <div className="filters">
          <label htmlFor={closingId} className="visually-hidden">
            Closing
          </label>
          <select id={closingId} value={closing} onChange={(e) => setParam('closing', e.target.value)}>
            <option value="">Any closing date</option>
            <option value="7">Closing within a week</option>
            <option value="14">Closing within 2 weeks</option>
            <option value="30">Closing within 30 days</option>
          </select>
          <label htmlFor={sourceSelectId} className="visually-hidden">
            Found on
          </label>
          <select id={sourceSelectId} value={sourceId} onChange={(e) => setParam('source', e.target.value)}>
            <option value="">All sources</option>
            {(sources.data ?? [])
              .filter((s) => s.enabled || s.id === sourceId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          <MoreFilters filter={filter} onChange={setParam} />
        </div>
      </div>

      {error ? <ErrorBox message={error} onRetry={() => setNonce((n) => n + 1)} /> : null}
      {loading && !list ? <SkeletonList rows={5} label="Loading opportunities…" /> : null}
      {list && !error ? (
        <div aria-busy={loading}>
          <p className="muted small" aria-live="polite">
            {q ? `${list.total} matching “${q}”.` : `${list.total} in this list.`}
            {(() => {
              const n = list.items.filter((o) => isNewSince(o.firstSeenAt, since)).length;
              return n > 0 ? ` ${n} new since your last visit.` : '';
            })()}
          </p>
          {list.items.length === 0 ? (
            <Empty title={narrowed ? 'Nothing matches these filters.' : 'Nothing here yet.'}>
              <p>{narrowed ? 'Try a shorter word, a wider closing window, a lower score, any kind of work or all sources.' : EMPTY_TEXT[view]}</p>
            </Empty>
          ) : (
            <ul className="opp-list list-card">
              {list.items.map((o) => (
                <OpportunityRow key={o.id} o={o} isNew={isNewSince(o.firstSeenAt, since)} onChanged={() => setNonce((n) => n + 1)} onTellWhy={setTellWhy} />
              ))}
            </ul>
          )}
          {list.items.length < list.total ? (
            <p>
              <button type="button" className="btn btn-secondary" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : `Show more (${list.total - list.items.length} left)`}
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      <ReportMissedLink />
      {tellWhy ? (
        <FeedbackDialog
          open
          opportunity={tellWhy}
          verdict="not_relevant"
          onClose={() => setTellWhy(null)}
          onSaved={() => {
            setTellWhy(null);
            toast({ text: FEEDBACK_THANKS });
          }}
        />
      ) : null}
    </>
  );
}

function OpportunityRow({ o, isNew, onChanged, onTellWhy }: { o: Opportunity; isNew: boolean; onChanged: () => void; onTellWhy: (o: Opportunity) => void }) {
  const fmt = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const canDecide = o.status === 'open' && !o.application && !o.userDecision && (o.decision === 'suitable' || o.decision === 'review');

  async function decide(decision: 'pursue' | 'dismissed') {
    setBusy(true);
    try {
      const updated = await api.post<Opportunity>(`/api/opportunities/${o.id}/decision`, { decision });
      if (decision === 'pursue') {
        const appId = updated.application?.id;
        toast({
          text: `Application drafted for “${o.title}”.`,
          actions: appId ? [{ label: 'Open', run: () => navigate(`/applications/${appId}`) }] : undefined,
        });
      } else {
        // "Tell us why" is an optional reason (D18); the one-tap dismissal does not wait for it.
        toast({
          text: `“${o.title}” is dismissed. Was the score wrong?`,
          actions: [
            {
              label: 'Undo',
              run: () => {
                api.post(`/api/opportunities/${o.id}/decision`, { decision: null }).then(onChanged, (e: unknown) => toast({ ok: false, text: errorMessage(e) }));
              },
            },
            { label: 'Tell us why', run: () => onTellWhy(updated) },
          ],
        });
      }
      onChanged();
    } catch (e) {
      toast({ ok: false, text: errorMessage(e) });
      setBusy(false);
    }
  }
  const c = fmt.closing(o.closesAt, o.closesAtPrecision, o.closesAtRaw);
  return (
    <li className="opp-row">
      <div className="opp-main">
        <Link to={`/opportunities/${o.id}`} className="row-title">
          {o.title}
        </Link>
        <p className="row-meta">
          {o.organization || 'Buyer not stated'}
          {' · '}
          <Term name={NOTICE_TYPE_LABELS[o.noticeType]}>{NOTICE_TYPE_LABELS[o.noticeType]}</Term>
          {o.referenceNumber ? ` · ${o.referenceNumber}` : ''}
        </p>
        <p className="opp-tags">
          {isNew ? (
            <Chip tone="info" symbol="•">
              New
            </Chip>
          ) : null}
          <ChangedChip opportunity={o} since={lastVisit()} />
          <DecisionChip decision={o.decision} userDecision={o.userDecision} />
          {o.application ? <ApplicationChip status={o.application.status} /> : null}
          {typeof o.estimatedValue === 'number' && o.estimatedValue > 0 ? (
            <Chip tone="neutral">Est. {formatMoney(o.estimatedValue, true)}</Chip>
          ) : null}
          {o.scorecard && o.scorecard.recommendation !== 'undecided' ? (
            <Chip tone={o.scorecard.recommendation === 'bid' ? 'good' : o.scorecard.recommendation === 'no_bid' ? 'bad' : 'warn'}>
              Scorecard: {SCORECARD_RECOMMENDATION_LABELS[o.scorecard.recommendation]}
            </Chip>
          ) : null}
          <span className="how">
            <Icon name={o.submissionMethod === 'email' ? 'send' : o.submissionMethod === 'unknown' ? 'alert' : 'upload'} size={14} />
            <span className="visually-hidden">How to submit: </span>
            {SUBMISSION_METHOD_LABELS[o.submissionMethod]}
          </span>
        </p>
      </div>
      <div className="opp-closing">
        <span className={c.past ? 'muted' : c.soon ? 'text-warn strong' : 'strong'}>{c.relative}</span>
        <span className="muted small">{c.absolute}</span>
      </div>
      <div className="opp-score">
        <ScoreWithReasons score={o.suitabilityScore} reasons={o.analysis?.reasons ?? []} />
      </div>
      {canDecide ? (
        <div className="opp-actions">
          <button type="button" className="btn btn-small btn-secondary" disabled={busy} onClick={() => decide('pursue')}>
            Pursue<span className="visually-hidden"> {o.title}</span>
          </button>
          <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => decide('dismissed')}>
            Not for us<span className="visually-hidden">: {o.title}</span>
          </button>
        </div>
      ) : null}
    </li>
  );
}
