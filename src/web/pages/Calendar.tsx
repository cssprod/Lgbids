import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CALENDAR_EVENT_KIND_LABELS,
  CALENDAR_EVENT_KINDS,
  type CalendarEventKind,
  type CalendarEventRecord,
} from '../../shared/ics.js';
import type { OpportunityList } from '../../shared/api.js';
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from '../api.js';
import { useAction, useDocumentTitle, useFormat, useResource } from '../hooks.js';
import { Dialog } from '../components/Dialog.js';
import { Icon } from '../components/Icon.js';
import { useToast } from '../components/Toast.js';
import { Chip, Empty, ErrorBox, Field, Live, PageHeader, Section, SkeletonList } from '../components/ui.js';

type CalendarTab = 'upcoming' | 'completed' | 'all';

function defaultLocalDatetime(): string {
  const d = new Date(Date.now() + 2 * 86_400_000);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Calendar & Closing Dates page (`/calendar`).
 *
 * Displays upcoming bid closing dates alongside tracked site meetings, Q&A
 * deadlines, and follow-ups synced with `lgbids_calendar_events`, with
 * standards-compliant `.ics` download for Apple/Google/CalDAV calendars.
 */
export function CalendarPage() {
  useDocumentTitle('Calendar');
  const fmt = useFormat();
  const toast = useToast();
  const eventsRes = useResource<CalendarEventRecord[]>('/api/calendar/events');
  const oppsRes = useResource<OpportunityList>('/api/opportunities?view=suitable&limit=100');
  const action = useAction();

  const [tab, setTab] = useState<CalendarTab>('upcoming');
  const [kindFilter, setKindFilter] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);

  // Add event form state
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CalendarEventKind>('site_meeting');
  const [opportunityId, setOpportunityId] = useState('');
  const [startsAt, setStartsAt] = useState(defaultLocalDatetime);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');

  const events = eventsRes.data ?? [];
  const openOpps = useMemo(
    () => (oppsRes.data?.items ?? []).filter((o) => o.status === 'open' && o.closesAt).sort((a, b) => (a.closesAt! < b.closesAt! ? -1 : 1)),
    [oppsRes.data],
  );

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (tab === 'upcoming' && e.completed) return false;
      if (tab === 'completed' && !e.completed) return false;
      if (kindFilter && e.kind !== kindFilter) return false;
      return true;
    });
  }, [events, tab, kindFilter]);

  async function toggleCompleted(evt: CalendarEventRecord) {
    const next = !evt.completed;
    const updated = await action.run(
      () => updateCalendarEvent(evt.id, { completed: next }),
      next ? `Marked “${evt.title}” complete.` : `Reopened “${evt.title}”.`,
    );
    if (updated) {
      eventsRes.setData(events.map((e) => (e.id === evt.id ? updated : e)));
    }
  }

  async function removeEvent(evt: CalendarEventRecord) {
    const ok = await action.run(() => deleteCalendarEvent(evt.id), `Removed “${evt.title}”.`);
    if (ok) {
      eventsRes.setData(events.filter((e) => e.id !== evt.id));
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startsAt) return;
    const parsedDate = new Date(startsAt);
    if (Number.isNaN(parsedDate.getTime())) {
      toast({ ok: false, text: 'Enter a valid date and time.' });
      return;
    }
    const created = await action.run(
      () =>
        createCalendarEvent({
          title: title.trim(),
          kind,
          opportunityId: opportunityId ? Number(opportunityId) : null,
          startsAt: parsedDate.toISOString(),
          location: location.trim(),
          notes: notes.trim(),
          completed: false,
        }),
      `Added “${title.trim()}” to your calendar.`,
    );
    if (created) {
      eventsRes.setData([...events, created].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
      setTitle('');
      setLocation('');
      setNotes('');
      setOpportunityId('');
      setStartsAt(defaultLocalDatetime());
      setAddOpen(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Calendar & closing dates"
        intro={<p>Track bid closings, mandatory site meetings, and Q&amp;A deadlines. Export as an .ics file for Apple, Google, or CalDAV calendars.</p>}
        actions={
          <div className="button-row">
            <a className="btn btn-secondary" href="/api/calendar.ics" download="lgbids-calendar.ics">
              <Icon name="download" size={16} /> Download .ics calendar
            </a>
            <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>
              <Icon name="calendar" size={16} /> Add event
            </button>
          </div>
        }
      />

      <Live message={action.message} />

      <div className="two-col">
        <Section
          title="Site meetings & milestones"
          actions={
            <div className="filters">
              <select aria-label="Filter by event kind" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
                <option value="">All event kinds</option>
                {CALENDAR_EVENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CALENDAR_EVENT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <nav aria-label="Calendar event status" className="tabs" style={{ marginBottom: '1rem' }}>
            {(
              [
                ['upcoming', `Upcoming (${events.filter((e) => !e.completed).length})`],
                ['completed', `Completed (${events.filter((e) => e.completed).length})`],
                ['all', `All (${events.length})`],
              ] as [CalendarTab, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" className="tab" aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>

          {eventsRes.loading && !eventsRes.data ? <SkeletonList rows={4} label="Loading calendar events…" /> : null}
          {eventsRes.error ? <ErrorBox message={eventsRes.error} onRetry={eventsRes.reload} /> : null}

          {eventsRes.data && filteredEvents.length === 0 ? (
            <Empty title="No events in this view.">
              <p>Add mandatory site walkthroughs, questions deadlines, or follow-ups to keep your estimating crew on schedule.</p>
            </Empty>
          ) : (
            <ul className="rows">
              {filteredEvents.map((evt) => (
                <li key={evt.id} className={`row cal-event-row ${evt.completed ? 'is-completed' : ''}`}>
                  <div className="cal-event-check">
                    <input
                      type="checkbox"
                      checked={evt.completed}
                      disabled={action.busy}
                      aria-label={`Mark ${evt.title} as ${evt.completed ? 'not completed' : 'completed'}`}
                      onChange={() => void toggleCompleted(evt)}
                    />
                  </div>
                  <div className="row-main">
                    <p className="row-title">
                      {evt.completed ? <s>{evt.title}</s> : evt.title}
                    </p>
                    <p className="row-meta">
                      <Chip tone={evt.completed ? 'neutral' : evt.kind === 'site_meeting' ? 'warn' : 'info'}>
                        {CALENDAR_EVENT_KIND_LABELS[evt.kind]}
                      </Chip>{' '}
                      <strong>{fmt.dateTime(evt.startsAt)}</strong>
                      {evt.location ? <> · {evt.location}</> : null}
                    </p>
                    {evt.opportunityId ? (
                      <p className="small">
                        Bid: <Link to={`/opportunities/${evt.opportunityId}`}>{evt.opportunityTitle || `Opportunity #${evt.opportunityId}`}</Link>
                      </p>
                    ) : null}
                    {evt.notes ? <p className="muted small">{evt.notes}</p> : null}
                  </div>
                  <div className="row-side">
                    <a className="btn btn-ghost btn-small" href={`/api/calendar.ics?eventId=${evt.id}`} download={`lgbids-event-${evt.id}.ics`} title="Download this event as .ics">
                      .ics
                    </a>
                    <button type="button" className="btn btn-ghost btn-small" disabled={action.busy} onClick={() => void removeEvent(evt)}>
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Upcoming bid closing dates"
          actions={
            <Link to="/opportunities?view=suitable" className="small">
              All suitable bids
            </Link>
          }
        >
          {oppsRes.loading && !oppsRes.data ? <SkeletonList rows={4} label="Loading deadlines…" /> : null}
          {oppsRes.data && openOpps.length === 0 ? (
            <Empty title="No open bid closing dates.">
              <p>Closing dates for open suitable bids appear here automatically and are included in your .ics export.</p>
            </Empty>
          ) : (
            <ul className="rows">
              {openOpps.map((o) => {
                const c = fmt.closing(o.closesAt, o.closesAtPrecision, o.closesAtRaw);
                return (
                  <li key={o.id} className="row">
                    <div className="row-main">
                      <Link to={`/opportunities/${o.id}`} className="row-title">
                        {o.title}
                      </Link>
                      <p className="row-meta">{o.organization}</p>
                    </div>
                    <div className="row-side">
                      <span className={c.soon ? 'text-warn strong' : 'strong'}>{c.relative}</span>
                      <span className="muted small">{c.absolute}</span>
                      <a className="small" href={`/api/calendar.ics?id=${o.id}`} download={`lgbids-bid-${o.id}.ics`}>
                        Add .ics
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <Dialog
        open={addOpen}
        title="Add calendar event"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAddOpen(false)} disabled={action.busy}>
              Cancel
            </button>
            <button type="submit" form="add-cal-event-form" className="btn btn-primary" disabled={action.busy || !title.trim()}>
              {action.busy ? 'Saving…' : 'Save event'}
            </button>
          </>
        }
      >
        <form id="add-cal-event-form" className="stack" onSubmit={(e) => void handleAdd(e)}>
          <Field label="Event title">
            <input
              type="text"
              required
              maxLength={240}
              placeholder="e.g. Mandatory site walkthrough – Westhills fields"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="grid-2">
            <Field label="Kind">
              <select value={kind} onChange={(e) => setKind(e.target.value as CalendarEventKind)}>
                {CALENDAR_EVENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CALENDAR_EVENT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date & time">
              <input type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </Field>
          </div>
          <Field label="Linked bid" optional>
            <select value={opportunityId} onChange={(e) => setOpportunityId(e.target.value)}>
              <option value="">None (general event)</option>
              {openOpps.map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {o.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Location" optional>
            <input type="text" maxLength={300} placeholder="Address, park, or portal URL" value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
          <Field label="Notes" optional>
            <textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </form>
      </Dialog>
    </>
  );
}
