import {
  sourceConfigSchema,
  type Analysis,
  type Application,
  type ApplicationChannel,
  type ApplicationFile,
  type ApplicationStatus,
  type ChecklistItem,
  type DatePrecision,
  type Decision,
  type DocumentKind,
  type DocumentLink,
  type EventRecord,
  type LibraryDocument,
  type NoticeType,
  type Opportunity,
  type OpportunityStatus,
  type RunRecord,
  type RunStats,
  type SourceKind,
  type SourceRecord,
  type SourceStatus,
  type SubmissionMethod,
  type UserDecision,
} from '../../shared/schemas.js';
import type {
  ApplicationCreate,
  ApplicationPatch,
  OpportunityFilter,
  OpportunityRecord,
  OpportunityView,
  Store,
  StoredFile,
  UpsertResult,
  UserRecord,
} from '../contracts.js';
import { organizationKey } from '../matching/geo.js';
import { extractReference, referenceKey, titleKey } from '../matching/notice.js';
import type { RawOpportunity } from '../sources/types.js';
import { nowIso } from '../util/dates.js';
import { sha1 } from '../util/text.js';
import type { Database } from './database.js';

/**
 * Repositories over the SQLite schema. Columns are snake_case and JSON lists
 * are stored as text; everything leaving this module is a camelCase DTO.
 */

const HOUR = 3_600_000;
/** Two listings of the same notice on different sites close within this window. */
const DUPLICATE_WINDOW_MS = 36 * HOUR;
/** A notice with no closing date that no source has listed for this long is treated as gone. */
const UNDATED_STALE_MS = 21 * 24 * HOUR;

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

interface SourceRow {
  id: string;
  name: string;
  kind: string;
  enabled: number;
  builtin: number;
  notes: string;
  config: string;
  state: string;
  last_run_at: string | null;
  last_ok_at: string | null;
  last_status: string;
  last_message: string;
  last_item_count: number | null;
  consecutive_failures: number;
}

/** The columns a listing or a notice page can change. */
interface OppContent {
  title: string;
  organization: string;
  reference_number: string;
  notice_type_hint: string;
  description: string;
  url: string;
  published_at: string | null;
  closes_at: string | null;
  closes_at_precision: string | null;
  closes_at_raw: string;
  location: string;
  categories: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  documents: string;
  status: string;
}

interface OppRow extends OppContent {
  id: number;
  source_id: string;
  external_id: string;
  ref_key: string;
  title_key: string;
  duplicate_of: number | null;
  notice_type: string;
  document_text: string;
  submission_method: string;
  submission_email: string;
  submission_url: string;
  bc_source: number;
  suitability_score: number | null;
  decision: string | null;
  user_decision: string | null;
  analysis: string | null;
  content_hash: string;
  detail_fetched_at: string | null;
  documents_read_at: string | null;
  analysed_at: string | null;
  notified_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  // joined
  source_name: string | null;
  app_id: number | null;
  app_status: string | null;
}

interface AppRow {
  id: number;
  opportunity_id: number;
  status: string;
  channel: string;
  to_email: string;
  cc_email: string;
  subject: string;
  body: string;
  price_total: number | null;
  price_notes: string;
  include_rates: number;
  checklist: string;
  document_ids: string;
  missing: string;
  auto_generated: number;
  edited_by_user: number;
  submitted_at: string | null;
  submitted_via: string;
  submission_ref: string;
  error: string;
  notes: string;
  reminded_at: string | null;
  created_at: string;
  updated_at: string;
}

interface FileRow {
  id: number;
  application_id: number;
  name: string;
  stored_name: string;
  mime: string;
  size: number;
  created_at: string;
}

interface DocRow {
  id: number;
  name: string;
  kind: string;
  filename: string;
  stored_name: string;
  mime: string;
  size: number;
  expires_on: string;
  attach_by_default: number;
  created_at: string;
}

interface RunRow {
  id: number;
  trigger_kind: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  stats: string | null;
  error: string;
}

interface EventRow {
  id: number;
  at: string;
  level: string;
  kind: string;
  message: string;
  opportunity_id: number | null;
  application_id: number | null;
  run_id: number | null;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined || text === '') return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function str(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/** Store every instant in one format so that text comparison in SQL orders them correctly. */
function normIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : nowIso(date);
}

function bool(value: number | null | undefined): boolean {
  return value === 1;
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function inList(prefix: string, values: readonly unknown[]): { sql: string; params: Record<string, unknown> } {
  const params: Record<string, unknown> = {};
  const names = values.map((value, i) => {
    params[`${prefix}${i}`] = value;
    return `:${prefix}${i}`;
  });
  return { sql: names.join(', '), params };
}

function cleanDocuments(docs: DocumentLink[] | undefined): DocumentLink[] {
  return (docs ?? []).filter((d) => d && typeof d.url === 'string' && d.url.trim() !== '').map((d) => ({ name: str(d.name), url: d.url.trim() }));
}

function cleanCategories(categories: string[] | undefined): string[] {
  return (categories ?? []).map((c) => str(c)).filter((c) => c !== '');
}

function contentHash(c: OppContent): string {
  return sha1([c.title, c.description, c.closes_at ?? '', c.status, c.organization, c.documents, c.categories].join('|'));
}

function keysFor(c: OppContent): { ref_key: string; title_key: string } {
  const org = organizationKey(c.organization);
  const ref = referenceKey(c.reference_number);
  const title = titleKey(c.title);
  return {
    ref_key: org && ref ? `${org}:${ref}` : '',
    title_key: org && title ? `${org}:${title}` : '',
  };
}

function pickContent(row: OppRow): OppContent {
  return {
    title: row.title,
    organization: row.organization,
    reference_number: row.reference_number,
    notice_type_hint: row.notice_type_hint,
    description: row.description,
    url: row.url,
    published_at: row.published_at,
    closes_at: row.closes_at,
    closes_at_precision: row.closes_at_precision,
    closes_at_raw: row.closes_at_raw,
    location: row.location,
    categories: row.categories,
    contact_name: row.contact_name,
    contact_email: row.contact_email,
    contact_phone: row.contact_phone,
    documents: row.documents,
    status: row.status,
  };
}

/**
 * Fill empty fields from the incoming notice. A field that already holds a
 * value is never replaced by an empty one, and only the description may be
 * replaced, by a longer one: a notice page usually carries the full text
 * where the listing had a summary.
 */
function fillFrom(target: OppContent, incoming: Partial<RawOpportunity>): void {
  const fill = (key: 'organization' | 'location' | 'contact_name' | 'contact_email' | 'contact_phone' | 'reference_number' | 'notice_type_hint', value: string | undefined) => {
    const v = str(value);
    if (v && !target[key]) target[key] = v;
  };
  fill('organization', incoming.organization);
  fill('location', incoming.location);
  fill('contact_name', incoming.contactName);
  fill('contact_email', incoming.contactEmail);
  fill('contact_phone', incoming.contactPhone);
  fill('reference_number', incoming.referenceNumber);
  fill('notice_type_hint', incoming.noticeTypeHint);

  const description = str(incoming.description);
  if (description && description.length > target.description.length) target.description = description;

  const categories = cleanCategories(incoming.categories);
  if (categories.length > 0 && parseJson<string[]>(target.categories, []).length === 0) target.categories = JSON.stringify(categories);

  const documents = cleanDocuments(incoming.documents);
  if (documents.length > 0 && parseJson<DocumentLink[]>(target.documents, []).length === 0) target.documents = JSON.stringify(documents);
}

function toSource(row: SourceRow): SourceRecord {
  const parsed = sourceConfigSchema.safeParse(parseJson<unknown>(row.config, {}));
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SourceKind,
    enabled: bool(row.enabled),
    builtin: bool(row.builtin),
    notes: row.notes,
    config: parsed.success ? parsed.data : sourceConfigSchema.parse({}),
    lastRunAt: row.last_run_at,
    lastOkAt: row.last_ok_at,
    lastStatus: row.last_status as SourceStatus,
    lastMessage: row.last_message,
    lastItemCount: row.last_item_count,
    consecutiveFailures: row.consecutive_failures,
  };
}

