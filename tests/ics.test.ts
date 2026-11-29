import { afterEach, describe, expect, it } from 'vitest';
import { buildIcsCalendar, icsEscape, icsFold, type CalendarEventRecord } from '../src/shared/ics.js';
import type { Opportunity } from '../src/shared/schemas.js';
import { closeHarnesses, harness, seedOpportunity } from './helpers/apiHarness.js';

afterEach(closeHarnesses);

describe('RFC 5545 .ics calendar generator', () => {
  it('escapes commas, semicolons, backslashes, and newlines', () => {
    expect(icsEscape('A\\B; C, D\nE\r\nF')).toBe('A\\\\B\\; C\\, D\\nE\\nF');
  });

  it('folds lines cleanly at 75 UTF-8 octets without splitting multi-byte characters', () => {
    const longLine = `SUMMARY:${'Garry Oak — Saanich Boulevard Landscaping ’26 '.repeat(4)}`;
    const folded = icsFold(longLine);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(Buffer.byteLength(seg, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(longLine);
  });

  it('generates valid VCALENDAR with closing dates and tracked site meetings', () => {
    const opp: Opportunity = {
      id: 42,
      sourceId: 'saanich-rss',
      sourceName: 'District of Saanich',
      externalId: 'rfq-42',
      title: 'Boulevard Mowing; Trimming, and Edging',
      organization: 'District of Saanich',
      referenceNumber: 'RFQ 26-140',
      noticeType: 'RFQ',
      description: '',
      url: 'https://saanich.example/bids/42',
      publishedAt: null,
      closesAt: '2026-07-03T06:59:59Z',
      closesAtPrecision: 'date',
      closesAtRaw: 'July 2, 2026',
      location: 'Saanich, BC',
      categories: [],
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      documents: [],
      submissionMethod: 'email',
      submissionEmail: '',
      submissionUrl: '',
      status: 'open',
      suitabilityScore: 86,
      decision: 'suitable',
      userDecision: 'pursue',
      analysis: null,
      duplicateOf: null,
      firstSeenAt: '2026-06-15T00:00:00Z',
      lastSeenAt: '2026-06-15T00:00:00Z',
      application: null,
      alertsMuted: false,
      unseenChanges: 0,
      lastChangedAt: null,
    };

    const events: CalendarEventRecord[] = [
      {
        id: 1,
        opportunityId: 42,
        opportunityTitle: opp.title,
        title: 'Mandatory walkthrough at Westhills',
        kind: 'site_meeting',
        startsAt: '2026-06-24T17:00:00Z',
        location: 'Westhills Stadium Parking Lot, Langford, BC',
        notes: 'Bring measuring wheel.',
        completed: false,
      },
      {
        id: 2,
        opportunityId: 42,
        title: 'Old completed check-in',
        kind: 'follow_up',
        startsAt: '2026-06-10T17:00:00Z',
        location: '',
        notes: '',
        completed: true,
      },
    ];

    const ics = buildIcsCalendar({
      opportunities: [opp],
      events,
      now: new Date('2026-06-15T20:00:00Z'),
      zone: 'America/Vancouver',
    });

    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    // Completed event excluded by default, leaving 1 closing + 1 active site meeting.
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('UID:opportunity-42@lgbids');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260702');
    expect(ics).toContain('DTEND;VALUE=DATE:20260703');
    expect(ics).toContain('UID:cal-event-1@lgbids');
    expect(ics).toContain('DTSTART:20260624T170000Z');
    expect(ics).toContain('DTEND:20260624T180000Z');
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('LOCATION:Westhills Stadium Parking Lot\\, Langford\\, BC');
    expect(unfolded).not.toContain('Old completed check-in');

    // includeCompleted=true includes completed events with STATUS:COMPLETED
    const withDone = buildIcsCalendar({ opportunities: [], events, includeCompleted: true });
    expect(withDone).toContain('STATUS:COMPLETED');
  });
});

describe('calendar events API', () => {
  it('supports create, list, toggle completed, delete, and includes active events in /api/calendar.ics', async () => {
    const h = await harness();
    const oppId = seedOpportunity(h.deps, { title: 'Sports Field Turf Care', closesAt: '2026-07-09T21:00:00Z' });

    const createRes = await h.app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      payload: {
        opportunityId: oppId,
        title: 'Site walkthrough at Westhills',
        kind: 'site_meeting',
        startsAt: '2026-06-25T17:00:00Z',
        location: 'Langford, BC',
        notes: 'Sign attendance sheet.',
      },
    });
    expect(createRes.statusCode).toBe(200);
    const created = createRes.json();
    expect(created.completed).toBe(false);
    expect(created.opportunityTitle).toBe('Sports Field Turf Care');

    const icsRes = await h.app.inject({ method: 'GET', url: '/api/calendar.ics' });
    expect(icsRes.statusCode).toBe(200);
    expect(icsRes.body.replace(/\r\n /g, '')).toContain('Site walkthrough at Westhills');

    const patchRes = await h.app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.id}`,
      payload: { completed: true },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().completed).toBe(true);

    // Completed events are omitted from the active /api/calendar.ics feed.
    const icsAfter = await h.app.inject({ method: 'GET', url: '/api/calendar.ics' });
    expect(icsAfter.body.replace(/\r\n /g, '')).not.toContain('Site walkthrough at Westhills');

    const delRes = await h.app.inject({ method: 'DELETE', url: `/api/calendar/events/${created.id}` });
    expect(delRes.statusCode).toBe(200);
    expect((await h.app.inject({ method: 'GET', url: '/api/calendar/events' })).json()).toEqual([]);
  });
});
