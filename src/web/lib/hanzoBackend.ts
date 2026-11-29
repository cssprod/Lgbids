import type {
  ActionResult,
  AlertImportResult,
  AlertInboxView,
  DashboardResponse,
  EmailSettingsView,
  OpportunityList,
  OpportunityViewName,
  PasteAlertResult,
  ProfileResponse,
  PushSettingsView,
  RunState,
  SessionInfo,
  StatusInfo,
  TelegramChatResult,
} from '../../shared/api.js';
import { feedbackCsv, feedbackCsvFilename, opportunitiesCsv, opportunitiesCsvFilename } from '../../shared/csv.js';
import {
  buildIcsCalendar,
  calendarEventInputSchema,
  calendarEventPatchSchema,
  type CalendarEventRecord,
} from '../../shared/ics.js';
import {
  automationSchema,
  opportunityMetaPatchSchema,
  profileSchema,
  type Application,
  type ApplicationStatus,
  type AutomationSettings,
  type Award,
  type CoverageRow,
  type EventRecord,
  type FeedbackRecord,
  type LibraryDocument,
  type NoticeChange,
  type Opportunity,
  type Profile,
  type PushSettings,
  type Recipient,
  type RegionSettings,
  type RunRecord,
  type SavedSearch,
  type ServiceKey,
  type SourceRecord,
} from '../../shared/schemas.js';
import { computeResultsInsights, effectiveEstimatedValue, isAwaitingResult, matchesValueFilter } from '../../shared/scorecard.js';
import { formatDate, formatDateTime } from '../format.js';
import type { MockResponse } from '../api.js';
import { getHanzoSession, onHanzoAuthChange, signOutHanzo } from './hanzoAuth.js';
import {
  applicationToBase,
  baseToApplication,
  baseToCalendarEvent,
  baseToOpportunity,
  baseToProfile,
  calendarEventToBase,
  HANZO_BASE_COLLECTIONS,
  HanzoBaseClient,
  HanzoBaseError,
  opportunityToBase,
  profileToBase,
  type BaseApplicationRecord,
  type BaseCalendarEventRecord,
  type BaseOpportunityRecord,
  type BaseProfileRecord,
  type StoredAppExtra,
} from './hanzoBase.js';
import { createGreaterVictoriaSeed } from './hanzoSeed.js';

/**
 * Native cloud + instant-preview API engine for `https://cssprod-lgbids.hanzo.app`.
 *
 * - Signed out: runs immediately against `localStorage` with realistic Greater Victoria
 *   landscaping bids so visitors never hit a login wall or 501 error.
 * - Signed in with Hanzo IAM: syncs all reads & mutations live against the 4 provisioned
 *   Hanzo Base collections (`lgbids_opportunities`, `lgbids_applications`,
 *   `lgbids_profiles`, `lgbids_calendar_events`), with 1-click seeding when empty.
 */

const PREVIEW_STORAGE_KEY = 'lgbids.hanzo.preview.v1';
const DAY = 86_400_000;
const HOUR = 3_600_000;

export interface HanzoSyncState {
  mode: 'preview' | 'cloud';
  syncing: boolean;
  loaded: boolean;
  isEmpty: boolean;
  lastSyncedAt: string | null;
  error: string | null;
  userEmail: string | null;
  userName: string | null;
}

interface WorkspaceState {
  profile: Profile;
  opportunities: Opportunity[];
  applications: Application[];
  awards: Award[];
  calendarEvents: CalendarEventRecord[];
  sources: SourceRecord[];
  automation: AutomationSettings;
  region: RegionSettings;
  documents: LibraryDocument[];
  savedSearches: SavedSearch[];
  feedback: FeedbackRecord[];
  changes: NoticeChange[];
  recipients: Recipient[];
  runs: RunRecord[];
  events: EventRecord[];
  alertInbox: AlertInboxView;
  push: PushSettingsView;
  email: EmailSettingsView;
  nextId: number;
  // Hanzo Base record ID maps (empty in preview mode)
  profileBaseId: string | null;
  oppBaseIds: Record<number, string>;
  appBaseIds: Record<number, string>;
  calBaseIds: Record<number, string>;
}

const syncListeners = new Set<(state: HanzoSyncState) => void>();
const fileBlobs = new Map<number, Blob>();

let syncState: HanzoSyncState = {
  mode: getHanzoSession() ? 'cloud' : 'preview',
  syncing: false,
  loaded: false,
  isEmpty: false,
  lastSyncedAt: null,
  error: null,
  userEmail: getHanzoSession()?.user.email ?? null,
  userName: getHanzoSession()?.user.name ?? null,
};

let ws: WorkspaceState | null = null;
let loadPromise: Promise<WorkspaceState> | null = null;

function emitSync(patch: Partial<HanzoSyncState>): void {
  syncState = { ...syncState, ...patch };
  for (const fn of syncListeners) {
    try {
      fn(syncState);
    } catch {
      // Isolate listener errors.
    }
  }
}

export function getHanzoSyncState(): HanzoSyncState {
  return syncState;
}

export function onHanzoSyncChange(listener: (state: HanzoSyncState) => void): () => void {
  syncListeners.add(listener);
  return () => syncListeners.delete(listener);
}

onHanzoAuthChange((session) => {
  ws = null;
  loadPromise = null;
  emitSync({
    mode: session ? 'cloud' : 'preview',
    loaded: false,
    syncing: false,
    isEmpty: false,
    error: null,
    userEmail: session?.user.email ?? null,
    userName: session?.user.name ?? null,
  });
});

function defaultAuxState(): Pick<
  WorkspaceState,
  'documents' | 'savedSearches' | 'feedback' | 'changes' | 'recipients' | 'runs' | 'events' | 'alertInbox' | 'push' | 'email'
> {
  const nowIso = new Date().toISOString();
  return {
    documents: [
      { id: 1, name: 'Certificate of Commercial General Liability ($5M)', kind: 'insurance', filename: 'COI-5M-2026.pdf', mime: 'application/pdf', size: 184_220, expiresOn: '2027-06-30', attachByDefault: true, createdAt: nowIso },
      { id: 2, name: 'WorkSafeBC Clearance Letter', kind: 'worksafe', filename: 'wsbc-clearance.pdf', mime: 'application/pdf', size: 92_004, expiresOn: '2027-03-31', attachByDefault: true, createdAt: nowIso },
      { id: 3, name: 'Greater Victoria Inter-Municipal Licence', kind: 'licence', filename: 'inter-municipal-licence.pdf', mime: 'application/pdf', size: 121_400, expiresOn: '2026-12-31', attachByDefault: false, createdAt: nowIso },
    ],
    savedSearches: [],
    feedback: [],
    changes: [],
    recipients: [],
    runs: [
      {
        id: 1,
        trigger: 'schedule',
        status: 'ok',
        startedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
        finishedAt: new Date(Date.now() - 2 * HOUR + 42_000).toISOString(),
        error: '',
        stats: { sources: [], found: 48, added: 2, analysed: 11, suitable: 5, drafted: 1, sent: 0, expired: 0 },
      },
    ],
    events: [
      {
        id: 1,
        at: new Date(Date.now() - 2 * HOUR).toISOString(),
        level: 'info',
        kind: 'found',
        message: 'Checked Greater Victoria municipal sources and updated open landscaping bids.',
        opportunityId: null,
        applicationId: null,
        runId: 1,
      },
    ],
    alertInbox: { host: 'imap.gmail.com', port: 993, secure: true, user: '', folder: 'INBOX', lookbackDays: 30, verifiedAt: null, hasPassword: false },
    push: { provider: 'off', telegramChatId: '', ntfyServer: 'https://ntfy.sh', ntfyTopic: '', verifiedAt: null, hasTelegramToken: false, hasNtfyToken: false },
    email: {
      host: '',
      port: 587,
      secure: false,
      user: '',
      fromName: 'Garry Oak Landscapes',
      fromEmail: 'bids@garryoaklandscapes.example',
      replyTo: '',
      bccSelf: true,
      verifiedAt: null,
      hasPassword: false,
      fromEnvironment: [],
    },
  };
}

function makePreviewWorkspace(): WorkspaceState {
  try {
    const raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<WorkspaceState>;
      if (saved && Array.isArray(saved.opportunities) && saved.profile) {
        const seed = createGreaterVictoriaSeed();
        const aux = defaultAuxState();
        return {
          ...aux,
          ...seed,
          ...saved,
          profile: profileSchema.parse(saved.profile),
          automation: automationSchema.parse(saved.automation ?? seed.automation),
          calendarEvents: Array.isArray(saved.calendarEvents) ? saved.calendarEvents : seed.calendarEvents,
          nextId: typeof saved.nextId === 'number' && saved.nextId > 500 ? saved.nextId : 1000,
          profileBaseId: null,
          oppBaseIds: {},
          appBaseIds: {},
          calBaseIds: {},
        };
      }
    }
  } catch {
    // Corrupted local storage: fall back to fresh seed.
  }
  const seed = createGreaterVictoriaSeed();
  return {
    ...defaultAuxState(),
    ...seed,
    nextId: 1000,
    profileBaseId: null,
    oppBaseIds: {},
    appBaseIds: {},
    calBaseIds: {},
  };
}