function toOpportunity(row: OppRow): Opportunity {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name || row.source_id,
    externalId: row.external_id,
    title: row.title,
    organization: row.organization,
    referenceNumber: row.reference_number,
    noticeType: row.notice_type as NoticeType,
    description: row.description,
    url: row.url,
    publishedAt: row.published_at,
    closesAt: row.closes_at,
    closesAtPrecision: (row.closes_at_precision as DatePrecision | null) ?? null,
    closesAtRaw: row.closes_at_raw,
    location: row.location,
    categories: parseJson<string[]>(row.categories, []),
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    documents: parseJson<DocumentLink[]>(row.documents, []),
    submissionMethod: row.submission_method as SubmissionMethod,
    submissionEmail: row.submission_email,
    submissionUrl: row.submission_url,
    status: row.status as OpportunityStatus,
    suitabilityScore: row.suitability_score,
    decision: (row.decision as Decision | null) ?? null,
    userDecision: (row.user_decision as UserDecision) ?? null,
    analysis: parseJson<Analysis | null>(row.analysis, null),
    duplicateOf: row.duplicate_of,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    application: row.app_id !== null ? { id: row.app_id, status: row.app_status as ApplicationStatus } : null,
  };
}

function toRecord(row: OppRow): OpportunityRecord {
  return {
    ...toOpportunity(row),
    noticeTypeHint: row.notice_type_hint,
    documentText: row.document_text,
    bcSource: bool(row.bc_source),
    detailFetchedAt: row.detail_fetched_at,
    documentsReadAt: row.documents_read_at,
    analysedAt: row.analysed_at,
    notifiedAt: row.notified_at,
  };
}

function toFile(row: FileRow): ApplicationFile & { storedName: string } {
  return { id: row.id, name: row.name, size: row.size, mime: row.mime, storedName: row.stored_name };
}

function toApplication(row: AppRow, files: ApplicationFile[]): Application {
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    status: row.status as ApplicationStatus,
    channel: row.channel as ApplicationChannel,
    toEmail: row.to_email,
    ccEmail: row.cc_email,
    subject: row.subject,
    body: row.body,
    priceTotal: row.price_total,
    priceNotes: row.price_notes,
    includeRates: bool(row.include_rates),
    checklist: parseJson<ChecklistItem[]>(row.checklist, []),
    documentIds: parseJson<number[]>(row.document_ids, []),
    files,
    missing: parseJson<string[]>(row.missing, []),
    autoGenerated: bool(row.auto_generated),
    editedByUser: bool(row.edited_by_user),
    submittedAt: row.submitted_at,
    submittedVia: row.submitted_via,
    submissionRef: row.submission_ref,
    error: row.error,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDocument(row: DocRow): LibraryDocument & { storedName: string } {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as DocumentKind,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    expiresOn: row.expires_on,
    attachByDefault: bool(row.attach_by_default),
    createdAt: row.created_at,
    storedName: row.stored_name,
  };
}

/** The library document without its on-disk name, which the API never shows. */
function publicDocument(doc: LibraryDocument & { storedName: string }): LibraryDocument {
  const { storedName: _stored, ...rest } = doc;
  return rest;
}

function toRun(row: RunRow): RunRecord {
  return {
    id: row.id,
    trigger: row.trigger_kind as RunRecord['trigger'],
    status: row.status as RunRecord['status'],
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    stats: parseJson<RunStats | null>(row.stats, null),
    error: row.error,
  };
}

