import { buildIcsCalendar, icsEscape, icsFold, type CalendarEventRecord } from '../../shared/ics.js';
import type { Opportunity } from '../../shared/schemas.js';

export { icsEscape, icsFold };

/** A calendar with closing dates (and optional tracked site meetings / milestones). */
export function buildCalendar(opportunities: Opportunity[], now: Date, zone: string, events: readonly CalendarEventRecord[] = []): string {
  return buildIcsCalendar({ opportunities, events, now, zone, calName: 'Bid closing dates' });
}
