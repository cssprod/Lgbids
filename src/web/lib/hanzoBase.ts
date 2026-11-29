import type { EstimateLine, ScopeItem } from '../../shared/estimate.js';
import type { CalendarEventKind, CalendarEventRecord } from '../../shared/ics.js';
import type { BidScorecard } from '../../shared/scorecard.js';
import {
  profileSchema,
  type AnalysisReason,
  type Application,
  type ApplicationChannel,
  type ApplicationStatus,
  type ChecklistItem,
  type Decision,
  type Opportunity,
  type OpportunityStatus,
  type Profile,
  type Rate,
  type Reference,
  type SubmissionMethod,
} from '../../shared/schemas.js';
import { HANZO_AUTH_CONFIG } from './hanzoAuth.js';

/**
 * Hanzo Base persistence adapter for Lgbids.
 *
 * Connects directly to the 4 provisioned Hanzo Base collections for org `mvee85560`:
 *   1. `lgbids_opportunities`
 *   2. `lgbids_applications`
 *   3. `lgbids_profiles`
 *   4. `lgbids_calendar_events`
 *
 * Routing:
 *   - On `*.hanzo.app` → same-origin `/v1/base/collections/{name}/records`
 *   - On localhost / dev → `https://api.hanzo.ai/v1/base/collections/{name}/records` with `X-Org-Id: mvee85560`
 */

export const HANZO_BASE_COLLECTIONS = {
  opportunities: 'lgbids_opportunities',
  applications: 'lgbids_applications',
  profiles: 'lgbids_profiles',
  calendarEvents: 'lgbids_calendar_events',
} as const;

export type HanzoBaseCollection = (typeof HANZO_BASE_COLLECTIONS)[keyof typeof HANZO_BASE_COLLECTIONS];

// ---------------------------------------------------------------------------
// Exact wire record shapes matching the 4 live Hanzo Base collections
// ---------------------------------------------------------------------------

export interface BaseRecordMeta {
  id: string;
  created?: string;
  updated?: string;
}

export interface BaseOpportunityPayload {
  external_id: string;
  source: string;
  title: string;
  buyer: string;
  municipality: string;
  closing_date: string;
  status: string;
  qualification: string;
  score: number;
  estimated_value: number;
  submission_method: string;
  url: string;
  scope_items: ScopeItem[];
  scorecard: BidScorecard | null;
  reasons: AnalysisReason[];
  raw_json: Record<string, unknown>;
}
export type BaseOpportunityRecord = BaseRecordMeta & Partial<BaseOpportunityPayload>;

export interface BaseApplicationPayload {
  opportunity_id: string;
  title: string;
  stage: string;
  price_total: number | null;
  cover_letter: string;
  checklist: ChecklistItem[];
  estimate_lines: EstimateLine[];
  outcome: string;
  awarded_value: number;
  notes: string;
}
export type BaseApplicationRecord = BaseRecordMeta & Partial<BaseApplicationPayload>;

export interface BaseProfilePayload {
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  city: string;
  liability_limit: number;
  worksafebc: string;
  services: Profile['services'];
  rates: Rate[];
  references: Reference[];
  settings: Record<string, unknown>;
}
export type BaseProfileRecord = BaseRecordMeta & Partial<BaseProfilePayload>;

export interface BaseCalendarEventPayload {
  opportunity_id: string;
  title: string;
  kind: string;
  starts_at: string;
  location: string;
  notes: string;
  completed: boolean;
}
export type BaseCalendarEventRecord = BaseRecordMeta & Partial<BaseCalendarEventPayload>;

// ---------------------------------------------------------------------------
// Endpoint resolution & HTTP client
// ---------------------------------------------------------------------------

export interface BaseEndpointConfig {
  baseUrl: string;
  orgId: string;
  sendOrgHeader: boolean;
}

export function resolveBaseEndpoint(hostname?: string, orgId = HANZO_AUTH_CONFIG.orgId): BaseEndpointConfig {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')).toLowerCase();
  if (host === 'hanzo.app' || host.endsWith('.hanzo.app')) {
    return { baseUrl: '', orgId, sendOrgHeader: false };
  }
  return { baseUrl: 'https://api.hanzo.ai', orgId, sendOrgHeader: true };
}

export class HanzoBaseError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'HanzoBaseError';
    this.status = status;
  }
}

export interface HanzoBaseClientOptions {
  accessToken: string;
  hostname?: string;
  orgId?: string;
  fetchImpl?: typeof fetch;
}