interface UserRow {
  id: number;
  email: string;
  name: string;
  role: string;
  password_hash: string;
  totp_secret: string;
  totp_enabled: number;
  totp_last_step: number;
  active: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function toUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role === 'owner' || row.role === 'estimator' ? row.role : 'viewer',
    passwordHash: row.password_hash,
    totpSecret: row.totp_secret,
    totpEnabled: row.totp_enabled === 1,
    totpLastStep: row.totp_last_step,
    active: row.active === 1,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEvent(row: EventRow): EventRecord {
  return {
    id: row.id,
    at: row.at,
    level: row.level as EventRecord['level'],
    kind: row.kind,
    message: row.message,
    opportunityId: row.opportunity_id,
    applicationId: row.application_id,
    runId: row.run_id,
  };
}

const OPP_SELECT = `
  SELECT o.*, s.name AS source_name, a.id AS app_id, a.status AS app_status
  FROM opportunities o
  LEFT JOIN sources s ON s.id = o.source_id
  LEFT JOIN applications a ON a.opportunity_id = o.id`;

const NOT_DISMISSED = "COALESCE(o.user_decision, '') != 'dismissed'";
const UNDECIDED = "COALESCE(o.user_decision, '') NOT IN ('dismissed', 'pursue')";

const VIEW_WHERE: Record<OpportunityView, string> = {
  suitable: `o.status = 'open' AND ${NOT_DISMISSED} AND (o.decision = 'suitable' OR o.user_decision = 'pursue')`,
  review: `o.status = 'open' AND ${UNDECIDED} AND o.decision = 'review'`,
  unsuitable: `o.status = 'open' AND ${UNDECIDED} AND (o.decision = 'unsuitable' OR o.decision IS NULL)`,
  closed: `o.status != 'open'`,
  dismissed: `o.user_decision = 'dismissed'`,
  all: '1 = 1',
};

const VIEWS = Object.keys(VIEW_WHERE) as OpportunityView[];

/** Application fields the patch may set, with their column and how to store them. */
const APP_PATCH_COLUMNS: Record<keyof ApplicationPatch, { column: string; json?: boolean }> = {
  status: { column: 'status' },
  channel: { column: 'channel' },
  toEmail: { column: 'to_email' },
  ccEmail: { column: 'cc_email' },
  subject: { column: 'subject' },
  body: { column: 'body' },
  priceTotal: { column: 'price_total' },
  priceNotes: { column: 'price_notes' },
  includeRates: { column: 'include_rates' },
  checklist: { column: 'checklist', json: true },
  documentIds: { column: 'document_ids', json: true },
  missing: { column: 'missing', json: true },
  editedByUser: { column: 'edited_by_user' },
  submittedAt: { column: 'submitted_at' },
  submittedVia: { column: 'submitted_via' },
  submissionRef: { column: 'submission_ref' },
  error: { column: 'error' },
  notes: { column: 'notes' },
  remindedAt: { column: 'reminded_at' },
};

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

export function createStore(db: Database): Store {
  function oppRow(id: number): OppRow | undefined {
    return db.get<OppRow>(`${OPP_SELECT} WHERE o.id = :id`, { id });
  }

  /** Write the content columns back with fresh keys and hash. */
  function writeContent(id: number, c: OppContent, extra: { changed: boolean; closingChanged: boolean; bcSource?: boolean; now?: Date; detail?: boolean }): void {
    const keys = keysFor(c);
    db.run(
      `UPDATE opportunities SET
         title = :title, organization = :organization, reference_number = :reference_number,
         notice_type_hint = :notice_type_hint, description = :description, url = :url,
         published_at = :published_at, closes_at = :closes_at, closes_at_precision = :closes_at_precision,
         closes_at_raw = :closes_at_raw, location = :location, categories = :categories,
         contact_name = :contact_name, contact_email = :contact_email, contact_phone = :contact_phone,
         documents = :documents, status = :status,
         ref_key = :ref_key, title_key = :title_key, content_hash = :content_hash,
         bc_source = CASE WHEN :bc = 1 THEN 1 ELSE bc_source END,
         last_seen_at = COALESCE(:seen, last_seen_at),
         detail_fetched_at = CASE WHEN :detail = 1 THEN :stamp ELSE detail_fetched_at END,
         analysed_at = CASE WHEN :changed = 1 THEN NULL ELSE analysed_at END,
         notified_at = CASE WHEN :closing_changed = 1 THEN NULL ELSE notified_at END
       WHERE id = :id`,
      {
        ...c,
        ...keys,
        content_hash: contentHash(c),
        bc: extra.bcSource ?? false,
        seen: extra.now && !extra.detail ? nowIso(extra.now) : null,
        detail: extra.detail ?? false,
        stamp: extra.now ? nowIso(extra.now) : null,
        changed: extra.changed,
        closing_changed: extra.closingChanged,
        id,
      },
    );
  }

  function applicationFiles(applicationId: number): (ApplicationFile & { storedName: string })[] {
    return db.all<FileRow>('SELECT * FROM application_files WHERE application_id = :id ORDER BY id', { id: applicationId }).map(toFile);
  }

  function publicFiles(applicationId: number): ApplicationFile[] {
    return applicationFiles(applicationId).map(({ storedName: _s, ...file }) => file);
  }

  function loadApplication(row: AppRow, withOpportunity: boolean): Application {
    const app = toApplication(row, publicFiles(row.id));
    if (withOpportunity) {
      const opp = oppRow(row.opportunity_id);
      if (opp) app.opportunity = toOpportunity(opp);
    }
    return app;
  }

  function getDocumentRow(id: number): DocRow | undefined {
    return db.get<DocRow>('SELECT * FROM documents WHERE id = :id', { id });
  }

  const store: Store = {
    // ---- settings --------------------------------------------------------
    getSetting(key) {
      const row = db.get<{ value: string }>('SELECT value FROM settings WHERE key = :key', { key });
      return row ? parseJson<unknown>(row.value, undefined) : undefined;
    },

    // Storing `undefined` removes the key, so a setting can return to its default.
    setSetting(key, value, now) {
      if (value === undefined) {
        db.run('DELETE FROM settings WHERE key = :key', { key });
        return;
      }
      db.run(
        `INSERT INTO settings (key, value, updated_at) VALUES (:key, :value, :now)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        { key, value: JSON.stringify(value), now: nowIso(now) },
      );
    },

    // ---- sources ---------------------------------------------------------
    listSources() {
      return db.all<SourceRow>('SELECT * FROM sources ORDER BY builtin DESC, name COLLATE NOCASE, id').map(toSource);
    },

    getSource(id) {
      const row = db.get<SourceRow>('SELECT * FROM sources WHERE id = :id', { id });
      return row ? toSource(row) : undefined;
    },

    insertSource(input, now) {
      const at = nowIso(now);
      db.run(
        `INSERT INTO sources (id, name, kind, enabled, builtin, notes, config, created_at, updated_at)
         VALUES (:id, :name, :kind, :enabled, :builtin, :notes, :config, :at, :at)`,
        { id: input.id, name: input.name, kind: input.kind, enabled: input.enabled, builtin: input.builtin, notes: input.notes, config: JSON.stringify(input.config), at },
      );
      return store.getSource(input.id)!;
    },

    updateSource(id, patch, now) {
      const existing = store.getSource(id);
      if (!existing) return undefined;
      const next = {
        name: patch.name ?? existing.name,
        enabled: patch.enabled ?? existing.enabled,
        notes: patch.notes ?? existing.notes,
        config: patch.config ?? existing.config,
      };
      // A new address or pattern makes any saved ETag or paging state meaningless.
      const configChanged = patch.config !== undefined && JSON.stringify(patch.config) !== JSON.stringify(existing.config);
      db.run(
        `UPDATE sources SET name = :name, enabled = :enabled, notes = :notes, config = :config,
           state = CASE WHEN :reset = 1 THEN '{}' ELSE state END, updated_at = :at
         WHERE id = :id`,
        { ...next, config: JSON.stringify(next.config), reset: configChanged, at: nowIso(now), id },
      );
      return store.getSource(id);
    },

    // Its opportunities stay: they may carry applications the user already sent.
    deleteSource(id) {
      return db.run('DELETE FROM sources WHERE id = :id', { id }).changes === 1;
    },

    seedSources(defaults, now) {
      db.tx(() => {
        for (const d of defaults) {
          const at = nowIso(now);
          db.run(
            `INSERT INTO sources (id, name, kind, enabled, builtin, notes, config, created_at, updated_at)
             VALUES (:id, :name, :kind, :enabled, 1, :notes, :config, :at, :at)
             ON CONFLICT(id) DO UPDATE SET
               notes = excluded.notes,
               enabled = CASE WHEN excluded.enabled = 0 THEN 0 ELSE sources.enabled END
             WHERE sources.builtin = 1`,
            { id: d.id, name: d.name, kind: d.kind, enabled: d.enabled === false ? 0 : 1, notes: d.notes, config: JSON.stringify(d.config), at },
          );
        }
      });
    },

    // An empty listing is still a successful read, so it does not count as a failure.
    recordSourceRun(id, result, now) {
      const at = nowIso(now);
      const ok = result.status === 'ok' || result.status === 'empty';
      db.run(
        `UPDATE sources SET last_run_at = :at, last_status = :status, last_message = :message,
           last_item_count = :count,
           last_ok_at = CASE WHEN :ok = 1 THEN :at ELSE last_ok_at END,
           consecutive_failures = CASE WHEN :ok = 1 THEN 0 ELSE consecutive_failures + 1 END
         WHERE id = :id`,
        { at, status: result.status, message: result.message, count: result.itemCount, ok, id },
      );
    },

    getSourceState(id) {
      const row = db.get<{ state: string }>('SELECT state FROM sources WHERE id = :id', { id });
      const state = parseJson<unknown>(row?.state, {});
      return state && typeof state === 'object' && !Array.isArray(state) ? (state as Record<string, unknown>) : {};
    },

    setSourceState(id, state) {
      db.run('UPDATE sources SET state = :state WHERE id = :id', { state: JSON.stringify(state ?? {}), id });
    },

    clearSourceStates() {
      db.run("UPDATE sources SET state = '{}'");
    },

    // ---- opportunities ---------------------------------------------------
    upsertOpportunity(sourceId, raw, bcSource, now): UpsertResult {
      return db.tx(() => {
        const existing = db.get<OppRow>('SELECT * FROM opportunities WHERE source_id = :sourceId AND external_id = :externalId', {
          sourceId,
          externalId: raw.externalId,
        });
        const closing = raw.closing ? { iso: normIso(raw.closing.iso), precision: raw.closing.precision } : null;
        const at = nowIso(now);

        if (!existing) {
          const title = str(raw.title);
          const c: OppContent = {
            title,
            organization: '',
            reference_number: str(raw.referenceNumber) || extractReference(title),
            notice_type_hint: '',
            description: '',
            url: str(raw.url),
            published_at: normIso(raw.publishedAt),
            closes_at: closing?.iso ?? null,
            closes_at_precision: closing?.iso ? closing.precision : null,
            closes_at_raw: str(raw.closingRaw),
            location: '',
            categories: '[]',
            contact_name: '',
            contact_email: '',
            contact_phone: '',
            documents: '[]',
            status: raw.status ?? 'open',
          };
          fillFrom(c, raw);
          const result = db.run(
            `INSERT INTO opportunities (
               source_id, external_id, ref_key, title_key, title, organization, reference_number, notice_type_hint,
               description, url, published_at, closes_at, closes_at_precision, closes_at_raw, location, categories,
               contact_name, contact_email, contact_phone, documents, status, bc_source, content_hash,
               first_seen_at, last_seen_at)
             VALUES (
               :source_id, :external_id, :ref_key, :title_key, :title, :organization, :reference_number, :notice_type_hint,
               :description, :url, :published_at, :closes_at, :closes_at_precision, :closes_at_raw, :location, :categories,
               :contact_name, :contact_email, :contact_phone, :documents, :status, :bc_source, :content_hash,
               :at, :at)`,
            { ...c, ...keysFor(c), source_id: sourceId, external_id: raw.externalId, bc_source: bcSource, content_hash: contentHash(c), at },
          );
          return { id: result.lastInsertRowid, isNew: true, changed: true, closingChanged: false };
        }

        const c = pickContent(existing);
        // What the listing currently says wins for these fields, as long as it says something.
        const title = str(raw.title);
        if (title) c.title = title;
        const url = str(raw.url);
        if (url) c.url = url;
        if (raw.status) c.status = raw.status;
        const published = normIso(raw.publishedAt);
        if (published) c.published_at = published;
        if (closing?.iso) {
          // A listing that shows only the date must not undo the exact time read
          // from the notice page for that same day; that would look like a change every run.
          const sameDayCoarser =
            closing.precision === 'date' &&
            c.closes_at_precision === 'datetime' &&
            c.closes_at !== null &&
            Math.abs(Date.parse(closing.iso) - Date.parse(c.closes_at)) < 24 * HOUR;
          if (!sameDayCoarser) {
            c.closes_at = closing.iso;
            c.closes_at_precision = closing.precision;
            const rawText = str(raw.closingRaw);
            if (rawText) c.closes_at_raw = rawText;
          }
        } else if (!c.closes_at_raw && str(raw.closingRaw)) {
          c.closes_at_raw = str(raw.closingRaw);
        }
        fillFrom(c, raw);
        if (!c.reference_number) c.reference_number = extractReference(c.title);

        const closingChanged = existing.closes_at !== null && c.closes_at !== null && existing.closes_at !== c.closes_at;
        const changed = contentHash(c) !== existing.content_hash;
        writeContent(existing.id, c, { changed, closingChanged, bcSource, now });
        return { id: existing.id, isNew: false, changed, closingChanged };
      });
    },

    applyDetail(id, detail, now) {
      return db.tx(() => {
        const existing = oppRow(id);
        if (!existing) return { closingChanged: false };
        const at = nowIso(now);
        if (!detail) {
          db.run('UPDATE opportunities SET detail_fetched_at = :at WHERE id = :id', { at, id });
          return { closingChanged: false };
        }
        const c = pickContent(existing);
        if (!c.title && str(detail.title)) c.title = str(detail.title);
        if (!c.url && str(detail.url)) c.url = str(detail.url);
        if (!c.published_at) c.published_at = normIso(detail.publishedAt);
        // A notice page may report that the notice was cancelled or awarded.
        if (detail.status) c.status = detail.status;

        const closingIso = detail.closing ? normIso(detail.closing.iso) : null;
        if (detail.closing && closingIso) {
          const upgrade = detail.closing.precision === 'datetime' && c.closes_at_precision === 'date';
          if (!c.closes_at || upgrade) {
            c.closes_at = closingIso;
            c.closes_at_precision = detail.closing.precision;
            if (str(detail.closingRaw)) c.closes_at_raw = str(detail.closingRaw);
          }
        }
        if (!c.closes_at_raw && str(detail.closingRaw)) c.closes_at_raw = str(detail.closingRaw);
        fillFrom(c, detail);
        if (!c.reference_number) c.reference_number = extractReference(c.title);

        const before = pickContent(existing);
        const contentChanged = JSON.stringify(before) !== JSON.stringify(c);
        const closingChanged = existing.closes_at !== null && c.closes_at !== null && existing.closes_at !== c.closes_at;
        writeContent(id, c, { changed: contentChanged, closingChanged, now, detail: true });
        return { closingChanged };
      });
    },

    setDocumentText(id, text, now) {
      db.run('UPDATE opportunities SET document_text = :text, documents_read_at = :at, analysed_at = NULL WHERE id = :id', {
        text,
        at: nowIso(now),
        id,
      });
    },

    saveAnalysis(id, result, now) {
      db.run(
        `UPDATE opportunities SET notice_type = :notice_type, suitability_score = :score, decision = :decision,
           analysis = :analysis, submission_method = :method, submission_email = :email, submission_url = :url,
           contact_email = CASE WHEN contact_email = '' AND :contact != '' THEN :contact ELSE contact_email END,
           analysed_at = :at
         WHERE id = :id`,
        {
          notice_type: result.noticeType,
          score: Math.round(result.score),
          decision: result.decision,
          analysis: JSON.stringify(result.analysis),
          method: result.submissionMethod,
          email: result.submissionEmail,
          url: result.submissionUrl,
          contact: str(result.contactEmail),
          at: nowIso(now),
          id,
        },
      );
    },

    linkDuplicate(id) {
      return db.tx(() => {
        const row = db.get<OppRow>('SELECT * FROM opportunities WHERE id = :id', { id });
        if (!row) return null;
        if (row.duplicate_of !== null) return row.duplicate_of;
        if (!row.ref_key && !row.title_key) return null;

        const candidates = db.all<OppRow>(
          `SELECT * FROM opportunities
           WHERE id != :id AND source_id != :source AND duplicate_of IS NULL
             AND ((ref_key != '' AND ref_key = :ref) OR (title_key != '' AND title_key = :title))
           ORDER BY id`,
          { id, source: row.source_id, ref: row.ref_key, title: row.title_key },
        );
        const closeTogether = (a: string | null, b: string | null) => !a || !b || Math.abs(Date.parse(a) - Date.parse(b)) <= DUPLICATE_WINDOW_MS;
        // A matching reference number is decisive; a matching title also needs the closings to agree.
        const match =
          candidates.find((c) => row.ref_key !== '' && c.ref_key === row.ref_key) ??
          candidates.find((c) => row.title_key !== '' && c.title_key === row.title_key && closeTogether(c.closes_at, row.closes_at));
        if (!match) return null;

        const [canonical, duplicate] = match.id < row.id ? [match, row] : [row, match];
        db.run('UPDATE opportunities SET duplicate_of = :canon WHERE id = :dup', { canon: canonical.id, dup: duplicate.id });
        // Rows that pointed at the one that is no longer canonical follow it.
        db.run('UPDATE opportunities SET duplicate_of = :canon WHERE duplicate_of = :dup', { canon: canonical.id, dup: duplicate.id });

        const c = pickContent(canonical);
        if (duplicate.description.length > c.description.length) c.description = duplicate.description;
        if (!c.closes_at && duplicate.closes_at) {
          c.closes_at = duplicate.closes_at;
          c.closes_at_precision = duplicate.closes_at_precision;
          c.closes_at_raw = duplicate.closes_at_raw;
        }
        for (const key of ['contact_name', 'contact_email', 'contact_phone', 'location', 'reference_number', 'organization', 'notice_type_hint'] as const) {
          if (!c[key] && duplicate[key]) c[key] = duplicate[key];
        }
        const docs = parseJson<DocumentLink[]>(c.documents, []);
        const seen = new Set(docs.map((d) => d.url));
        for (const doc of parseJson<DocumentLink[]>(duplicate.documents, [])) {
          if (!seen.has(doc.url)) {
            docs.push(doc);
            seen.add(doc.url);
          }
        }
        c.documents = JSON.stringify(docs);
        if (parseJson<string[]>(c.categories, []).length === 0) c.categories = duplicate.categories;

        let submission = { method: canonical.submission_method, email: canonical.submission_email, url: canonical.submission_url };
        if (submission.method === 'unknown' && duplicate.submission_method !== 'unknown') submission.method = duplicate.submission_method;
        if (!submission.email && duplicate.submission_email) submission = { ...submission, email: duplicate.submission_email };
        if (!submission.url && duplicate.submission_url) submission = { ...submission, url: duplicate.submission_url };
        const submissionChanged =
          submission.method !== canonical.submission_method || submission.email !== canonical.submission_email || submission.url !== canonical.submission_url;

        const contentChanged = JSON.stringify(c) !== JSON.stringify(pickContent(canonical));
        if (contentChanged) writeContent(canonical.id, c, { changed: true, closingChanged: false, bcSource: bool(duplicate.bc_source) });
        if (submissionChanged || contentChanged) {
          db.run(
            `UPDATE opportunities SET submission_method = :method, submission_email = :email, submission_url = :url,
               bc_source = CASE WHEN :bc = 1 THEN 1 ELSE bc_source END, analysed_at = NULL
             WHERE id = :id`,
            { ...submission, bc: bool(duplicate.bc_source), id: canonical.id },
          );
        }
        return canonical.id;
      });
    },

    getOpportunity(id) {
      const row = oppRow(id);
      return row ? toRecord(row) : undefined;
    },

    listOpportunities(filter: OpportunityFilter, now) {
      const view = filter.view ?? 'all';
      const where = ['o.duplicate_of IS NULL', VIEW_WHERE[view] ?? VIEW_WHERE.all];
      const params: Record<string, unknown> = {};
      const q = str(filter.q);
      if (q) {
        where.push(
          "(o.title LIKE :q ESCAPE '\\' OR o.organization LIKE :q ESCAPE '\\' OR o.reference_number LIKE :q ESCAPE '\\' OR o.description LIKE :q ESCAPE '\\')",
        );
        params.q = `%${escapeLike(q)}%`;
      }
      if (filter.sourceId) {
        where.push('o.source_id = :sourceId');
        params.sourceId = filter.sourceId;
      }
      if (filter.recurring) where.push("json_extract(o.analysis, '$.contract.recurring') = 1");
      if (filter.closingWithinDays !== undefined) {
        // Closing times are stored as UTC ISO strings, so text order is time order.
        where.push('o.closes_at IS NOT NULL AND o.closes_at >= :closeFrom AND o.closes_at <= :closeUntil');
        params.closeFrom = nowIso(now);
        params.closeUntil = nowIso(new Date(now.getTime() + filter.closingWithinDays * 86_400_000));
      }
      const order =
        view === 'suitable' || view === 'review'
          ? 'o.closes_at IS NULL, o.closes_at ASC, o.id ASC'
          : 'o.first_seen_at DESC, o.id DESC';
      const limit = Math.min(500, Math.max(1, Math.floor(filter.limit ?? 100)));
      const offset = Math.max(0, Math.floor(filter.offset ?? 0));
      const whereSql = where.join(' AND ');
      const total = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM opportunities o WHERE ${whereSql}`, params)?.n ?? 0;
      const items = db
        .all<OppRow>(`${OPP_SELECT} WHERE ${whereSql} ORDER BY ${order} LIMIT :limit OFFSET :offset`, { ...params, limit, offset })
        .map(toRecord);
      return { items, total };
    },

    countOpportunities(_now) {
      const sums = VIEWS.map((v) => `COALESCE(SUM(CASE WHEN ${VIEW_WHERE[v]} THEN 1 ELSE 0 END), 0) AS "${v}"`).join(', ');
      const row = db.get<Record<OpportunityView, number>>(`SELECT ${sums} FROM opportunities o WHERE o.duplicate_of IS NULL`);
      const counts = {} as Record<OpportunityView, number>;
      for (const v of VIEWS) counts[v] = Number(row?.[v] ?? 0);
      return counts;
    },

    duplicatesOf(id) {
      return db
        .all<{ source_name: string | null; source_id: string; url: string }>(
          `SELECT s.name AS source_name, o.source_id, o.url FROM opportunities o
           LEFT JOIN sources s ON s.id = o.source_id
           WHERE o.duplicate_of = :id ORDER BY o.id`,
          { id },
        )
        .map((r) => ({ sourceName: r.source_name || r.source_id, url: r.url }));
    },

    setUserDecision(id, decision) {
      db.run('UPDATE opportunities SET user_decision = :decision WHERE id = :id', { decision, id });
    },

    opportunitiesToAnalyse() {
      return db
        .all<OppRow>(`${OPP_SELECT} WHERE o.status = 'open' AND o.duplicate_of IS NULL AND o.analysed_at IS NULL ORDER BY o.id`)
        .map(toRecord);
    },

    markAllForAnalysis() {
      db.run("UPDATE opportunities SET analysed_at = NULL WHERE status = 'open' AND duplicate_of IS NULL");
    },

    closeExpired(now) {
      return db.tx(() => {
        const at = nowIso(now);
        const stale = nowIso(new Date(now.getTime() - UNDATED_STALE_MS));
        const ids = db
          .all<{ id: number }>(
            `SELECT id FROM opportunities
             WHERE status = 'open' AND ((closes_at IS NOT NULL AND closes_at <= :at) OR (closes_at IS NULL AND last_seen_at < :stale))
             ORDER BY id`,
            { at, stale },
          )
          .map((r) => r.id);
        for (const id of ids) db.run("UPDATE opportunities SET status = 'closed' WHERE id = :id", { id });
        return ids;
      });
    },

    markNotified(ids, now) {
      if (ids.length === 0) return;
      const at = nowIso(now);
      db.tx(() => {
        for (const id of ids) db.run('UPDATE opportunities SET notified_at = :at WHERE id = :id', { at, id });
      });
    },

    // ---- applications ----------------------------------------------------
    createApplication(data: ApplicationCreate, now) {
      const at = nowIso(now);
      const result = db.run(
        `INSERT INTO applications (opportunity_id, status, channel, to_email, cc_email, subject, body, include_rates,
           checklist, document_ids, missing, auto_generated, created_at, updated_at)
         VALUES (:opportunity_id, :status, :channel, :to_email, :cc_email, :subject, :body, :include_rates,
           :checklist, :document_ids, :missing, :auto_generated, :at, :at)`,
        {
          opportunity_id: data.opportunityId,
          status: data.status,
          channel: data.channel,
          to_email: data.toEmail,
          cc_email: data.ccEmail,
          subject: data.subject,
          body: data.body,
          include_rates: data.includeRates,
          checklist: JSON.stringify(data.checklist),
          document_ids: JSON.stringify(data.documentIds),
          missing: JSON.stringify(data.missing),
          auto_generated: data.autoGenerated,
          at,
        },
      );
      return store.getApplication(result.lastInsertRowid)!;
    },

    getApplication(id) {
      const row = db.get<AppRow>('SELECT * FROM applications WHERE id = :id', { id });
      return row ? loadApplication(row, true) : undefined;
    },

    getApplicationByOpportunity(opportunityId) {
      const row = db.get<AppRow>('SELECT * FROM applications WHERE opportunity_id = :id', { id: opportunityId });
      return row ? loadApplication(row, true) : undefined;
    },

    listApplications(filter) {
      const statuses = filter.status ?? [];
      if (filter.status && statuses.length === 0) return [];
      const list = inList('s', statuses);
      const where = statuses.length > 0 ? `WHERE status IN (${list.sql})` : '';
      return db
        .all<AppRow>(`SELECT * FROM applications ${where} ORDER BY created_at DESC, id DESC`, list.params)
        .map((row) => loadApplication(row, true));
    },

    updateApplication(id, patch, now) {
      const sets: string[] = [];
      const params: Record<string, unknown> = { id, updated_at: nowIso(now) };
      for (const [key, value] of Object.entries(patch) as [keyof ApplicationPatch, unknown][]) {
        const spec = APP_PATCH_COLUMNS[key];
        if (!spec || value === undefined) continue;
        sets.push(`${spec.column} = :${spec.column}`);
        params[spec.column] = spec.json ? JSON.stringify(value) : value;
      }
      sets.push('updated_at = :updated_at');
      db.run(`UPDATE applications SET ${sets.join(', ')} WHERE id = :id`, params);
      return store.getApplication(id);
    },

    transitionApplication(id, from, to, now) {
      if (from.length === 0) return false;
      const list = inList('f', from);
      const result = db.run(`UPDATE applications SET status = :to, updated_at = :at WHERE id = :id AND status IN (${list.sql})`, {
        ...list.params,
        to,
        at: nowIso(now),
        id,
      });
      return result.changes === 1;
    },

    countSubmittedSince(sinceIso, autoOnly) {
      const row = db.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM applications
         WHERE submitted_at IS NOT NULL AND submitted_at >= :since AND (:auto = 0 OR submitted_via = 'auto-email')`,
        { since: normIso(sinceIso) ?? sinceIso, auto: autoOnly },
      );
      return row?.n ?? 0;
    },

    addApplicationFile(applicationId, file: StoredFile, now) {
      const result = db.run(
        `INSERT INTO application_files (application_id, name, stored_name, mime, size, created_at)
         VALUES (:application_id, :name, :stored_name, :mime, :size, :at)`,
        { application_id: applicationId, name: file.name, stored_name: file.storedName, mime: file.mime, size: file.size, at: nowIso(now) },
      );
      return { id: result.lastInsertRowid, name: file.name, size: file.size, mime: file.mime };
    },

    getApplicationFile(applicationId, fileId) {
      const row = db.get<FileRow>('SELECT * FROM application_files WHERE id = :fileId AND application_id = :applicationId', {
        fileId,
        applicationId,
      });
      return row ? toFile(row) : undefined;
    },

    listApplicationFiles(applicationId) {
      return applicationFiles(applicationId);
    },

    deleteApplicationFile(applicationId, fileId) {
      const file = store.getApplicationFile(applicationId, fileId);
      if (!file) return null;
      db.run('DELETE FROM application_files WHERE id = :id', { id: fileId });
      return file.storedName;
    },

    // ---- document library ------------------------------------------------
    addDocument(doc, now) {
      const result = db.run(
        `INSERT INTO documents (name, kind, filename, stored_name, mime, size, expires_on, attach_by_default, created_at)
         VALUES (:name, :kind, :filename, :stored_name, :mime, :size, :expires_on, :attach, :at)`,
        {
          name: doc.name,
          kind: doc.kind,
          filename: doc.filename,
          stored_name: doc.storedName,
          mime: doc.mime,
          size: doc.size,
          expires_on: doc.expiresOn,
          attach: doc.attachByDefault,
          at: nowIso(now),
        },
      );
      return publicDocument(toDocument(getDocumentRow(result.lastInsertRowid)!));
    },

    listDocuments() {
      return db.all<DocRow>('SELECT * FROM documents ORDER BY id DESC').map((row) => publicDocument(toDocument(row)));
    },

    getDocument(id) {
      const row = getDocumentRow(id);
      return row ? toDocument(row) : undefined;
    },

    updateDocument(id, patch) {
      const row = getDocumentRow(id);
      if (!row) return undefined;
      db.run('UPDATE documents SET name = :name, kind = :kind, expires_on = :expires_on, attach_by_default = :attach WHERE id = :id', {
        name: patch.name ?? row.name,
        kind: patch.kind ?? row.kind,
        expires_on: patch.expiresOn ?? row.expires_on,
        attach: patch.attachByDefault ?? bool(row.attach_by_default),
        id,
      });
      return publicDocument(toDocument(getDocumentRow(id)!));
    },

    deleteDocument(id) {
      return db.tx(() => {
        const row = getDocumentRow(id);
        if (!row) return null;
        db.run('DELETE FROM documents WHERE id = :id', { id });
        // Applications must not keep pointing at a file that is gone, or sending would fail.
        const apps = db.all<{ id: number; document_ids: string }>("SELECT id, document_ids FROM applications WHERE document_ids != '[]'");
        for (const app of apps) {
          const ids = parseJson<number[]>(app.document_ids, []);
          if (!ids.includes(id)) continue;
          db.run('UPDATE applications SET document_ids = :ids WHERE id = :app', { ids: JSON.stringify(ids.filter((d) => d !== id)), app: app.id });
        }
        return row.stored_name;
      });
    },

    // ---- runs & events ---------------------------------------------------
    startRun(trigger, now) {
      const result = db.run("INSERT INTO runs (trigger_kind, status, started_at) VALUES (:trigger, 'running', :at)", { trigger, at: nowIso(now) });
      return toRun(db.get<RunRow>('SELECT * FROM runs WHERE id = :id', { id: result.lastInsertRowid })!);
    },

    finishRun(id, status, stats, error, now) {
      db.run('UPDATE runs SET status = :status, stats = :stats, error = :error, finished_at = :at WHERE id = :id', {
        status,
        stats: stats ? JSON.stringify(stats) : null,
        error,
        at: nowIso(now),
        id,
      });
      return toRun(db.get<RunRow>('SELECT * FROM runs WHERE id = :id', { id })!);
    },

    failStaleRuns(now) {
      db.run(
        "UPDATE runs SET status = 'error', error = 'The app stopped while this run was in progress.', finished_at = :at WHERE status = 'running'",
        { at: nowIso(now) },
      );
    },

    latestRun() {
      const row = db.get<RunRow>('SELECT * FROM runs ORDER BY id DESC LIMIT 1');
      return row ? toRun(row) : undefined;
    },

    listRuns(limit) {
      return db.all<RunRow>('SELECT * FROM runs ORDER BY id DESC LIMIT :limit', { limit: Math.max(1, Math.floor(limit)) }).map(toRun);
    },

    addEvent(event, now) {
      db.run(
        `INSERT INTO events (at, level, kind, message, opportunity_id, application_id, run_id, actor_user_id)
         VALUES (:at, :level, :kind, :message, :opportunity_id, :application_id, :run_id, :actor)`,
        {
          at: nowIso(now),
          level: event.level,
          kind: event.kind,
          message: event.message,
          opportunity_id: event.opportunityId ?? null,
          application_id: event.applicationId ?? null,
          run_id: event.runId ?? null,
          actor: event.actorUserId ?? null,
        },
      );
    },

    listEvents(limit) {
      return db.all<EventRow>('SELECT * FROM events ORDER BY id DESC LIMIT :limit', { limit: Math.max(1, Math.floor(limit)) }).map(toEvent);
    },

    pruneHistory(beforeIso) {
      const events = db.run('DELETE FROM events WHERE at < :before', { before: beforeIso }).changes;
      const runs = db.run("DELETE FROM runs WHERE status != 'running' AND started_at < :before", { before: beforeIso }).changes;
      return { events, runs };
    },

    // ---- sessions --------------------------------------------------------
    createSession(token, expiresAt, now, opts = {}) {
      const at = nowIso(now);
      db.tx(() => {
        // Tidy up on each sign-in so the table never grows without bound.
        db.run('DELETE FROM sessions WHERE expires_at <= :at', { at });
        db.run('INSERT INTO sessions (token, created_at, expires_at, user_id, stage) VALUES (:token, :at, :expires, :user, :stage)', {
          token,
          at,
          expires: nowIso(expiresAt),
          user: opts.userId ?? null,
          stage: opts.stage ?? 'full',
        });
      });
    },

    sessionValid(token, now) {
      return store.getSession(token, now)?.stage === 'full';
    },

    deleteSession(token) {
      db.run('DELETE FROM sessions WHERE token = :token', { token });
    },

    getSession(token, now) {
      if (!token) return undefined;
      const row = db.get<{ user_id: number | null; stage: string }>(
        'SELECT user_id, stage FROM sessions WHERE token = :token AND expires_at > :at',
        { token, at: nowIso(now) },
      );
      return row ? { userId: row.user_id, stage: row.stage === 'totp' ? 'totp' : 'full' } : undefined;
    },

    deleteUserSessions(userId, exceptToken) {
      db.run('DELETE FROM sessions WHERE user_id = :userId AND token != :except', { userId, except: exceptToken ?? '' });
    },

    // ---- price estimates -------------------------------------------------
    getEstimate(opportunityId) {
      const row = db.get<{ input: string; updated_at: string }>('SELECT input, updated_at FROM estimates WHERE opportunity_id = :id', { id: opportunityId });
      if (!row) return undefined;
      try {
        return { input: JSON.parse(row.input) as unknown, updatedAt: row.updated_at };
      } catch {
        return undefined;
      }
    },

    saveEstimate(opportunityId, input, now) {
      const at = nowIso(now);
      db.run(
        `INSERT INTO estimates (opportunity_id, input, updated_at) VALUES (:id, :input, :at)
         ON CONFLICT(opportunity_id) DO UPDATE SET input = :input, updated_at = :at`,
        { id: opportunityId, input: JSON.stringify(input), at },
      );
      return at;
    },

    // ---- user accounts ---------------------------------------------------
    countUsers() {
      return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')?.n ?? 0;
    },

    listUsers() {
      return db.all<UserRow>('SELECT * FROM users ORDER BY id').map(toUser);
    },

    getUser(id) {
      const row = db.get<UserRow>('SELECT * FROM users WHERE id = :id', { id });
      return row ? toUser(row) : undefined;
    },

    getUserByEmail(email) {
      const row = db.get<UserRow>('SELECT * FROM users WHERE email = :email', { email: email.trim() });
      return row ? toUser(row) : undefined;
    },

    createUser(input, now) {
      const at = nowIso(now);
      const { lastInsertRowid } = db.run(
        `INSERT INTO users (email, name, role, password_hash, created_at, updated_at)
         VALUES (:email, :name, :role, :hash, :at, :at)`,
        { email: input.email.trim(), name: input.name.trim(), role: input.role, hash: input.passwordHash, at },
      );
      return store.getUser(Number(lastInsertRowid))!;
    },

    updateUser(id, patch, now) {
      const columns: Record<string, string> = {
        name: 'name', role: 'role', passwordHash: 'password_hash', totpSecret: 'totp_secret',
        totpEnabled: 'totp_enabled', totpLastStep: 'totp_last_step', active: 'active', lastLoginAt: 'last_login_at',
      };
      const sets: string[] = [];
      const params: Record<string, string | number | null> = { id, at: nowIso(now) };
      for (const [key, value] of Object.entries(patch)) {
        const column = columns[key];
        if (!column || value === undefined) continue;
        sets.push(`${column} = :${key}`);
        params[key] = typeof value === 'boolean' ? (value ? 1 : 0) : (value as string | number | null);
      }
      if (sets.length) db.run(`UPDATE users SET ${sets.join(', ')}, updated_at = :at WHERE id = :id`, params);
      return store.getUser(id);
    },

    deleteUser(id) {
      return db.run('DELETE FROM users WHERE id = :id', { id }).changes > 0;
    },

    close() {
      db.close();
    },
  };

  return store;
}