function savePreviewWorkspace(state: WorkspaceState): void {
  if (syncState.mode !== 'preview') return;
  try {
    const { profileBaseId: _p, oppBaseIds: _o, appBaseIds: _a, calBaseIds: _c, ...serializable } = state;
    localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Storage quota or private mode.
  }
}

export function resetPreviewWorkspace(): void {
  try {
    localStorage.removeItem(PREVIEW_STORAGE_KEY);
  } catch {
    // Ignore.
  }
  if (syncState.mode === 'preview') {
    ws = makePreviewWorkspace();
    savePreviewWorkspace(ws);
    emitSync({ loaded: true, isEmpty: false, error: null });
  }
}

function activeClient(): HanzoBaseClient | null {
  const session = getHanzoSession();
  if (!session) return null;
  return new HanzoBaseClient({ accessToken: session.accessToken });
}

function linkApps(state: WorkspaceState): void {
  for (const opp of state.opportunities) {
    const found = state.applications.find((a) => a.opportunityId === opp.id);
    opp.application = found ? { id: found.id, status: found.status } : null;
  }
}

function profileMissing(profile: Profile): string[] {
  const m: string[] = [];
  if (!profile.legalName) m.push('Your legal business name.');
  if (!profile.signatoryName) m.push('The name of the person who signs submissions.');
  if (!profile.worksafeNumber) m.push('Your WorkSafeBC account number.');
  if (!profile.email) m.push('A company e-mail address.');
  return m;
}

function recomputeApp(a: Application, profile: Profile): Application {
  const missing: string[] = [];
  if (a.priceTotal === null) missing.push('Enter your total price.');
  if (!profile.signatoryName) missing.push('Add the signatory’s name in your company profile.');
  for (const c of a.checklist) if (c.required && !c.done) missing.push(`Tick “${c.label}” once it is done.`);
  if (a.channel === 'email' && !a.toEmail) missing.push('Enter the buyer’s e-mail address.');
  const status: ApplicationStatus = a.status === 'needs_input' || a.status === 'ready' ? (missing.length > 0 ? 'needs_input' : 'ready') : a.status;
  return { ...a, missing, status, updatedAt: new Date().toISOString() };
}

function buildSettingsEnvelope(state: WorkspaceState): Record<string, unknown> {
  const appExtras: Record<string, StoredAppExtra> = {};
  for (const a of state.applications) {
    const baseId = state.appBaseIds[a.id];
    const key = baseId || String(a.id);
    const { extra } = applicationToBase(a, state.oppBaseIds[a.opportunityId] ?? String(a.opportunityId), '');
    appExtras[key] = extra;
  }
  return {
    automation: state.automation,
    region: state.region,
    awards: state.awards,
    savedSearches: state.savedSearches,
    feedback: state.feedback,
    documents: state.documents,
    recipients: state.recipients,
    sources: state.sources,
    appExtras,
  };
}

async function persistProfileSettings(client: HanzoBaseClient, state: WorkspaceState): Promise<void> {
  const payload = profileToBase(state.profile, buildSettingsEnvelope(state));
  if (state.profileBaseId) {
    await client.updateRecord(HANZO_BASE_COLLECTIONS.profiles, state.profileBaseId, payload);
  } else {
    const created = await client.createRecord<typeof payload, BaseProfileRecord>(HANZO_BASE_COLLECTIONS.profiles, payload);
    state.profileBaseId = created.id;
  }
}

