/**
 * Hanzo IAM OIDC Authorization Code Flow with PKCE (S256).
 *
 * Targets the live Hanzo IAM OAuth endpoints for `mvee85560-apps` so the
 * statically hosted app on `https://cssprod-lgbids.hanzo.app` authenticates
 * directly in the browser with no client secret.
 */

export interface HanzoAuthConfig {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  clientId: string;
  scope: string;
  orgId: string;
}

export const HANZO_AUTH_CONFIG: HanzoAuthConfig = {
  issuer: 'https://hanzo.ai',
  authorizationEndpoint: 'https://hanzo.ai/v1/iam/oauth/authorize',
  tokenEndpoint: 'https://hanzo.ai/v1/iam/oauth/token',
  userinfoEndpoint: 'https://hanzo.ai/v1/iam/oauth/userinfo',
  clientId: 'mvee85560-apps',
  scope: 'openid profile email',
  orgId: 'mvee85560',
};

export interface HanzoUser {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export interface HanzoSession {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  user: HanzoUser;
}

interface PkcePending {
  verifier: string;
  state: string;
  returnTo: string;
  createdAt: number;
}

const SESSION_KEY = 'lgbids.hanzo.session.v1';
const PKCE_KEY = 'lgbids.hanzo.pkce.v1';
const EXPIRY_SKEW_MS = 30_000;

type AuthListener = (session: HanzoSession | null) => void;
const listeners = new Set<AuthListener>();

function notify(session: HanzoSession | null): void {
  for (const fn of listeners) {
    try {
      fn(session);
    } catch {
      // Never let one listener break auth state transitions.
    }
  }
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateRandomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function sha256Base64Url(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

export function getRedirectUri(origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://cssprod-lgbids.hanzo.app');
  return `${base.replace(/\/+$/, '')}/auth/callback`;
}

export function buildAuthorizeUrl(params: {
  state: string;
  codeChallenge: string;
  redirectUri: string;
  config?: HanzoAuthConfig;
}): string {
  const cfg = params.config ?? HANZO_AUTH_CONFIG;
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: params.redirectUri,
    scope: cfg.scope,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
  });
  return `${cfg.authorizationEndpoint}?${q.toString()}`;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const seg = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = seg + '='.repeat((4 - (seg.length % 4)) % 4);
    const json = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    );
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function userFromClaims(claims: Record<string, unknown> | null): HanzoUser {
  const str = (k: string) => (typeof claims?.[k] === 'string' ? (claims[k] as string).trim() : '');
  const sub = str('sub') || str('id') || 'hanzo-user';
  const email = str('email');
  const name = str('name') || str('preferred_username') || str('displayName') || email || 'Hanzo User';
  const picture = str('picture') || str('avatar') || undefined;
  return { sub, name, email, ...(picture ? { picture } : {}) };
}

function savePendingPkce(pending: PkcePending): void {
  const raw = JSON.stringify(pending);
  try {
    sessionStorage.setItem(PKCE_KEY, raw);
  } catch {
    // Ignore storage quota / privacy errors.
  }
  try {
    localStorage.setItem(PKCE_KEY, raw);
  } catch {
    // Fallback storage unavailable.
  }
}

function consumePendingPkce(): PkcePending | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(PKCE_KEY);
    sessionStorage.removeItem(PKCE_KEY);
  } catch {
    // Ignore.
  }
  try {
    if (!raw) raw = localStorage.getItem(PKCE_KEY);
    localStorage.removeItem(PKCE_KEY);
  } catch {
    // Ignore.
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PkcePending>;
    if (typeof parsed.verifier === 'string' && typeof parsed.state === 'string') {
      return {
        verifier: parsed.verifier,
        state: parsed.state,
        returnTo: typeof parsed.returnTo === 'string' && parsed.returnTo.startsWith('/') ? parsed.returnTo : '/',
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      };
    }
  } catch {
    // Corrupted pending state.
  }
  return null;
}

export function saveHanzoSession(session: HanzoSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors.
  }
  notify(session);
}

export function getHanzoSession(nowMs = Date.now()): HanzoSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HanzoSession>;
    if (!parsed.accessToken || typeof parsed.expiresAt !== 'number' || !parsed.user) return null;
    if (parsed.expiresAt - EXPIRY_SKEW_MS <= nowMs) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed as HanzoSession;
  } catch {
    return null;
  }
}

