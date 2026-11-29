import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAuthorizeUrl,
  completeHanzoCallback,
  decodeJwtPayload,
  getHanzoSession,
  HANZO_AUTH_CONFIG,
  sha256Base64Url,
  signOutHanzo,
} from '../../src/web/lib/hanzoAuth.js';
import {
  applicationToBase,
  baseToApplication,
  baseToCalendarEvent,
  baseToOpportunity,
  baseToProfile,
  calendarEventToBase,
  HANZO_BASE_COLLECTIONS,
  HanzoBaseClient,
  opportunityToBase,
  profileToBase,
  resolveBaseEndpoint,
  type BaseApplicationRecord,
  type BaseCalendarEventRecord,
  type BaseOpportunityRecord,
  type BaseProfileRecord,
} from '../../src/web/lib/hanzoBase.js';
import { createGreaterVictoriaSeed } from '../../src/web/lib/hanzoSeed.js';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Hanzo IAM OIDC PKCE auth', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
    vi.stubGlobal('sessionStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the exact Hanzo IAM endpoints and client_id for mvee85560-apps', async () => {
    expect(HANZO_AUTH_CONFIG).toEqual({
      issuer: 'https://hanzo.ai',
      authorizationEndpoint: 'https://hanzo.ai/v1/iam/oauth/authorize',
      tokenEndpoint: 'https://hanzo.ai/v1/iam/oauth/token',
      userinfoEndpoint: 'https://hanzo.ai/v1/iam/oauth/userinfo',
      clientId: 'mvee85560-apps',
      scope: 'openid profile email',
      orgId: 'mvee85560',
    });

    const challenge = await sha256Base64Url('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    // RFC 7636 Appendix B test vector!
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const url = new URL(
      buildAuthorizeUrl({
        state: 'state-123',
        codeChallenge: challenge,
        redirectUri: 'https://cssprod-lgbids.hanzo.app/auth/callback',
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe('https://hanzo.ai/v1/iam/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('mvee85560-apps');
    expect(url.searchParams.get('redirect_uri')).toBe('https://cssprod-lgbids.hanzo.app/auth/callback');
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe(challenge);
  });

  it('completes PKCE callback exchange, stores session, and rejects mismatched state', async () => {
    sessionStorage.setItem(
      'lgbids.hanzo.pkce.v1',
      JSON.stringify({ verifier: 'test-verifier-43-chars-minimum-1234567890abcdef', state: 'good-state', returnTo: '/opportunities', createdAt: Date.now() }),
    );

    const calls: { url: string; method?: string; body?: string }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url === HANZO_AUTH_CONFIG.tokenEndpoint) {
        return new Response(JSON.stringify({ access_token: 'tok-abc', expires_in: 3600 }), { status: 200 });
      }
      if (url === HANZO_AUTH_CONFIG.userinfoEndpoint) {
        return new Response(JSON.stringify({ sub: 'u-1', name: 'Sam Rivera', email: 'sam@garryoak.example' }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const result = await completeHanzoCallback('?code=auth-code-99&state=good-state', {
      fetchImpl: fakeFetch,
      redirectUri: 'https://cssprod-lgbids.hanzo.app/auth/callback',
    });

    expect(result.returnTo).toBe('/opportunities');
    expect(result.session.accessToken).toBe('tok-abc');
    expect(result.session.user).toEqual({ sub: 'u-1', name: 'Sam Rivera', email: 'sam@garryoak.example' });
    expect(getHanzoSession()?.accessToken).toBe('tok-abc');
    expect(calls[0]?.body).toContain('code_verifier=test-verifier-43-chars-minimum-1234567890abcdef');

    signOutHanzo();
    expect(getHanzoSession()).toBeNull();

    // State mismatch rejected
    sessionStorage.setItem('lgbids.hanzo.pkce.v1', JSON.stringify({ verifier: 'v', state: 'expected', returnTo: '/', createdAt: Date.now() }));
    await expect(completeHanzoCallback('?code=c&state=wrong', { fetchImpl: fakeFetch })).rejects.toThrow(/expired or did not match/i);
  });

  it('decodes JWT payload safely', () => {
    const header = btoa(JSON.stringify({ alg: 'RS256' }));
    const payload = btoa(JSON.stringify({ sub: '42', email: 'owner@garryoak.example' }));
    expect(decodeJwtPayload(`${header}.${payload}.sig`)).toEqual({ sub: '42', email: 'owner@garryoak.example' });
    expect(decodeJwtPayload('not-a-jwt')).toBeNull();
  });
});

describe('Hanzo Base persistence adapter', () => {
  it('routes same-origin on *.hanzo.app and api.hanzo.ai with X-Org-Id on localhost', () => {
    expect(resolveBaseEndpoint('cssprod-lgbids.hanzo.app')).toEqual({
      baseUrl: '',
      orgId: 'mvee85560',
      sendOrgHeader: false,
    });
    expect(resolveBaseEndpoint('localhost')).toEqual({
      baseUrl: 'https://api.hanzo.ai',
      orgId: 'mvee85560',
      sendOrgHeader: true,
    });
  });

  it('calls exact provisioned collection endpoints with bearer token and optional X-Org-Id', async () => {
    const seen: { url: string; method: string; auth: string | null; org: string | null }[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(input),
        method: init?.method ?? 'GET',
        auth: headers.get('authorization'),
        org: headers.get('x-org-id'),
      });
      return new Response(JSON.stringify({ items: [{ id: 'rec_1', title: 'Saanich Mowing' }] }), { status: 200 });
    };

    const hosted = new HanzoBaseClient({ accessToken: 't1', hostname: 'cssprod-lgbids.hanzo.app', fetchImpl: fakeFetch });
    const items = await hosted.listRecords<BaseOpportunityRecord>(HANZO_BASE_COLLECTIONS.opportunities);
    expect(items).toHaveLength(1);
    expect(seen[0]).toEqual({
      url: '/v1/base/collections/lgbids_opportunities/records?perPage=500&page=1',
      method: 'GET',
      auth: 'Bearer t1',
      org: null,
    });

    const local = new HanzoBaseClient({ accessToken: 't2', hostname: 'localhost', fetchImpl: fakeFetch });
    await local.createRecord(HANZO_BASE_COLLECTIONS.calendarEvents, { title: 'Site walk', completed: false });
    expect(seen[1]).toEqual({
      url: 'https://api.hanzo.ai/v1/base/collections/lgbids_calendar_events/records',
      method: 'POST',
      auth: 'Bearer t2',
      org: 'mvee85560',
    });
  });

  it('round-trips all 4 collections losslessly and preserves null priceTotal guardrail', () => {
    const seed = createGreaterVictoriaSeed(Date.parse('2026-07-01T18:00:00Z'));

    // 1. lgbids_opportunities
    const opp = seed.opportunities[0]!;
    const baseOpp = opportunityToBase(opp);
    expect(baseOpp.title).toBe(opp.title);
    expect(baseOpp.estimated_value).toBe(88_000);
    expect(baseOpp.scope_items).toHaveLength(3);
    expect(baseOpp.scorecard?.recommendation).toBe('bid');
    const restoredOpp = baseToOpportunity({ id: 'base_opp_1', ...baseOpp }, 999);
    expect(restoredOpp.id).toBe(opp.id);
    expect(restoredOpp.estimatedValue).toBe(88_000);
    expect(restoredOpp.scopeItems).toEqual(opp.scopeItems);
    expect(restoredOpp.scorecard?.fit).toBe(5);

    // 2. lgbids_applications — CRITICAL guardrail: priceTotal: null stays null even if Base stores 0!
    const draftApp = seed.applications[0]!;
    expect(draftApp.priceTotal).toBeNull();
    expect(draftApp.estimateLines?.length).toBeGreaterThan(0);
    const { payload: baseAppPayload, extra: baseAppExtra } = applicationToBase(draftApp, 'base_opp_1', opp.title);
    expect(baseAppPayload.price_total).toBeNull();
    expect(baseAppExtra.priceEntered).toBe(false);
    // Simulate Base returning 0 for an unset numeric column
    const baseAppRec: BaseApplicationRecord = { id: 'base_app_1', ...baseAppPayload, price_total: 0 };
    const restoredDraft = baseToApplication(baseAppRec, 999, opp.id, baseAppExtra, opp);
    expect(restoredDraft.priceTotal).toBeNull();
    expect(restoredDraft.estimateLines).toEqual(draftApp.estimateLines);

    // Explicitly entered price round-trips accurately
    const readyApp = seed.applications[1]!;
    const { payload: readyPayload, extra: readyExtra } = applicationToBase(readyApp, 'base_opp_2', 'Sports Field');
    const restoredReady = baseToApplication({ id: 'base_app_2', ...readyPayload }, 999, readyApp.opportunityId, readyExtra);
    expect(restoredReady.priceTotal).toBe(112_400);

    // 3. lgbids_profiles
    const baseProf = profileToBase(seed.profile, { automation: seed.automation });
    expect(baseProf.company_name).toBe('Garry Oak Landscapes Ltd.');
    expect(baseProf.liability_limit).toBe(5_000_000);
    const restoredProf = baseToProfile({ id: 'base_prof_1', ...baseProf } as BaseProfileRecord);
    expect(restoredProf.profile.legalName).toBe('Garry Oak Landscapes Ltd.');
    expect(restoredProf.profile.rates).toHaveLength(6);
    expect(restoredProf.profile.services.irrigation).toBe(true);

    // 4. lgbids_calendar_events
    const calEvt = seed.calendarEvents[0]!;
    const baseCal = calendarEventToBase(calEvt, 'base_opp_1');
    expect(baseCal.completed).toBe(false);
    const restoredCal = baseToCalendarEvent({ id: 'base_cal_1', ...baseCal } as BaseCalendarEventRecord, 401, opp.id, opp.title);
    expect(restoredCal.title).toBe(calEvt.title);
    expect(restoredCal.kind).toBe('questions_deadline');
    expect(restoredCal.baseId).toBe('base_cal_1');
  });
});