function extractItems<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.records)) return obj.records as T[];
    if (Array.isArray(obj.data)) return obj.data as T[];
  }
  return [];
}

export class HanzoBaseClient {
  readonly endpoint: BaseEndpointConfig;
  private readonly accessToken: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: HanzoBaseClientOptions) {
    this.accessToken = opts.accessToken;
    this.endpoint = resolveBaseEndpoint(opts.hostname, opts.orgId);
    this.fetchFn = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private recordUrl(collection: HanzoBaseCollection, id?: string, query?: Record<string, string>): string {
    const path = id
      ? `/v1/base/collections/${collection}/records/${encodeURIComponent(id)}`
      : `/v1/base/collections/${collection}/records`;
    const qs = query ? new URLSearchParams(query).toString() : '';
    return `${this.endpoint.baseUrl}${path}${qs ? `?${qs}` : ''}`;
  }

  private headers(hasBody: boolean): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.accessToken}`,
    };
    if (this.endpoint.sendOrgHeader && this.endpoint.orgId) {
      h['X-Org-Id'] = this.endpoint.orgId;
    }
    if (hasBody) h['Content-Type'] = 'application/json';
    return h;
  }

  private async request<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await this.fetchFn(url, {
      method,
      headers: this.headers(body !== undefined),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) {
      const msg =
        parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message: unknown }).message === 'string'
          ? (parsed as { message: string }).message
          : parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error: unknown }).error === 'string'
            ? (parsed as { error: string }).error
            : `Hanzo Base request failed (HTTP ${res.status}).`;
      throw new HanzoBaseError(msg, res.status);
    }
    return parsed as T;
  }

  async listRecords<T extends BaseRecordMeta>(collection: HanzoBaseCollection, perPage = 500): Promise<T[]> {
    const raw = await this.request<unknown>('GET', this.recordUrl(collection, undefined, { perPage: String(perPage), page: '1' }));
    return extractItems<T>(raw);
  }

  async createRecord<P, R extends BaseRecordMeta = BaseRecordMeta & P>(collection: HanzoBaseCollection, payload: P): Promise<R> {
    return this.request<R>('POST', this.recordUrl(collection), payload);
  }

  async updateRecord<P, R extends BaseRecordMeta = BaseRecordMeta & P>(collection: HanzoBaseCollection, id: string, payload: Partial<P>): Promise<R> {
    return this.request<R>('PATCH', this.recordUrl(collection, id), payload);
  }

  async deleteRecord(collection: HanzoBaseCollection, id: string): Promise<void> {
    await this.request<unknown>('DELETE', this.recordUrl(collection, id));
  }
}

// ---------------------------------------------------------------------------
// Lossless mappers between Lgbids domain types and Hanzo Base records
// ---------------------------------------------------------------------------

export function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as T;
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export interface StoredAppExtra {
  localId?: number;
  channel?: ApplicationChannel;
  toEmail?: string;
  ccEmail?: string;
  subject?: string;
  priceNotes?: string;
  includeRates?: boolean;
  documentIds?: number[];
  editedByUser?: boolean;
  submittedAt?: string | null;
  submittedVia?: string;
  submissionRef?: string;
  error?: string;
  /** Explicit flag so an unset numeric column (0) in Base never auto-fills priceTotal. */
  priceEntered?: boolean;
}

/** Map a Lgbids Opportunity to a `lgbids_opportunities` Hanzo Base payload. */
export function opportunityToBase(opp: Opportunity): BaseOpportunityPayload {
  const municipality = opp.analysis?.areaMatch || opp.location.split(',')[0]?.trim() || '';
  return {
    external_id: opp.externalId || `opp-${opp.id}`,
    source: opp.sourceId || 'manual',
    title: opp.title,
    buyer: opp.organization,
    municipality,
    closing_date: opp.closesAt ?? '',
    status: opp.status,
    qualification: opp.decision ?? 'review',
    score: opp.suitabilityScore ?? 0,
    estimated_value: opp.estimatedValue ?? 0,
    submission_method: opp.submissionMethod,
    url: opp.url,
    scope_items: opp.scopeItems ?? [],
    scorecard: opp.scorecard ?? null,
    reasons: opp.analysis?.reasons ?? [],
    raw_json: {
      localId: opp.id,
      sourceName: opp.sourceName,
      referenceNumber: opp.referenceNumber,
      noticeType: opp.noticeType,
      description: opp.description,
      publishedAt: opp.publishedAt,
      closesAtPrecision: opp.closesAtPrecision,
      closesAtRaw: opp.closesAtRaw,
      location: opp.location,
      categories: opp.categories,
      contactName: opp.contactName,
      contactEmail: opp.contactEmail,
      contactPhone: opp.contactPhone,
      documents: opp.documents,
      submissionEmail: opp.submissionEmail,
      submissionUrl: opp.submissionUrl,
      userDecision: opp.userDecision,
      analysis: opp.analysis,
      firstSeenAt: opp.firstSeenAt,
      lastSeenAt: opp.lastSeenAt,
      alertsMuted: opp.alertsMuted,
      unseenChanges: opp.unseenChanges,
      lastChangedAt: opp.lastChangedAt,
      estimatedValueSet: opp.estimatedValue !== null && opp.estimatedValue !== undefined,
    },
  };
}

/** Map a `lgbids_opportunities` Hanzo Base record back into a Lgbids Opportunity. */
export function baseToOpportunity(rec: BaseOpportunityRecord, fallbackLocalId: number): Opportunity {
  const raw = parseJsonField<Record<string, unknown>>(rec.raw_json, {});
  const scopeItems = parseJsonField<ScopeItem[]>(rec.scope_items, []);
  const scorecard = parseJsonField<BidScorecard | null>(rec.scorecard, null);
  const reasons = parseJsonField<AnalysisReason[]>(rec.reasons, []);
  const savedAnalysis = (raw.analysis as Opportunity['analysis']) ?? null;
  const areaMatch = rec.municipality || savedAnalysis?.areaMatch || '';
  const estimatedValueSet = Boolean(raw.estimatedValueSet) || (typeof rec.estimated_value === 'number' && rec.estimated_value > 0);
  const estimatedValue = estimatedValueSet && typeof rec.estimated_value === 'number' ? rec.estimated_value : null;

  const status = (['open', 'closed', 'cancelled', 'awarded'].includes(String(rec.status)) ? rec.status : 'open') as OpportunityStatus;
  const decision = (['suitable', 'review', 'unsuitable'].includes(String(rec.qualification)) ? rec.qualification : 'review') as Decision;
  const submissionMethod = (
    ['email', 'bonfire', 'bcbid', 'bidsandtenders', 'portal', 'hardcopy', 'unknown'].includes(String(rec.submission_method))
      ? rec.submission_method
      : 'unknown'
  ) as SubmissionMethod;

  const localId = typeof raw.localId === 'number' && raw.localId > 0 ? raw.localId : fallbackLocalId;
  const created = rec.created || new Date().toISOString();

  return {
    id: localId,
    sourceId: rec.source || 'hanzo-base',
    sourceName: typeof raw.sourceName === 'string' && raw.sourceName ? raw.sourceName : rec.source || 'Hanzo Base',
    externalId: rec.external_id || rec.id,
    title: rec.title || 'Untitled bid',
    organization: rec.buyer || '',
    referenceNumber: typeof raw.referenceNumber === 'string' ? raw.referenceNumber : '',
    noticeType: (typeof raw.noticeType === 'string' ? raw.noticeType : 'RFQ') as Opportunity['noticeType'],
    description: typeof raw.description === 'string' ? raw.description : '',
    url: rec.url || '',
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : created,
    closesAt: rec.closing_date ? rec.closing_date : null,
    closesAtPrecision: (raw.closesAtPrecision === 'date' ? 'date' : rec.closing_date ? 'datetime' : null),
    closesAtRaw: typeof raw.closesAtRaw === 'string' ? raw.closesAtRaw : '',
    location: typeof raw.location === 'string' && raw.location ? raw.location : areaMatch ? `${areaMatch}, BC` : '',
    categories: Array.isArray(raw.categories) ? (raw.categories as string[]) : [],
    contactName: typeof raw.contactName === 'string' ? raw.contactName : '',
    contactEmail: typeof raw.contactEmail === 'string' ? raw.contactEmail : '',
    contactPhone: typeof raw.contactPhone === 'string' ? raw.contactPhone : '',
    documents: Array.isArray(raw.documents) ? (raw.documents as Opportunity['documents']) : [],
    submissionMethod,
    submissionEmail: typeof raw.submissionEmail === 'string' ? raw.submissionEmail : '',
    submissionUrl: typeof raw.submissionUrl === 'string' ? raw.submissionUrl : '',
    status,
    suitabilityScore: typeof rec.score === 'number' ? rec.score : 0,
    decision,
    userDecision: raw.userDecision === 'pursue' || raw.userDecision === 'dismissed' ? raw.userDecision : null,
    analysis: savedAnalysis
      ? { ...savedAnalysis, reasons: reasons.length > 0 ? reasons : savedAnalysis.reasons }
      : {
          relevance: typeof rec.score === 'number' ? rec.score : 70,
          matchedTerms: [],
          services: ['grounds'],
          area: areaMatch ? 'yes' : 'unknown',
          areaMatch,
          reasons,
          requirements: [],
          pricing: 'lump_sum',
          alsoListed: [],
        },
    duplicateOf: null,
    firstSeenAt: typeof raw.firstSeenAt === 'string' ? raw.firstSeenAt : created,
    lastSeenAt: typeof raw.lastSeenAt === 'string' ? raw.lastSeenAt : rec.updated || created,
    application: null,
    alertsMuted: Boolean(raw.alertsMuted),
    unseenChanges: typeof raw.unseenChanges === 'number' ? raw.unseenChanges : 0,
    lastChangedAt: typeof raw.lastChangedAt === 'string' ? raw.lastChangedAt : null,
    estimatedValue,
    scopeItems,
    scorecard,
  };
}

/**
 * Map a Lgbids Application to a `lgbids_applications` Hanzo Base payload.
 * Guardrail: `price_total` stays `null` when the user has not explicitly set a bid price.
 */
export function applicationToBase(
  app: Application,
  oppBaseId: string,
  oppTitle: string,
  awardedValue?: number | null,
): { payload: BaseApplicationPayload; extra: StoredAppExtra } {
  const outcome = app.status === 'won' ? 'won' : app.status === 'lost' ? 'lost' : '';
  const payload: BaseApplicationPayload = {
    opportunity_id: oppBaseId,
    title: oppTitle || app.subject || `Application ${app.id}`,
    stage: app.status,
    price_total: app.priceTotal,
    cover_letter: app.body,
    checklist: app.checklist,
    estimate_lines: app.estimateLines ?? [],
    outcome,
    awarded_value: typeof awardedValue === 'number' && Number.isFinite(awardedValue) ? awardedValue : app.status === 'won' ? (app.priceTotal ?? 0) : 0,
    notes: app.notes,
  };
  const extra: StoredAppExtra = {
    localId: app.id,
    channel: app.channel,
    toEmail: app.toEmail,
    ccEmail: app.ccEmail,
    subject: app.subject,
    priceNotes: app.priceNotes,
    includeRates: app.includeRates,
    documentIds: app.documentIds,
    editedByUser: app.editedByUser,
    submittedAt: app.submittedAt,
    submittedVia: app.submittedVia,
    submissionRef: app.submissionRef,
    error: app.error,
    priceEntered: app.priceTotal !== null,
  };
  return { payload, extra };
}

/**
 * Map a `lgbids_applications` Hanzo Base record back into a Lgbids Application.
 * Guardrail: never auto-fills `priceTotal` from `estimate_lines` or an unset 0 column.
 */
export function baseToApplication(
  rec: BaseApplicationRecord,
  fallbackLocalId: number,
  localOppId: number,
  extra?: StoredAppExtra,
  linkedOpp?: Opportunity,
): Application {
  const validStages: ApplicationStatus[] = ['needs_input', 'ready', 'sending', 'submitted', 'failed', 'expired', 'withdrawn', 'won', 'lost'];
  const stage = validStages.includes(rec.stage as ApplicationStatus) ? (rec.stage as ApplicationStatus) : 'needs_input';
  const checklist = parseJsonField<ChecklistItem[]>(rec.checklist, []);
  const estimateLines = parseJsonField<EstimateLine[]>(rec.estimate_lines, []);
  const rawPrice = rec.price_total;
  const priceTotal =
    rawPrice === null || rawPrice === undefined
      ? null
      : typeof rawPrice === 'number' && Number.isFinite(rawPrice) && (rawPrice > 0 || extra?.priceEntered === true)
        ? rawPrice
        : null;

  const defaultChannel: ApplicationChannel =
    linkedOpp?.submissionMethod === 'email' ? 'email' : linkedOpp?.submissionMethod === 'hardcopy' ? 'manual' : 'portal';

  return {
    id: extra?.localId ?? fallbackLocalId,
    opportunityId: localOppId,
    status: stage,
    channel: extra?.channel ?? defaultChannel,
    toEmail: extra?.toEmail ?? linkedOpp?.submissionEmail ?? '',
    ccEmail: extra?.ccEmail ?? '',
    subject: extra?.subject ?? (rec.title ? `Submission – ${rec.title}` : `Submission`),
    body: rec.cover_letter ?? '',
    priceTotal,
    priceNotes: extra?.priceNotes ?? '',
    includeRates: extra?.includeRates ?? false,
    checklist,
    documentIds: extra?.documentIds ?? [],
    files: [],
    missing: [],
    autoGenerated: false,
    editedByUser: extra?.editedByUser ?? false,
    submittedAt: extra?.submittedAt ?? null,
    submittedVia: extra?.submittedVia ?? '',
    submissionRef: extra?.submissionRef ?? '',
    error: extra?.error ?? '',
    notes: rec.notes ?? '',
    remindedAt: null,
    createdAt: rec.created || new Date().toISOString(),
    updatedAt: rec.updated || new Date().toISOString(),
    estimateLines,
  };
}

/** Map a Lgbids Profile + workspace settings to `lgbids_profiles`. */
export function profileToBase(profile: Profile, settings: Record<string, unknown>): BaseProfilePayload {
  const {
    legalName,
    contactName,
    email,
    phone,
    city,
    insuranceLiability,
    worksafeNumber,
    services,
    rates,
    references,
    ...profileExtra
  } = profile;
  return {
    company_name: legalName || profile.tradeName || 'Greater Victoria Landscaping Co.',
    contact_name: contactName,
    email,
    phone,
    city,
    liability_limit: insuranceLiability ?? 0,
    worksafebc: worksafeNumber,
    services,
    rates,
    references,
    settings: {
      ...settings,
      profileExtra,
    },
  };
}

/** Map a `lgbids_profiles` record back into Lgbids Profile + settings envelope. */
export function baseToProfile(rec: BaseProfileRecord): { profile: Profile; settings: Record<string, unknown> } {
  const settings = parseJsonField<Record<string, unknown>>(rec.settings, {});
  const profileExtra =
    settings.profileExtra && typeof settings.profileExtra === 'object' ? (settings.profileExtra as Record<string, unknown>) : {};
  const services = parseJsonField<Partial<Profile['services']>>(rec.services, {});
  const rates = parseJsonField<Rate[]>(rec.rates, []);
  const references = parseJsonField<Reference[]>(rec.references, []);
  const profile = profileSchema.parse({
    ...profileExtra,
    legalName: rec.company_name ?? '',
    contactName: rec.contact_name ?? '',
    email: rec.email ?? '',
    phone: rec.phone ?? '',
    city: rec.city ?? '',
    insuranceLiability: typeof rec.liability_limit === 'number' && rec.liability_limit > 0 ? rec.liability_limit : null,
    worksafeNumber: rec.worksafebc ?? '',
    services,
    rates,
    references,
  });
  return { profile, settings };
}

/** Map a Lgbids CalendarEventRecord to `lgbids_calendar_events`. */
export function calendarEventToBase(evt: CalendarEventRecord, oppBaseId: string): BaseCalendarEventPayload {
  return {
    opportunity_id: oppBaseId,
    title: evt.title,
    kind: evt.kind,
    starts_at: evt.startsAt,
    location: evt.location,
    notes: evt.notes,
    completed: evt.completed,
  };
}

/** Map a `lgbids_calendar_events` record back into a CalendarEventRecord. */
export function baseToCalendarEvent(
  rec: BaseCalendarEventRecord,
  fallbackLocalId: number,
  localOppId: number | null,
  opportunityTitle?: string,
): CalendarEventRecord {
  const validKinds: CalendarEventKind[] = ['closing', 'site_meeting', 'questions_deadline', 'follow_up', 'other'];
  const kind = validKinds.includes(rec.kind as CalendarEventKind) ? (rec.kind as CalendarEventKind) : 'other';
  return {
    id: fallbackLocalId,
    baseId: rec.id,
    opportunityId: localOppId,
    ...(opportunityTitle ? { opportunityTitle } : {}),
    title: rec.title || 'Untitled event',
    kind,
    startsAt: rec.starts_at || rec.created || new Date().toISOString(),
    location: rec.location || '',
    notes: rec.notes || '',
    completed: Boolean(rec.completed),
  };
}