export function isHanzoSignedIn(): boolean {
  return getHanzoSession() !== null;
}

export function getHanzoAccessToken(): string | null {
  return getHanzoSession()?.accessToken ?? null;
}

export function signOutHanzo(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(PKCE_KEY);
    sessionStorage.removeItem(PKCE_KEY);
  } catch {
    // Ignore.
  }
  notify(null);
}

export function onHanzoAuthChange(listener: AuthListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Kick off the OIDC PKCE login redirect to Hanzo IAM. */
export async function startHanzoLogin(returnTo?: string): Promise<void> {
  const verifier = generateRandomToken(48);
  const state = generateRandomToken(24);
  const challenge = await sha256Base64Url(verifier);
  const safeReturn =
    returnTo && returnTo.startsWith('/') && !returnTo.startsWith('/auth/callback')
      ? returnTo
      : typeof window !== 'undefined' && !window.location.pathname.startsWith('/auth/callback')
        ? `${window.location.pathname}${window.location.search}`
        : '/';
  savePendingPkce({ verifier, state, returnTo: safeReturn, createdAt: Date.now() });
  const url = buildAuthorizeUrl({
    state,
    codeChallenge: challenge,
    redirectUri: getRedirectUri(),
  });
  window.location.assign(url);
}

/** Complete the OAuth callback on `/auth/callback?code=...&state=...`. */
export async function completeHanzoCallback(
  search: string,
  opts: { fetchImpl?: typeof fetch; redirectUri?: string; config?: HanzoAuthConfig } = {},
): Promise<{ session: HanzoSession; returnTo: string }> {
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  const cfg = opts.config ?? HANZO_AUTH_CONFIG;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const errParam = params.get('error');
  if (errParam) {
    const desc = params.get('error_description') || errParam;
    throw new Error(`Hanzo sign-in was not completed: ${desc}`);
  }
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) {
    throw new Error('Missing authorization code from Hanzo IAM. Please try signing in again.');
  }

  const pending = consumePendingPkce();
  if (!pending || pending.state !== state) {
    throw new Error('Your sign-in session expired or did not match. Please press “Sign in with Hanzo” again.');
  }

  const redirectUri = opts.redirectUri ?? getRedirectUri();
  const tokenBody = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: pending.verifier,
  });

  const tokenRes = await fetchFn(cfg.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: tokenBody.toString(),
  });
  const tokenText = await tokenRes.text();
  let tokenJson: Record<string, unknown> = {};
  try {
    tokenJson = tokenText ? (JSON.parse(tokenText) as Record<string, unknown>) : {};
  } catch {
    tokenJson = {};
  }
  if (!tokenRes.ok || typeof tokenJson.access_token !== 'string') {
    const msg =
      (typeof tokenJson.error_description === 'string' && tokenJson.error_description) ||
      (typeof tokenJson.error === 'string' && tokenJson.error) ||
      `Token exchange failed (HTTP ${tokenRes.status}).`;
    throw new Error(msg);
  }

  const accessToken = tokenJson.access_token;
  const refreshToken = typeof tokenJson.refresh_token === 'string' ? tokenJson.refresh_token : undefined;
  const idToken = typeof tokenJson.id_token === 'string' ? tokenJson.id_token : undefined;
  const expiresInSec = typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 0 ? tokenJson.expires_in : 3600;
  const expiresAt = Date.now() + expiresInSec * 1000;

  let claims: Record<string, unknown> | null = (idToken ? decodeJwtPayload(idToken) : null) ?? decodeJwtPayload(accessToken);
  try {
    const infoRes = await fetchFn(cfg.userinfoEndpoint, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (infoRes.ok) {
      const infoJson = (await infoRes.json()) as Record<string, unknown>;
      if (infoJson && typeof infoJson === 'object') claims = { ...(claims ?? {}), ...infoJson };
    }
  } catch {
    // Fall back to JWT payload claims if userinfo is unreachable.
  }

  const session: HanzoSession = {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(idToken ? { idToken } : {}),
    expiresAt,
    user: userFromClaims(claims),
  };
  saveHanzoSession(session);
  return { session, returnTo: pending.returnTo };
}
