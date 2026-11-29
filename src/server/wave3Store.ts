import type { EstimateLine, ScopeItem } from '../shared/estimate.js';
import type { CalendarEventInput, CalendarEventPatch, CalendarEventRecord } from '../shared/ics.js';
import type { BidScorecard } from '../shared/scorecard.js';
import type { Store } from './contracts.js';

/**
 * Lightweight persistence for Wave 3 user-facing metadata (estimate lines,
 * bid/no-bid scorecards, estimated contract value, scope items, and tracked
 * calendar events) stored in the existing `settings` table so SQLite schema
 * version 3 stays untouched and backwards-compatible.
 */

export interface StoredOpportunityMeta {
  estimatedValue?: number | null;
  scopeItems?: ScopeItem[];
  scorecard?: BidScorecard | null;
}

const KEY_OPP_META = 'w3.opportunityMeta';
const KEY_APP_ESTIMATES = 'w3.estimateLines';
const KEY_CAL_EVENTS = 'w3.calendarEvents';

function readMap<T>(store: Store, key: string): Record<string, T> {
  const raw = store.getSetting(key);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, T>) : {};
}

export function getAllOpportunityMeta(store: Store): Record<string, StoredOpportunityMeta> {
  return readMap<StoredOpportunityMeta>(store, KEY_OPP_META);
}

export function getOpportunityMeta(store: Store, id: number): StoredOpportunityMeta | undefined {
  return getAllOpportunityMeta(store)[String(id)];
}

export function patchOpportunityMeta(store: Store, id: number, patch: StoredOpportunityMeta, now: Date): StoredOpportunityMeta {
  const map = getAllOpportunityMeta(store);
  const current = map[String(id)] ?? {};
  const next: StoredOpportunityMeta = { ...current };
  if (patch.estimatedValue !== undefined) next.estimatedValue = patch.estimatedValue;
  if (patch.scopeItems !== undefined) next.scopeItems = patch.scopeItems;
  if (patch.scorecard !== undefined) {
    next.scorecard = patch.scorecard ? { ...patch.scorecard, updatedAt: now.toISOString() } : null;
  }
  map[String(id)] = next;
  store.setSetting(KEY_OPP_META, map, now);
  return next;
}

export function getEstimateLines(store: Store, applicationId: number): EstimateLine[] {
  const map = readMap<EstimateLine[]>(store, KEY_APP_ESTIMATES);
  const lines = map[String(applicationId)];
  return Array.isArray(lines) ? lines : [];
}

export function setEstimateLines(store: Store, applicationId: number, lines: EstimateLine[], now: Date): EstimateLine[] {
  const map = readMap<EstimateLine[]>(store, KEY_APP_ESTIMATES);
  map[String(applicationId)] = lines;
  store.setSetting(KEY_APP_ESTIMATES, map, now);
  return lines;
}

interface StoredCalendarState {
  nextId: number;
  items: CalendarEventRecord[];
}

function readCalendarState(store: Store): StoredCalendarState {
  const raw = store.getSetting(KEY_CAL_EVENTS) as Partial<StoredCalendarState> | undefined;
  const items = Array.isArray(raw?.items) ? raw.items : [];
  const nextId = typeof raw?.nextId === 'number' && raw.nextId > 0 ? raw.nextId : items.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  return { nextId, items };
}

export function listCalendarEvents(store: Store): CalendarEventRecord[] {
  const { items } = readCalendarState(store);
  return [...items]
    .map((e) => ({
      ...e,
      opportunityTitle: e.opportunityId ? store.getOpportunity(e.opportunityId)?.title ?? e.opportunityTitle : e.opportunityTitle,
    }))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export function createCalendarEvent(store: Store, input: CalendarEventInput, now: Date): CalendarEventRecord {
  const state = readCalendarState(store);
  const record: CalendarEventRecord = {
    id: state.nextId,
    opportunityId: input.opportunityId,
    opportunityTitle: input.opportunityId ? store.getOpportunity(input.opportunityId)?.title : undefined,
    title: input.title,
    kind: input.kind,
    startsAt: new Date(input.startsAt).toISOString(),
    location: input.location,
    notes: input.notes,
    completed: input.completed,
  };
  store.setSetting(KEY_CAL_EVENTS, { nextId: state.nextId + 1, items: [...state.items, record] }, now);
  return record;
}

export function updateCalendarEvent(store: Store, id: number, patch: CalendarEventPatch, now: Date): CalendarEventRecord | undefined {
  const state = readCalendarState(store);
  const idx = state.items.findIndex((e) => e.id === id);
  if (idx < 0) return undefined;
  const current = state.items[idx]!;
  const opportunityId = patch.opportunityId !== undefined ? patch.opportunityId : current.opportunityId;
  const next: CalendarEventRecord = {
    ...current,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
    ...(patch.startsAt !== undefined ? { startsAt: new Date(patch.startsAt).toISOString() } : {}),
    ...(patch.location !== undefined ? { location: patch.location } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
    opportunityId,
    opportunityTitle: opportunityId ? store.getOpportunity(opportunityId)?.title ?? current.opportunityTitle : undefined,
  };
  const items = state.items.slice();
  items[idx] = next;
  store.setSetting(KEY_CAL_EVENTS, { nextId: state.nextId, items }, now);
  return next;
}

export function deleteCalendarEvent(store: Store, id: number, now: Date): boolean {
  const state = readCalendarState(store);
  const items = state.items.filter((e) => e.id !== id);
  if (items.length === state.items.length) return false;
  store.setSetting(KEY_CAL_EVENTS, { nextId: state.nextId, items }, now);
  return true;
}