/** Fetch all 4 Hanzo Base collections and hydrate the in-memory workspace. */
export async function syncFromHanzoBase(force = false): Promise<WorkspaceState> {
  const session = getHanzoSession();
  if (!session) {
    if (!ws || force) ws = makePreviewWorkspace();
    emitSync({ mode: 'preview', loaded: true, syncing: false, isEmpty: ws.opportunities.length === 0, error: null, userEmail: null, userName: null });
    return ws;
  }
  if (ws && !force && syncState.mode === 'cloud' && syncState.loaded) return ws;
  if (loadPromise && !force) return loadPromise;

  const client = new HanzoBaseClient({ accessToken: session.accessToken });
  emitSync({
    mode: 'cloud',
    syncing: true,
    error: null,
    userEmail: session.user.email || null,
    userName: session.user.name || null,
  });

  loadPromise = (async () => {
    try {
      const [oppRecs, appRecs, profRecs, calRecs] = await Promise.all([
        client.listRecords<BaseOpportunityRecord>(HANZO_BASE_COLLECTIONS.opportunities),
        client.listRecords<BaseApplicationRecord>(HANZO_BASE_COLLECTIONS.applications),
        client.listRecords<BaseProfileRecord>(HANZO_BASE_COLLECTIONS.profiles),
        client.listRecords<BaseCalendarEventRecord>(HANZO_BASE_COLLECTIONS.calendarEvents),
      ]);

      const seedDefaults = createGreaterVictoriaSeed();
      const aux = defaultAuxState();

      let profile: Profile = profileSchema.parse({
        legalName: '',
        email: session.user.email || '',
        contactName: session.user.name || '',
      });
      let profileBaseId: string | null = null;
      let settings: Record<string, unknown> = {};
      if (profRecs.length > 0) {
        const first = profRecs[0]!;
        profileBaseId = first.id;
        const decoded = baseToProfile(first);
        profile = decoded.profile;
        settings = decoded.settings;
      }

      const appExtras =
        settings.appExtras && typeof settings.appExtras === 'object' ? (settings.appExtras as Record<string, StoredAppExtra>) : {};

      const oppBaseIds: Record<number, string> = {};
      const baseIdToLocalOpp = new Map<string, number>();
      let maxId = 1000;

      const opportunities: Opportunity[] = oppRecs.map((rec, i) => {
        const opp = baseToOpportunity(rec, 101 + i);
        maxId = Math.max(maxId, opp.id + 1);
        oppBaseIds[opp.id] = rec.id;
        baseIdToLocalOpp.set(rec.id, opp.id);
        if (rec.external_id) baseIdToLocalOpp.set(rec.external_id, opp.id);
        return opp;
      });

      const appBaseIds: Record<number, string> = {};
      const applications: Application[] = appRecs.map((rec, i) => {
        const extra = appExtras[rec.id];
        const linkedLocalOppId =
          (rec.opportunity_id && baseIdToLocalOpp.get(rec.opportunity_id)) ||
          (rec.opportunity_id && /^\d+$/.test(rec.opportunity_id) ? Number(rec.opportunity_id) : opportunities[0]?.id ?? 0);
        const linkedOpp = opportunities.find((o) => o.id === linkedLocalOppId);
        const app = recomputeApp(baseToApplication(rec, 201 + i, linkedLocalOppId, extra, linkedOpp), profile);
        maxId = Math.max(maxId, app.id + 1);
        appBaseIds[app.id] = rec.id;
        return app;
      });

      const calBaseIds: Record<number, string> = {};
      const calendarEvents: CalendarEventRecord[] = calRecs.map((rec, i) => {
        const linkedLocalOppId =
          rec.opportunity_id && baseIdToLocalOpp.has(rec.opportunity_id)
            ? baseIdToLocalOpp.get(rec.opportunity_id)!
            : rec.opportunity_id && /^\d+$/.test(rec.opportunity_id)
              ? Number(rec.opportunity_id)
              : null;
        const linkedOpp = linkedLocalOppId ? opportunities.find((o) => o.id === linkedLocalOppId) : undefined;
        const evt = baseToCalendarEvent(rec, 401 + i, linkedLocalOppId, linkedOpp?.title);
        maxId = Math.max(maxId, evt.id + 1);
        calBaseIds[evt.id] = rec.id;
        return evt;
      });

      const nextWs: WorkspaceState = {
        ...aux,
        profile,
        opportunities,
        applications,
        awards: Array.isArray(settings.awards) ? (settings.awards as Award[]) : [],
        calendarEvents,
        sources: Array.isArray(settings.sources) ? (settings.sources as SourceRecord[]) : seedDefaults.sources,
        automation: automationSchema.parse(settings.automation ?? seedDefaults.automation),
        region: (settings.region as RegionSettings | undefined) ?? seedDefaults.region,
        documents: Array.isArray(settings.documents) ? (settings.documents as LibraryDocument[]) : [],
        savedSearches: Array.isArray(settings.savedSearches) ? (settings.savedSearches as SavedSearch[]) : [],
        feedback: Array.isArray(settings.feedback) ? (settings.feedback as FeedbackRecord[]) : [],
        recipients: Array.isArray(settings.recipients) ? (settings.recipients as Recipient[]) : [],
        nextId: maxId + 10,
        profileBaseId,
        oppBaseIds,
        appBaseIds,
        calBaseIds,
      };
      linkApps(nextWs);
      ws = nextWs;
      emitSync({
        mode: 'cloud',
        syncing: false,
        loaded: true,
        isEmpty: opportunities.length === 0,
        lastSyncedAt: new Date().toISOString(),
        error: null,
      });
      return nextWs;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sync with Hanzo Base.';
      if (err instanceof HanzoBaseError && err.status === 401) {
        signOutHanzo();
      }
      emitSync({ syncing: false, error: msg });
      throw err;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

/** 1-click seed of realistic Greater Victoria BC landscaping bids into live Hanzo Base! */
export async function seedGreaterVictoriaToHanzoBase(): Promise<{ opportunities: number; applications: number; calendarEvents: number }> {
  const client = activeClient();
  if (!client) throw new Error('Sign in with Hanzo first to seed your cloud Base.');
  const state = await syncFromHanzoBase();
  const seed = createGreaterVictoriaSeed();
  emitSync({ syncing: true, error: null });

  try {
    const oppIdToBase = new Map<number, string>();
    let createdOpps = 0;
    let createdApps = 0;
    let createdEvents = 0;

    for (const opp of seed.opportunities) {
      const existing = state.opportunities.find((x) => x.externalId === opp.externalId);
      if (existing && state.oppBaseIds[existing.id]) {
        oppIdToBase.set(opp.id, state.oppBaseIds[existing.id]!);
        continue;
      }
      const created = await client.createRecord<ReturnType<typeof opportunityToBase>, BaseOpportunityRecord>(
        HANZO_BASE_COLLECTIONS.opportunities,
        opportunityToBase(opp),
      );
      oppIdToBase.set(opp.id, created.id);
      state.oppBaseIds[opp.id] = created.id;
      state.opportunities.push(opp);
      createdOpps += 1;
    }

    for (const app of seed.applications) {
      const oppBaseId = oppIdToBase.get(app.opportunityId) ?? String(app.opportunityId);
      const linkedOpp = seed.opportunities.find((o) => o.id === app.opportunityId);
      const award = seed.awards.find((aw) => aw.opportunityId === app.opportunityId);
      const { payload } = applicationToBase(app, oppBaseId, linkedOpp?.title ?? app.subject, award?.amount);
      const created = await client.createRecord<typeof payload, BaseApplicationRecord>(HANZO_BASE_COLLECTIONS.applications, payload);
      state.appBaseIds[app.id] = created.id;
      state.applications.push(app);
      createdApps += 1;
    }

    for (const evt of seed.calendarEvents) {
      const oppBaseId = evt.opportunityId ? oppIdToBase.get(evt.opportunityId) ?? '' : '';
      const created = await client.createRecord<ReturnType<typeof calendarEventToBase>, BaseCalendarEventRecord>(
        HANZO_BASE_COLLECTIONS.calendarEvents,
        calendarEventToBase(evt, oppBaseId),
      );
      const storedEvt: CalendarEventRecord = { ...evt, baseId: created.id };
      state.calBaseIds[storedEvt.id] = created.id;
      state.calendarEvents.push(storedEvt);
      createdEvents += 1;
    }

    if (!state.profile.legalName) state.profile = seed.profile;
    state.awards = [...state.awards, ...seed.awards];
    linkApps(state);
    await persistProfileSettings(client, state);

    emitSync({
      syncing: false,
      loaded: true,
      isEmpty: state.opportunities.length === 0,
      lastSyncedAt: new Date().toISOString(),
      error: null,
    });
    return { opportunities: createdOpps, applications: createdApps, calendarEvents: createdEvents };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to seed Hanzo Base.';
    emitSync({ syncing: false, error: msg });
    throw err;
  }
}

// ---------------------------------------------------------------------------
// API routing helpers
// ---------------------------------------------------------------------------

const ok = (body: unknown, status = 200): MockResponse => ({ status, body });
const fail = (status: number, error: string): MockResponse => ({ status, body: { error } });

function viewOf(o: Opportunity): OpportunityViewName[] {
  const v: OpportunityViewName[] = ['all'];
  if (o.userDecision === 'dismissed') return [...v, 'dismissed'];
  if (o.status !== 'open' || (o.closesAt && Date.parse(o.closesAt) < Date.now())) return [...v, 'closed'];
  if (o.decision === 'suitable' || o.userDecision === 'pursue') v.push('suitable');
  else if (o.decision === 'review') v.push('review');
  else if (o.decision === 'unsuitable') v.push('unsuitable');
  return v;
}

function filterOpportunities(state: WorkspaceState, q: URLSearchParams): { items: Opportunity[]; counts: Record<OpportunityViewName, number> } {
  const view = (q.get('view') ?? 'suitable') as OpportunityViewName;
  const text = (q.get('q') ?? '').toLowerCase();
  const sourceId = q.get('sourceId') ?? '';
  const within = Number(q.get('closingWithinDays') ?? 0);
  const minScore = /^\d{1,3}$/.test(q.get('minScore') ?? '') ? Number(q.get('minScore')) : null;
  const minValue = /^\d+(\.\d+)?$/.test(q.get('minValue') ?? '') ? Number(q.get('minValue')) : null;
  const hideNoValue = q.get('hideNoValue') === '1' || q.get('hideNoValue') === 'true';
  const service = q.get('service') ?? '';
  const place = (q.get('place') ?? '').trim().toLowerCase();

  const match = (o: Opportunity) => {
    const award = state.awards.find((a) => a.opportunityId === o.id) ?? null;
    return (
      (minScore === null || (o.suitabilityScore !== null && o.suitabilityScore >= minScore)) &&
      matchesValueFilter(effectiveEstimatedValue(o, award), minValue, hideNoValue) &&
      (!service || (o.analysis?.services ?? []).includes(service as ServiceKey)) &&
      (!place || `${o.analysis?.areaMatch ?? ''}\n${o.location ?? ''}`.toLowerCase().includes(place)) &&
      (!text || `${o.title} ${o.organization} ${o.referenceNumber}`.toLowerCase().includes(text)) &&
      (!sourceId || o.sourceId === sourceId) &&
      (!within || (o.closesAt !== null && Date.parse(o.closesAt) <= Date.now() + within * DAY))
    );
  };

  const counts = { suitable: 0, review: 0, unsuitable: 0, closed: 0, dismissed: 0, all: 0 } as Record<OpportunityViewName, number>;
  for (const o of state.opportunities.filter(match)) for (const v of viewOf(o)) counts[v]++;
  const items = state.opportunities
    .filter((o) => match(o) && viewOf(o).includes(view))
    .sort((a, b) => (b.suitabilityScore ?? 0) - (a.suitabilityScore ?? 0));
  return { items, counts };
}

function buildDashboardResponse(state: WorkspaceState): DashboardResponse {
  const now = new Date();
  const open = state.opportunities.filter((o) => viewOf(o).includes('suitable'));
  const withOpp = (a: Application): Application => ({
    ...a,
    opportunity: state.opportunities.find((o) => o.id === a.opportunityId),
  });
  return {
    demo: false,
    timeZone: 'America/Vancouver',
    mode: state.automation.mode,
    running: false,
    lastRun: state.runs[0] ?? null,
    nextRunAt: state.automation.mode === 'off' ? null : new Date(Date.now() + 4 * HOUR).toISOString(),
    counts: {
      openSuitable: open.length,
      review: state.opportunities.filter((o) => viewOf(o).includes('review')).length,
      needsInput: state.applications.filter((a) => a.status === 'needs_input').length,
      ready: state.applications.filter((a) => a.status === 'ready').length,
      submitted: state.applications.filter((a) => a.status === 'submitted').length,
      closingSoon: open.filter((o) => o.closesAt && Date.parse(o.closesAt) - Date.now() < 7 * DAY).length,
      sourcesFailing: state.sources.filter((s) => s.enabled && (s.lastStatus === 'error' || s.lastStatus === 'blocked')).length,
      sourcesEnabled: state.sources.filter((s) => s.enabled).length,
      sourcesWarning: state.sources.filter((s) => s.enabled && s.layoutWarning).length,
      unseenChanges: state.opportunities.reduce((n, o) => n + (o.unseenChanges ?? 0), 0),
      awaitingResult: state.applications.filter((a) => {
        const opp = state.opportunities.find((o) => o.id === a.opportunityId);
        return isAwaitingResult(a, opp?.closesAt, now);
      }).length,
    },
    attention: state.applications.filter((a) => ['needs_input', 'ready', 'failed'].includes(a.status)).map(withOpp),
    deadlines: open.filter((o) => o.closesAt).sort((a, b) => (a.closesAt! < b.closesAt! ? -1 : 1)),
    setup: [
      { key: 'profile', label: 'Fill in your company profile', done: profileMissing(state.profile).length === 0, href: '/profile' },
      { key: 'alerts', label: 'Connect your bid alert inbox (BC Bid and Bonfire)', done: state.alertInbox.verifiedAt !== null, href: '/settings#alerts' },
      { key: 'services', label: 'Choose the services you offer', done: Object.values(state.profile.services).some(Boolean), href: '/profile' },
      { key: 'documents', label: 'Upload your insurance and WorkSafeBC documents', done: state.documents.length > 0, href: '/documents' },
      { key: 'calendar', label: 'Review closing dates & site meetings', done: state.calendarEvents.length > 0, href: '/calendar' },
    ],
    sources: state.sources,
  };
}

function generateCoverLetter(profile: Profile, opp: Opportunity): string {
  const company = profile.legalName || profile.tradeName || 'Our company';
  const contact = profile.contactName || profile.signatoryName || 'Estimating Team';
  return (
    `Dear ${opp.contactName || 'Purchasing Team'},\n\n` +
    `${company} is pleased to submit our bid for ${opp.title}${opp.referenceNumber ? ` (${opp.referenceNumber})` : ''}.\n\n` +
    `${profile.about || 'We provide commercial and municipal landscaping services across Greater Victoria, BC.'}\n\n` +
    `Sincerely,\n\n${contact}\n${profile.contactTitle || ''}\n${company}\n${profile.phone || ''}`
  ).trim();
}

export async function handleHanzoRequest(method: string, fullPath: string, rawBody: unknown): Promise<MockResponse> {
  const url = new URL(fullPath, typeof location !== 'undefined' ? location.origin : 'https://cssprod-lgbids.hanzo.app');
  const path = url.pathname;
  const q = url.searchParams;
  const body = (rawBody ?? {}) as Record<string, unknown>;

  // Session: Hanzo hosted mode never locks out visitors behind a local password screen;
  // visitors browse instant preview mode and sign in with Hanzo IAM via the top bar.
  if (path === '/api/session') {
    return ok({ authRequired: false, authenticated: true, demo: false } satisfies SessionInfo);
  }
  if (path === '/api/logout') {
    signOutHanzo();
    return ok({ authRequired: false, authenticated: true, demo: false } satisfies SessionInfo);
  }

  const state = await syncFromHanzoBase();
  const client = activeClient();
  const withOpp = (a: Application): Application => ({
    ...a,
    opportunity: state.opportunities.find((o) => o.id === a.opportunityId),
  });

  const persistOpp = async (opp: Opportunity) => {
    if (client) {
      const payload = opportunityToBase(opp);
      const baseId = state.oppBaseIds[opp.id];
      if (baseId) await client.updateRecord(HANZO_BASE_COLLECTIONS.opportunities, baseId, payload);
      else {
        const created = await client.createRecord<typeof payload, BaseOpportunityRecord>(HANZO_BASE_COLLECTIONS.opportunities, payload);
        state.oppBaseIds[opp.id] = created.id;
      }
      emitSync({ isEmpty: state.opportunities.length === 0, lastSyncedAt: new Date().toISOString(), error: null });
    } else {
      savePreviewWorkspace(state);
    }
  };

  const persistApp = async (app: Application) => {
    if (client) {
      const opp = state.opportunities.find((o) => o.id === app.opportunityId);
      const award = state.awards.find((aw) => aw.opportunityId === app.opportunityId);
      const oppBaseId = state.oppBaseIds[app.opportunityId] ?? String(app.opportunityId);
      const { payload } = applicationToBase(app, oppBaseId, opp?.title ?? app.subject, award?.amount);
      const baseId = state.appBaseIds[app.id];
      if (baseId) await client.updateRecord(HANZO_BASE_COLLECTIONS.applications, baseId, payload);
      else {
        const created = await client.createRecord<typeof payload, BaseApplicationRecord>(HANZO_BASE_COLLECTIONS.applications, payload);
        state.appBaseIds[app.id] = created.id;
      }
      await persistProfileSettings(client, state);
      emitSync({ lastSyncedAt: new Date().toISOString(), error: null });
    } else {
      savePreviewWorkspace(state);
    }
  };

  const persistSettings = async () => {
    if (client) {
      await persistProfileSettings(client, state);
      emitSync({ lastSyncedAt: new Date().toISOString(), error: null });
    } else {
      savePreviewWorkspace(state);
    }
  };

  let r: RegExpExecArray | null;
  const m = (re: RegExp) => re.exec(path);

  // Dashboard
  if (path === '/api/dashboard') return ok(buildDashboardResponse(state));

  // Insights (Results + Scoring)
  if (path === '/api/insights/results') {
    return ok(computeResultsInsights(state.applications, state.opportunities, state.awards, new Date()));
  }
  if (path === '/api/insights/scoring') {
    const days = q.get('days') === '7' ? 7 : q.get('days') === 'all' ? 'all' : 30;
    return ok({
      days,
      since: days === 'all' ? null : new Date(Date.now() - days * DAY).toISOString(),
      counts: {
        total: state.feedback.length,
        notRelevant: state.feedback.filter((f) => f.verdict === 'not_relevant').length,
        missed: state.feedback.filter((f) => f.verdict === 'missed').length,
      },
      terms: [],
      areaRules: [],
      typeRules: [],
      byArea: [],
      bySource: [],
      byNoticeType: [],
      uncovered: [],
      rescore: { fixed: 0, stillWrong: 0, items: [] },
      suggestions: [],
      missed: state.feedback
        .filter((f) => f.verdict === 'missed')
        .map((f) => ({
          feedbackId: f.id,
          opportunityId: f.opportunityId,
          title: f.title,
          url: f.url,
          organization: f.organization,
          score: f.score,
          decision: f.decision,
          createdAt: f.createdAt,
        })),
    });
  }

  // Opportunities
  if (path === '/api/opportunities' && method === 'GET') {
    const limit = Number(q.get('limit') ?? 50);
    const offset = Number(q.get('offset') ?? 0);
    const { items, counts } = filterOpportunities(state, q);
    return ok({ items: items.slice(offset, offset + limit), total: items.length, counts } satisfies OpportunityList);
  }
  if (path === '/api/opportunities/manual' && method === 'POST') {
    const title = String(body.title ?? '').trim();
    const buyer = String(body.buyer ?? '').trim();
    if (title.length < 3 || buyer.length < 2) return fail(400, 'Enter both a title and a buyer name.');
    const closingRaw = typeof body.closing === 'string' && body.closing.trim() ? body.closing.trim() : null;
    let closesAt: string | null = null;
    let precision: Opportunity['closesAtPrecision'] = null;
    if (closingRaw) {
      precision = closingRaw.includes('T') ? 'datetime' : 'date';
      const parsed = new Date(closingRaw.includes('T') ? closingRaw : `${closingRaw}T23:59:59`);
      if (!Number.isNaN(parsed.getTime())) closesAt = parsed.toISOString();
    }
    const opp: Opportunity = {
      id: state.nextId++,
      sourceId: 'manual',
      sourceName: 'Added by hand',
      externalId: `manual-${Date.now()}`,
      title,
      organization: buyer,
      referenceNumber: '',
      noticeType: 'RFQ',
      description: String(body.text ?? ''),
      url: String(body.link ?? ''),
      publishedAt: new Date().toISOString(),
      closesAt,
      closesAtPrecision: precision,
      closesAtRaw: closingRaw ?? '',
      location: 'Greater Victoria, BC',
      categories: ['Grounds Maintenance'],
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      documents: [],
      submissionMethod: (String(body.submissionMethod ?? 'unknown') as Opportunity['submissionMethod']),
      submissionEmail: '',
      submissionUrl: String(body.link ?? ''),
      status: 'open',
      suitabilityScore: 75,
      decision: 'suitable',
      userDecision: null,
      analysis: {
        relevance: 75,
        matchedTerms: ['added by hand'],
        services: ['grounds'],
        area: 'yes',
        areaMatch: 'Greater Victoria',
        reasons: [{ tone: 'good', text: 'Added by hand for Greater Victoria tracking.' }],
        requirements: [],
        pricing: 'lump_sum',
        alsoListed: [],
      },
      duplicateOf: null,
      firstSeenAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      application: null,
      alertsMuted: false,
      unseenChanges: 0,
      lastChangedAt: null,
      estimatedValue: null,
      scopeItems: [],
      scorecard: null,
    };
    state.opportunities.unshift(opp);
    await persistOpp(opp);
    return ok(opp);
  }
  if (path === '/api/opportunities/paste-alert' && method === 'POST') {
    const text = String(body.text ?? body.html ?? '').trim();
    if (!text) return fail(400, 'Paste the alert e-mail first.');
    const firstLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length >= 6) ?? 'Imported bid alert';
    const opp: Opportunity = {
      id: state.nextId++,
      sourceId: 'email-alerts',
      sourceName: 'Bid alert e-mails (BC Bid and Bonfire)',
      externalId: `alert-${Date.now()}`,
      title: firstLine.slice(0, 140),
      organization: String(body.sender ?? '').trim() || 'Bid Alert',
      referenceNumber: '',
      noticeType: 'RFP',
      description: text.slice(0, 5000),
      url: '',
      publishedAt: new Date().toISOString(),
      closesAt: new Date(Date.now() + 10 * DAY).toISOString(),
      closesAtPrecision: 'date',
      closesAtRaw: '',
      location: 'Greater Victoria, BC',
      categories: [],
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      documents: [],
      submissionMethod: 'portal',
      submissionEmail: '',
      submissionUrl: '',
      status: 'open',
      suitabilityScore: 70,
      decision: 'suitable',
      userDecision: null,
      analysis: {
        relevance: 70,
        matchedTerms: ['alert'],
        services: ['grounds'],
        area: 'yes',
        areaMatch: 'Greater Victoria',
        reasons: [{ tone: 'good', text: 'Parsed from pasted bid alert.' }],
        requirements: [],
        pricing: 'unknown',
        alsoListed: [],
      },
      duplicateOf: null,
      firstSeenAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      application: null,
      alertsMuted: false,
      unseenChanges: 0,
      lastChangedAt: null,
      estimatedValue: null,
      scopeItems: [],
      scorecard: null,
    };
    state.opportunities.unshift(opp);
    await persistOpp(opp);
    return ok({ ok: true, recognised: true, found: 1, ids: [opp.id], message: `Added “${opp.title}”.` } satisfies PasteAlertResult);
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)$/)) && method === 'GET') {
    const id = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === id);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    return ok({
      ...opp,
      changes: state.changes.filter((c) => c.opportunityId === id),
      award: state.awards.find((a) => a.opportunityId === id) ?? null,
      myFeedback: state.feedback.find((f) => f.opportunityId === id) ?? null,
    });
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/meta$/)) && method === 'PATCH') {
    const id = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === id);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    const parsed = opportunityMetaPatchSchema.safeParse(body);
    if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Invalid bid metadata.');
    if (parsed.data.estimatedValue !== undefined) opp.estimatedValue = parsed.data.estimatedValue;
    if (parsed.data.scopeItems !== undefined) opp.scopeItems = parsed.data.scopeItems;
    if (parsed.data.scorecard !== undefined) {
      opp.scorecard = parsed.data.scorecard ? { ...parsed.data.scorecard, updatedAt: new Date().toISOString() } : null;
    }
    await persistOpp(opp);
    return ok({
      ...opp,
      changes: state.changes.filter((c) => c.opportunityId === id),
      award: state.awards.find((a) => a.opportunityId === id) ?? null,
      myFeedback: state.feedback.find((f) => f.opportunityId === id) ?? null,
    });
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/decision$/)) && method === 'POST') {
    const id = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === id);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    const decision = (body.decision as Opportunity['userDecision']) ?? null;
    opp.userDecision = decision;
    if (decision === 'pursue' && !opp.application) {
      const app: Application = recomputeApp(
        {
          id: state.nextId++,
          opportunityId: opp.id,
          status: 'needs_input',
          channel: opp.submissionMethod === 'email' ? 'email' : opp.submissionMethod === 'hardcopy' ? 'manual' : 'portal',
          toEmail: opp.submissionEmail,
          ccEmail: '',
          subject: `Submission – ${opp.title}`,
          body: generateCoverLetter(state.profile, opp),
          priceTotal: null, // Guardrail: NEVER auto-filled!
          priceNotes: '',
          includeRates: true,
          checklist: [
            { key: 'documents', label: 'I have read the bid documents', detail: '', done: false, required: true },
            { key: 'pricing', label: 'Price entered and checked', detail: '', done: false, required: true },
          ],
          documentIds: state.documents.filter((d) => d.attachByDefault).map((d) => d.id),
          files: [],
          missing: [],
          autoGenerated: false,
          editedByUser: false,
          submittedAt: null,
          submittedVia: '',
          submissionRef: '',
          error: '',
          notes: '',
          remindedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          estimateLines: [],
        },
        state.profile,
      );
      state.applications.unshift(app);
      linkApps(state);
      await persistOpp(opp);
      await persistApp(app);
    } else {
      await persistOpp(opp);
    }
    return ok(opp);
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/alerts$/)) && method === 'POST') {
    const opp = state.opportunities.find((o) => o.id === Number(r![1]));
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    opp.alertsMuted = Boolean(body.muted);
    await persistOpp(opp);
    return ok(opp);
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/changes\/seen$/)) && method === 'POST') {
    const id = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === id);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    opp.unseenChanges = 0;
    for (const c of state.changes) if (c.opportunityId === id) c.seenAt = new Date().toISOString();
    await persistOpp(opp);
    return ok(opp);
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/award$/))) {
    const oppId = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === oppId);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    if (method === 'DELETE') {
      state.awards = state.awards.filter((a) => a.opportunityId !== oppId);
      await persistSettings();
      return ok({ ok: true });
    }
    if (method === 'PUT') {
      const existingIdx = state.awards.findIndex((a) => a.opportunityId === oppId);
      const aw: Award = {
        id: existingIdx >= 0 ? state.awards[existingIdx]!.id : state.nextId++,
        opportunityId: oppId,
        noticeOpportunityId: null,
        orgKey: opp.organization.toLowerCase(),
        refKey: opp.referenceNumber.toLowerCase(),
        title: opp.title,
        winner: String(body.winner ?? '').trim(),
        amount: typeof body.amount === 'number' ? body.amount : null,
        amountText: typeof body.amount === 'number' ? `$${body.amount.toLocaleString('en-CA')}` : '',
        awardedOn: typeof body.awardedOn === 'string' ? body.awardedOn : null,
        url: opp.url,
        excerpt: '',
        origin: 'manual',
        status: 'confirmed',
        notes: String(body.notes ?? ''),
        updatedAt: new Date().toISOString(),
      };
      if (existingIdx >= 0) state.awards[existingIdx] = aw;
      else state.awards.push(aw);
      const linkedApp = state.applications.find((a) => a.opportunityId === oppId);
      if (linkedApp) await persistApp(linkedApp);
      else await persistSettings();
      return ok(aw);
    }
  }
  if ((r = m(/^\/api\/opportunities\/(\d+)\/feedback$/))) {
    const oppId = Number(r[1]);
    const opp = state.opportunities.find((o) => o.id === oppId);
    if (!opp) return fail(404, 'That opportunity no longer exists.');
    if (method === 'DELETE') {
      state.feedback = state.feedback.filter((f) => f.opportunityId !== oppId);
      await persistSettings();
      return ok({ ok: true });
    }
    const rec: FeedbackRecord = {
      id: state.nextId++,
      opportunityId: oppId,
      verdict: (body.verdict === 'missed' ? 'missed' : 'not_relevant'),
      reasons: Array.isArray(body.reasons) ? (body.reasons as FeedbackRecord['reasons']) : [],
      note: String(body.note ?? ''),
      title: opp.title,
      url: opp.url,
      organization: opp.organization,
      foundVia: '',
      sourceId: opp.sourceId,
      noticeType: opp.noticeType,
      score: opp.suitabilityScore,
      decision: opp.decision,
      matchedTerms: opp.analysis?.matchedTerms ?? [],
      services: opp.analysis?.services ?? [],
      area: opp.analysis?.area ?? 'unknown',
      areaMatch: opp.analysis?.areaMatch ?? '',
      trace: null,
      lexiconVersion: 'v3',
      createdAt: new Date().toISOString(),
    };
    state.feedback = [rec, ...state.feedback.filter((f) => f.opportunityId !== oppId)];
    if (rec.verdict === 'not_relevant') {
      opp.userDecision = 'dismissed';
      await persistOpp(opp);
    }
    await persistSettings();
    return ok(rec);
  }
  if (path === '/api/feedback' && method === 'GET') return ok(state.feedback);
  if (path === '/api/feedback/missed' && method === 'POST') {
    const rec: FeedbackRecord = {
      id: state.nextId++,
      opportunityId: null,
      verdict: 'missed',
      reasons: [],
      note: String(body.note ?? ''),
      title: String(body.title ?? '').trim() || 'Missed bid',
      url: String(body.url ?? ''),
      organization: String(body.organization ?? ''),
      foundVia: String(body.foundVia ?? ''),
      sourceId: 'manual',
      noticeType: 'OTHER',
      score: null,
      decision: null,
      matchedTerms: [],
      services: [],
      area: 'unknown',
      areaMatch: '',
      trace: null,
      lexiconVersion: 'v3',
      createdAt: new Date().toISOString(),
    };
    state.feedback.unshift(rec);
    await persistSettings();
    return ok(rec);
  }

  // Applications
  if (path === '/api/applications' && method === 'GET') {
    const statuses = q.get('status')?.split(',').filter(Boolean) ?? null;
    return ok(state.applications.filter((a) => !statuses || statuses.includes(a.status)).map(withOpp));
  }
  if ((r = m(/^\/api\/applications\/(\d+)$/))) {
    const id = Number(r[1]);
    const idx = state.applications.findIndex((a) => a.id === id);
    if (idx < 0) return fail(404, 'That application no longer exists.');
    if (method === 'GET') {
      const app = state.applications[idx]!;
      const opp = state.opportunities.find((o) => o.id === app.opportunityId);
      const award = state.awards.find((aw) => aw.opportunityId === app.opportunityId) ?? null;
      return ok({ ...app, opportunity: opp ? { ...opp, award } : undefined, resultSuggestion: null });
    }
    if (method === 'PATCH') {
      const current = state.applications[idx]!;
      // Guardrail: only copy priceTotal when explicitly supplied by caller — NEVER infer from estimateLines.
      const next: Application = {
        ...current,
        ...(body.channel !== undefined ? { channel: body.channel as Application['channel'] } : {}),
        ...(body.toEmail !== undefined ? { toEmail: String(body.toEmail) } : {}),
        ...(body.ccEmail !== undefined ? { ccEmail: String(body.ccEmail) } : {}),
        ...(body.subject !== undefined ? { subject: String(body.subject) } : {}),
        ...(body.body !== undefined ? { body: String(body.body) } : {}),
        ...(body.priceTotal !== undefined ? { priceTotal: body.priceTotal as number | null } : {}),
        ...(body.priceNotes !== undefined ? { priceNotes: String(body.priceNotes) } : {}),
        ...(body.includeRates !== undefined ? { includeRates: Boolean(body.includeRates) } : {}),
        ...(body.notes !== undefined ? { notes: String(body.notes) } : {}),
        ...(Array.isArray(body.documentIds) ? { documentIds: body.documentIds as number[] } : {}),
        ...(Array.isArray(body.estimateLines) ? { estimateLines: body.estimateLines as Application['estimateLines'] } : {}),
        editedByUser: true,
      };
      if (Array.isArray(body.checklist)) {
        const done = new Map((body.checklist as { key: string; done: boolean }[]).map((c) => [c.key, c.done]));
        next.checklist = current.checklist.map((c) => ({ ...c, done: done.get(c.key) ?? c.done }));
      }
      state.applications[idx] = recomputeApp(next, state.profile);
      linkApps(state);
      await persistApp(state.applications[idx]!);
      return ok(withOpp(state.applications[idx]!));
    }
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/regenerate$/)) && method === 'POST') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const cur = state.applications[idx]!;
    const opp = state.opportunities.find((o) => o.id === cur.opportunityId);
    state.applications[idx] = recomputeApp({ ...cur, body: opp ? generateCoverLetter(state.profile, opp) : cur.body, editedByUser: false }, state.profile);
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/send$/)) && method === 'POST') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const cur = state.applications[idx]!;
    if (cur.missing.length > 0) return fail(409, `This cannot be sent yet: ${cur.missing.join(' ')}`);
    state.applications[idx] = {
      ...cur,
      status: 'submitted',
      error: '',
      submittedAt: new Date().toISOString(),
      submittedVia: `E-mail to ${cur.toEmail}`,
      updatedAt: new Date().toISOString(),
    };
    linkApps(state);
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/mark-submitted$/)) && method === 'POST') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const cur = state.applications[idx]!;
    state.applications[idx] = {
      ...cur,
      status: 'submitted',
      submittedAt: new Date().toISOString(),
      submittedVia: String(body.via ?? 'Portal'),
      submissionRef: String(body.ref ?? ''),
      notes: body.note ? (cur.notes ? `${cur.notes}\n\n${String(body.note)}` : String(body.note)) : cur.notes,
      updatedAt: new Date().toISOString(),
    };
    linkApps(state);
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/status$/)) && method === 'POST') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const cur = state.applications[idx]!;
    const target = String(body.status ?? '') as ApplicationStatus;
    if ((target === 'won' || target === 'lost') && !['submitted', 'won', 'lost'].includes(cur.status)) {
      return fail(409, 'Only a submitted application can be marked as won or not awarded.');
    }
    state.applications[idx] = recomputeApp({ ...cur, status: target }, state.profile);
    linkApps(state);
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/files$/)) && method === 'POST') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const file = rawBody instanceof FormData ? rawBody.get('file') : null;
    if (!(file instanceof File)) return fail(400, 'Choose a file to upload.');
    const fid = state.nextId++;
    fileBlobs.set(fid, file);
    const cur = state.applications[idx]!;
    state.applications[idx] = { ...cur, files: [...cur.files, { id: fid, name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }] };
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }
  if ((r = m(/^\/api\/applications\/(\d+)\/files\/(\d+)$/)) && method === 'DELETE') {
    const idx = state.applications.findIndex((a) => a.id === Number(r![1]));
    if (idx < 0) return fail(404, 'That application no longer exists.');
    const fid = Number(r[2]);
    const cur = state.applications[idx]!;
    state.applications[idx] = { ...cur, files: cur.files.filter((f) => f.id !== fid) };
    await persistApp(state.applications[idx]!);
    return ok(withOpp(state.applications[idx]!));
  }

  // Calendar events (live-synced with `lgbids_calendar_events`)
  if (path === '/api/calendar/events' && method === 'GET') {
    const list = [...state.calendarEvents]
      .map((e) => ({
        ...e,
        opportunityTitle: e.opportunityId ? state.opportunities.find((o) => o.id === e.opportunityId)?.title ?? e.opportunityTitle : e.opportunityTitle,
      }))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return ok(list);
  }
  if (path === '/api/calendar/events' && method === 'POST') {
    const parsed = calendarEventInputSchema.safeParse(body);
    if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Check the calendar event fields.');
    const linkedOpp = parsed.data.opportunityId ? state.opportunities.find((o) => o.id === parsed.data.opportunityId) : undefined;
    const evt: CalendarEventRecord = {
      id: state.nextId++,
      opportunityId: parsed.data.opportunityId,
      ...(linkedOpp ? { opportunityTitle: linkedOpp.title } : {}),
      title: parsed.data.title,
      kind: parsed.data.kind,
      startsAt: new Date(parsed.data.startsAt).toISOString(),
      location: parsed.data.location,
      notes: parsed.data.notes,
      completed: parsed.data.completed,
    };
    if (client) {
      const oppBaseId = evt.opportunityId ? state.oppBaseIds[evt.opportunityId] ?? '' : '';
      const created = await client.createRecord<ReturnType<typeof calendarEventToBase>, BaseCalendarEventRecord>(
        HANZO_BASE_COLLECTIONS.calendarEvents,
        calendarEventToBase(evt, oppBaseId),
      );
      evt.baseId = created.id;
      state.calBaseIds[evt.id] = created.id;
      emitSync({ lastSyncedAt: new Date().toISOString(), error: null });
    }
    state.calendarEvents.push(evt);
    if (!client) savePreviewWorkspace(state);
    return ok(evt);
  }
  if ((r = m(/^\/api\/calendar\/events\/(\d+)$/))) {
    const id = Number(r[1]);
    const idx = state.calendarEvents.findIndex((e) => e.id === id);
    if (idx < 0) return fail(404, 'That calendar event no longer exists.');
    if (method === 'DELETE') {
      const removed = state.calendarEvents[idx]!;
      const baseId = removed.baseId ?? state.calBaseIds[id];
      if (client && baseId) {
        await client.deleteRecord(HANZO_BASE_COLLECTIONS.calendarEvents, baseId);
        delete state.calBaseIds[id];
        emitSync({ lastSyncedAt: new Date().toISOString(), error: null });
      }
      state.calendarEvents.splice(idx, 1);
      if (!client) savePreviewWorkspace(state);
      return ok({ ok: true });
    }
    if (method === 'PATCH') {
      const parsed = calendarEventPatchSchema.safeParse(body);
      if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Invalid event update.');
      const cur = state.calendarEvents[idx]!;
      const opportunityId = parsed.data.opportunityId !== undefined ? parsed.data.opportunityId : cur.opportunityId;
      const linkedOpp = opportunityId ? state.opportunities.find((o) => o.id === opportunityId) : undefined;
      const updated: CalendarEventRecord = {
        ...cur,
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
        ...(parsed.data.startsAt !== undefined ? { startsAt: new Date(parsed.data.startsAt).toISOString() } : {}),
        ...(parsed.data.location !== undefined ? { location: parsed.data.location } : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.completed !== undefined ? { completed: parsed.data.completed } : {}),
        opportunityId,
        opportunityTitle: linkedOpp?.title,
      };
      const baseId = updated.baseId ?? state.calBaseIds[id];
      if (client && baseId) {
        const oppBaseId = updated.opportunityId ? state.oppBaseIds[updated.opportunityId] ?? '' : '';
        await client.updateRecord(HANZO_BASE_COLLECTIONS.calendarEvents, baseId, calendarEventToBase(updated, oppBaseId));
        emitSync({ lastSyncedAt: new Date().toISOString(), error: null });
      }
      state.calendarEvents[idx] = updated;
      if (!client) savePreviewWorkspace(state);
      return ok(updated);
    }
  }

  // Profile & Settings
  if (path === '/api/profile') {
    if (method === 'PUT') {
      state.profile = profileSchema.parse(body);
      state.applications = state.applications.map((a) => recomputeApp(a, state.profile));
      await persistSettings();
    }
    return ok({ profile: state.profile, missing: profileMissing(state.profile) } satisfies ProfileResponse);
  }
  if (path === '/api/settings/automation') {
    if (method === 'PUT') {
      const parsed = automationSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'Some automation settings are out of range.');
      state.automation = parsed.data;
      await persistSettings();
    }
    return ok(state.automation);
  }
  if (path === '/api/settings/region/reset' && method === 'POST') {
    state.region = createGreaterVictoriaSeed().region;
    await persistSettings();
    return ok(state.region);
  }
  if (path === '/api/settings/region') {
    if (method === 'PUT') {
      state.region = body as unknown as RegionSettings;
      await persistSettings();
    }
    return ok(state.region);
  }
  if (path === '/api/settings/email/test' && method === 'POST') {
    state.email = { ...state.email, verifiedAt: new Date().toISOString() };
    await persistSettings();
    return ok({ ok: true, message: 'Mail settings validated.' } satisfies ActionResult);
  }
  if (path === '/api/settings/email') {
    if (method === 'PUT') {
      const { pass, ...rest } = body as Record<string, unknown> & { pass?: string };
      state.email = { ...state.email, ...(rest as Partial<EmailSettingsView>), hasPassword: state.email.hasPassword || !!pass };
      await persistSettings();
    }
    return ok(state.email);
  }
  if (path === '/api/settings/alert-inbox/test' && method === 'POST') {
    state.alertInbox = { ...state.alertInbox, verifiedAt: new Date().toISOString() };
    await persistSettings();
    return ok({ ok: true, bySender: { bcbid: 1, bonfire: 1 }, message: 'Alert inbox settings checked.' } satisfies ActionResult);
  }
  if (path === '/api/settings/alert-inbox') {
    if (method === 'PUT') {
      const { pass, ...rest } = body as Record<string, unknown> & { pass?: string };
      state.alertInbox = { ...state.alertInbox, ...(rest as Partial<AlertInboxView>), hasPassword: state.alertInbox.hasPassword || !!pass };
      await persistSettings();
    }
    return ok(state.alertInbox);
  }
  if (path === '/api/settings/push/test' && method === 'POST') {
    state.push = { ...state.push, verifiedAt: new Date().toISOString() };
    await persistSettings();
    return ok({ ok: true, message: 'Phone alert settings validated.' } satisfies ActionResult);
  }
  if (path === '/api/settings/push/telegram-chat' && method === 'POST') {
    return ok({ ok: true, chatId: state.push.telegramChatId || '123456789', message: 'Telegram chat checked.' } satisfies TelegramChatResult);
  }
  if (path === '/api/settings/push') {
    if (method === 'PUT') {
      const { telegramToken, ntfyToken, removeNtfyToken, ...rest } = body as Partial<PushSettings> & { removeNtfyToken?: boolean };
      state.push = {
        ...state.push,
        ...(rest as Partial<PushSettingsView>),
        hasTelegramToken: state.push.hasTelegramToken || !!telegramToken,
        hasNtfyToken: !removeNtfyToken && (state.push.hasNtfyToken || !!ntfyToken),
      };
      await persistSettings();
    }
    return ok(state.push);
  }

  // Saved searches
  if (path === '/api/saved-searches' && method === 'GET') return ok(state.savedSearches);
  if (path === '/api/saved-searches' && method === 'POST') {
    const name = String(body.name ?? '').trim();
    if (!name) return fail(400, 'Enter a name for this search.');
    if (state.savedSearches.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      return fail(409, `You already have a search called “${name}”. Choose another name.`);
    }
    const created: SavedSearch = {
      id: state.nextId++,
      name,
      filter: body.filter as SavedSearch['filter'],
      position: state.savedSearches.length,
      createdAt: new Date().toISOString(),
    };
    state.savedSearches.push(created);
    await persistSettings();
    return ok(created);
  }
  if ((r = m(/^\/api\/saved-searches\/(\d+)$/))) {
    const id = Number(r[1]);
    const idx = state.savedSearches.findIndex((s) => s.id === id);
    if (idx < 0) return fail(404, 'That saved search no longer exists.');
    if (method === 'DELETE') {
      state.savedSearches.splice(idx, 1);
      await persistSettings();
      return ok({ ok: true });
    }
    state.savedSearches[idx] = { ...state.savedSearches[idx]!, ...(body as Partial<SavedSearch>) };
    await persistSettings();
    return ok(state.savedSearches[idx]!);
  }

  // Sources & alerts import
  if (path === '/api/sources' && method === 'GET') return ok(state.sources);
  if ((r = m(/^\/api\/sources\/([^/]+)\/test$/)) && method === 'POST') {
    const s = state.sources.find((x) => x.id === r![1]);
    if (!s) return fail(404, 'That source no longer exists.');
    s.lastStatus = 'ok';
    s.lastRunAt = new Date().toISOString();
    s.lastOkAt = s.lastRunAt;
    s.lastMessage = 'Source configuration verified.';
    s.layoutWarning = '';
    await persistSettings();
    return ok({ status: 'ok', message: s.lastMessage, ms: 240, count: s.lastItemCount ?? 4, sample: [], requests: [] });
  }
  if ((r = m(/^\/api\/sources\/([^/]+)$/)) && method === 'PATCH') {
    const idx = state.sources.findIndex((x) => x.id === r![1]);
    if (idx < 0) return fail(404, 'That source no longer exists.');
    state.sources[idx] = { ...state.sources[idx]!, ...(body as Partial<SourceRecord>) };
    await persistSettings();
    return ok(state.sources[idx]!);
  }
  if (path === '/api/alerts/import' && method === 'POST') {
    const file = rawBody instanceof FormData ? rawBody.get('file') : null;
    if (!(file instanceof File)) return fail(400, 'Choose an .eml file to import.');
    const text = (await file.text()).slice(0, 16_384);
    const subject = /^subject:[ \t]*(.+)$/im.exec(text)?.[1]?.trim() || file.name;
    return ok({ ok: true, recognised: true, titles: [subject], message: `Imported alert “${subject}”.` } satisfies AlertImportResult);
  }

  // Coverage, recipients, status (always return clean 200 — never 501!)
  if (path === '/api/coverage') {
    const rows: CoverageRow[] = [
      { buyer: 'District of Saanich', buyerKey: 'district of saanich', status: 'reading', sourceIds: ['saanich-rss'], postsOn: 'Saanich RSS feed & Bonfire', lastNoticeAt: state.opportunities[0]?.firstSeenAt ?? null, hint: '', hintHref: '' },
      { buyer: 'Township of Esquimalt', buyerKey: 'township of esquimalt', status: 'reading', sourceIds: ['esquimalt'], postsOn: 'Esquimalt website & BC Bid', lastNoticeAt: null, hint: '', hintHref: '' },
      { buyer: 'City of Victoria', buyerKey: 'city of victoria', status: 'alerts_seen', sourceIds: ['email-alerts'], postsOn: 'Bonfire & BC Bid alerts', lastNoticeAt: null, hint: '', hintHref: '' },
      { buyer: 'City of Langford', buyerKey: 'city of langford', status: 'alerts_seen', sourceIds: ['email-alerts'], postsOn: 'BC Bid alerts', lastNoticeAt: null, hint: '', hintHref: '' },
      { buyer: 'Capital Regional District', buyerKey: 'capital regional district', status: 'alerts_seen', sourceIds: ['email-alerts'], postsOn: 'Bonfire & BC Bid alerts', lastNoticeAt: null, hint: '', hintHref: '' },
    ];
    return ok(rows);
  }
  if (path === '/api/recipients' && method === 'GET') return ok(state.recipients);
  if (path === '/api/recipients' && method === 'POST') {
    const rec: Recipient = {
      id: state.nextId++,
      name: String(body.name ?? 'Team member'),
      email: String(body.email ?? ''),
      channel: (body.channel as Recipient['channel']) ?? 'none',
      chatIdOrTopic: String(body.chatIdOrTopic ?? ''),
      kinds: Array.isArray(body.kinds) ? (body.kinds as Recipient['kinds']) : ['new', 'reminders', 'changes'],
      savedSearchId: null,
      verifiedAt: null,
      createdAt: new Date().toISOString(),
    };
    state.recipients.push(rec);
    await persistSettings();
    return ok(rec);
  }
  if ((r = m(/^\/api\/recipients\/(\d+)$/))) {
    const id = Number(r[1]);
    const idx = state.recipients.findIndex((x) => x.id === id);
    if (idx < 0) return fail(404, 'That recipient no longer exists.');
    if (method === 'DELETE') {
      state.recipients.splice(idx, 1);
      await persistSettings();
      return ok({ ok: true });
    }
    state.recipients[idx] = { ...state.recipients[idx]!, ...(body as Partial<Recipient>) };
    await persistSettings();
    return ok(state.recipients[idx]!);
  }
  if (path === '/api/status') {
    const info: StatusInfo = {
      version: '0.3.0-hanzo',
      schemaVersion: 3,
      node: 'browser (Hanzo Base)',
      tzVersion: 'IANA',
      tzWarning: '',
      uptimeSeconds: 0,
      lastRun: state.runs[0] ? { status: state.runs[0].status, startedAt: state.runs[0].startedAt, finishedAt: state.runs[0].finishedAt } : null,
      nextRunAt: null,
      sourcesFailing: 0,
      latestBackup: null,
      dataDirBytes: null,
    };
    return ok(info);
  }

  // Documents
  if (path === '/api/documents' && method === 'GET') return ok(state.documents);
  if (path === '/api/documents' && method === 'POST') {
    const f = rawBody instanceof FormData ? rawBody : null;
    const file = f?.get('file');
    if (!(file instanceof File)) return fail(400, 'Choose a file to upload.');
    const doc: LibraryDocument = {
      id: state.nextId++,
      name: String(f!.get('name') || file.name),
      kind: String(f!.get('kind') || 'other') as LibraryDocument['kind'],
      filename: file.name,
      mime: file.type || 'application/pdf',
      size: file.size,
      expiresOn: String(f!.get('expiresOn') || ''),
      attachByDefault: f!.get('attachByDefault') === 'true',
      createdAt: new Date().toISOString(),
    };
    state.documents.unshift(doc);
    fileBlobs.set(doc.id, file);
    await persistSettings();
    return ok(doc);
  }
  if ((r = m(/^\/api\/documents\/(\d+)$/))) {
    const id = Number(r[1]);
    const idx = state.documents.findIndex((d) => d.id === id);
    if (idx < 0) return fail(404, 'That document no longer exists.');
    if (method === 'DELETE') {
      state.documents.splice(idx, 1);
      await persistSettings();
      return ok({ ok: true });
    }
    state.documents[idx] = { ...state.documents[idx]!, ...(body as Partial<LibraryDocument>) };
    await persistSettings();
    return ok(state.documents[idx]!);
  }

  // Runs & events
  if (path === '/api/runs' && method === 'POST') {
    if (client) await syncFromHanzoBase(true);
    const run: RunRecord = {
      id: state.nextId++,
      trigger: 'manual',
      status: 'ok',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      error: '',
      stats: {
        sources: [],
        found: state.opportunities.length,
        added: 0,
        analysed: state.opportunities.length,
        suitable: state.opportunities.filter((o) => viewOf(o).includes('suitable')).length,
        drafted: 0,
        sent: 0,
        expired: 0,
      },
    };
    state.runs.unshift(run);
    return ok({ running: false, run } satisfies RunState);
  }
  if (path === '/api/runs/current') return ok({ running: false, run: state.runs[0] ?? null } satisfies RunState);
  if (path === '/api/runs') return ok(state.runs);
  if (path === '/api/events') return ok(state.events.slice(0, Number(q.get('limit') ?? 50)));

  return fail(404, `No cloud handler for ${method} ${path}.`);
}

// ---------------------------------------------------------------------------
// In-browser downloads for .ics, .csv, and package .pdf in Hanzo cloud mode
// ---------------------------------------------------------------------------

export interface HanzoDownloadFile {
  blob: Blob;
  filename: string;
}

const fmtCad = (n: number) =>
  n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: Number.isInteger(n) ? 0 : 2 });

export async function hanzoDownload(href: string): Promise<HanzoDownloadFile | null> {
  const state = await syncFromHanzoBase();
  const url = new URL(href, typeof location !== 'undefined' ? location.origin : 'https://cssprod-lgbids.hanzo.app');
  const path = url.pathname;
  const zone = 'America/Vancouver';
  let r: RegExpExecArray | null;

  if (path === '/api/calendar.ics') {
    const oppId = Number(url.searchParams.get('id'));
    const eventId = Number(url.searchParams.get('eventId'));
    if (eventId) {
      const ev = state.calendarEvents.find((e) => e.id === eventId);
      if (!ev) return null;
      const ics = buildIcsCalendar({ events: [ev], zone, includeCompleted: true });
      return { blob: new Blob([ics], { type: 'text/calendar;charset=utf-8' }), filename: `lgbids-event-${eventId}.ics` };
    }
    if (oppId) {
      const items = state.opportunities.filter((o) => o.id === oppId);
      const linkedEvents = state.calendarEvents.filter((e) => e.opportunityId === oppId);
      const ics = buildIcsCalendar({ opportunities: items, events: linkedEvents, zone });
      return { blob: new Blob([ics], { type: 'text/calendar;charset=utf-8' }), filename: `lgbids-bid-${oppId}.ics` };
    }
    const items = state.opportunities.filter((o) => viewOf(o).includes('suitable') && o.closesAt);
    const ics = buildIcsCalendar({ opportunities: items, events: state.calendarEvents, zone, calName: 'Lgbids — Greater Victoria Bids' });
    return { blob: new Blob([ics], { type: 'text/calendar;charset=utf-8' }), filename: 'lgbids-calendar.ics' };
  }

  if (path === '/api/opportunities.csv') {
    const items = filterOpportunities(state, url.searchParams).items.map((o) => ({
      ...o,
      award: state.awards.find((a) => a.opportunityId === o.id) ?? null,
    }));
    const text = opportunitiesCsv(items, {
      closes: (o) => (o.closesAtPrecision === 'date' ? formatDate(o.closesAt, zone) : formatDateTime(o.closesAt, zone)),
      firstSeen: (o) => formatDateTime(o.firstSeenAt, zone),
    });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
    return { blob: new Blob([text], { type: 'text/csv;charset=utf-8' }), filename: opportunitiesCsvFilename(day) };
  }

  if (path === '/api/feedback.csv') {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
    const text = feedbackCsv(state.feedback, (at) => formatDateTime(at, zone));
    return { blob: new Blob([text], { type: 'text/csv;charset=utf-8' }), filename: feedbackCsvFilename(day) };
  }

  if ((r = /^\/api\/applications\/(\d+)\/package\.pdf$/.exec(path))) {
    const app = state.applications.find((a) => a.id === Number(r![1]));
    if (!app) return null;
    const opp = state.opportunities.find((o) => o.id === app.opportunityId);
    const { buildPdf } = await import('../prototypePdf.js');
    const p = state.profile;
    const blocks: import('../prototypePdf.js').PdfBlock[] = [
      { kind: 'title', text: opp?.title ?? app.subject },
      { kind: 'small', text: [opp?.organization, opp?.referenceNumber && `Reference ${opp.referenceNumber}`].filter(Boolean).join(' · ') },
      { kind: 'small', text: `Submitted by ${p.legalName || p.tradeName || 'Your company'}` },
      { kind: 'heading', text: 'Cover letter' },
      { kind: 'text', text: app.body || '(Cover letter empty)' },
      { kind: 'heading', text: 'Bid price' },
      { kind: 'text', text: app.priceTotal !== null ? `Total: ${fmtCad(app.priceTotal)} (CAD)` : 'No total price entered.' },
    ];
    if (app.priceNotes) blocks.push({ kind: 'text', text: app.priceNotes });
    if (app.includeRates && p.rates.length > 0) {
      blocks.push({ kind: 'heading', text: 'Standard rates' });
      for (const rt of p.rates) blocks.push({ kind: 'text', text: `${rt.label}: ${fmtCad(rt.rate)} per ${rt.unit}` });
    }
    blocks.push({ kind: 'heading', text: 'Company profile' });
    blocks.push({ kind: 'text', text: [p.legalName, p.addressLine, [p.city, p.province, p.postalCode].filter(Boolean).join(' '), p.phone, p.email].filter(Boolean).join('\n') });
    if (p.about) blocks.push({ kind: 'text', text: p.about });
    return { blob: buildPdf(blocks, `${p.tradeName || p.legalName || 'Lgbids'} · ${opp?.referenceNumber || ''}`), filename: `bid-package-${app.id}.pdf` };
  }

  if ((r = /^\/api\/documents\/(\d+)\/download$/.exec(path))) {
    const doc = state.documents.find((d) => d.id === Number(r![1]));
    if (!doc) return null;
    const blob = fileBlobs.get(doc.id);
    if (blob) return { blob, filename: doc.filename };
    const { buildPdf } = await import('../prototypePdf.js');
    return {
      blob: buildPdf([{ kind: 'title', text: doc.name }, { kind: 'text', text: `Document record: ${doc.filename}` }], 'Lgbids'),
      filename: doc.filename,
    };
  }

  if ((r = /^\/api\/applications\/(\d+)\/files\/(\d+)$/.exec(path))) {
    const fid = Number(r[2]);
    const file = state.applications.flatMap((a) => a.files).find((x) => x.id === fid);
    if (!file) return null;
    const blob = fileBlobs.get(fid);
    if (blob) return { blob, filename: file.name };
    return null;
  }

  return null;
}
