import {
  getAuthorizationEndpoint,
  getEndSessionEndpoint,
  getKeycloakClientId,
  getLoginRedirectUri,
  getPostLogoutRedirectUri,
  getRegistrationEndpoint,
  getTokenEndpoint,
  LOGIN_PATH,
  type KeycloakIdp,
} from '../config/keycloak';
import { createCodeChallenge, createRandomString } from './pkce';

/** Keycloak's token endpoint response. */
export interface AuthResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in: number;
  refresh_expires_in?: number;
  token_type?: string;
  session_state?: string;
  scope?: string;
  'not-before-policy'?: number;
}

export interface User {
  id: string;
  username: string;
  email?: string;
  name?: string;
  givenName?: string;
  familyName?: string;
  emailVerified?: boolean;
  scope?: string;
}

export interface LoginOptions {
  /** Skip Keycloak's login form and go straight to this identity provider. */
  idpHint?: KeycloakIdp;
  /** Open Keycloak's sign-up page instead of the login page. */
  register?: boolean;
  /** An application-initiated action, e.g. letting the user set a new password. */
  action?: 'UPDATE_PASSWORD';
  /** Path in this app to return to after signing in. */
  returnTo?: string;
  /** Marks a sign-in started again after Keycloak expired the first one, so it happens once. */
  retry?: boolean;
}

/** What the browser keeps between sending the user to Keycloak and the callback. */
interface PendingLogin {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
  createdAt: number;
  retried?: boolean;
}

export interface CompletedLogin {
  tokens: AuthResponse;
  returnTo: string;
}

/**
 * Pending logins are kept in localStorage under this prefix plus their `state`. localStorage is
 * shared by the tabs of a browser, so a sign-in that Keycloak finishes in another tab, e.g. the
 * one the e-mail verification link opened, can still redeem its code; a response whose state
 * this browser never created still matches nothing.
 */
export const PENDING_LOGIN_PREFIX = 'auth.pending_login.';

/** How long a sign-in at Keycloak may take, confirming the e-mail address included. */
const PENDING_LOGIN_TTL_MS = 60 * 60 * 1000;

/** The callback's state belongs to no sign-in started in this browser, or it was used already. */
export class UnknownLoginResponseError extends Error {}

/**
 * Keycloak ended this sign-in because it was finished in another tab
 * (`error=temporarily_unavailable`, `error_description=authentication_expired`).
 * Signing in again succeeds at once through Keycloak's session.
 */
export class ExpiredLoginError extends Error {
  constructor(readonly returnTo: string, readonly retried: boolean) {
    super('The sign-in expired because it was finished in another tab. Please sign in again.');
  }
}

const TOKEN_STORAGE_KEYS = [
  'auth.access_token',
  'auth.refresh_token',
  'auth.id_token',
  'auth.expires_in',
  'auth.refresh_expires_in',
  'auth.token_type',
  'auth.session_state',
  'auth.scope',
  'auth.not_before_policy',
  'auth.access_expires_at',
  'auth.refresh_expires_at',
  'auth.user',
] as const;

/** An access token this close to its expiry counts as expired, so it doesn't run out in flight. */
const ACCESS_TOKEN_EXPIRY_MARGIN_MS = 10 * 1000;

/**
 * A path in this app, or `/` if the value could lead anywhere else (absolute URLs,
 * protocol-relative `//host` and `/\host`) or back to the sign-in pages.
 */
export function toSafeReturnPath(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/';
  }
  if (value === LOGIN_PATH || value.startsWith(`${LOGIN_PATH}/`) || value.startsWith(`${LOGIN_PATH}?`)) {
    return '/';
  }
  return value;
}

function parsePendingLogin(stored: string | null): PendingLogin | null {
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    if (typeof parsed?.state !== 'string' || typeof parsed?.codeVerifier !== 'string'
      || typeof parsed?.redirectUri !== 'string' || typeof parsed?.createdAt !== 'number') {
      return null;
    }
    return { ...parsed, returnTo: toSafeReturnPath(parsed.returnTo) };
  } catch {
    return null;
  }
}

function isExpired(pending: PendingLogin | null, now: number): boolean {
  return !pending || now - pending.createdAt > PENDING_LOGIN_TTL_MS;
}

function removeExpiredPendingLogins(now: number): void {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter((key): key is string => !!key?.startsWith(PENDING_LOGIN_PREFIX));
  for (const key of keys) {
    if (isExpired(parsePendingLogin(localStorage.getItem(key)), now)) {
      localStorage.removeItem(key);
    }
  }
}

function savePendingLogin(pending: PendingLogin): void {
  removeExpiredPendingLogins(pending.createdAt);
  localStorage.setItem(`${PENDING_LOGIN_PREFIX}${pending.state}`, JSON.stringify(pending));
}

/** The pending login with this state, removed from storage: a state and its code verifier are single-use. */
function takePendingLogin(state: string | null): PendingLogin | null {
  if (!state) return null;
  const key = `${PENDING_LOGIN_PREFIX}${state}`;
  const pending = parsePendingLogin(localStorage.getItem(key));
  localStorage.removeItem(key);
  return isExpired(pending, Date.now()) ? null : pending;
}

async function readErrorMessage(response: Response): Promise<string> {
  let text = '';
  try {
    text = await response.text();
  } catch {
    // ignore
  }
  try {
    const parsed = JSON.parse(text);
    return parsed?.error_description || parsed?.error || parsed?.message || text;
  } catch {
    return text;
  }
}

export class AuthService {
  private static refreshInFlight: Promise<AuthResponse | null> | null = null;

  /**
   * The Keycloak address to send the browser to for signing in, signing up or an
   * application-initiated action. Remembers `state` and the PKCE code verifier for the callback.
   */
  static async createAuthorizationUrl(options: LoginOptions = {}): Promise<string> {
    const state = createRandomString();
    const codeVerifier = createRandomString();
    const codeChallenge = await createCodeChallenge(codeVerifier);
    const redirectUri = getLoginRedirectUri();

    savePendingLogin({
      state,
      codeVerifier,
      redirectUri,
      returnTo: toSafeReturnPath(options.returnTo),
      createdAt: Date.now(),
      ...(options.retry ? { retried: true } : {}),
    });

    const params = new URLSearchParams({
      client_id: getKeycloakClientId(),
      response_type: 'code',
      scope: 'openid',
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    if (options.idpHint) {
      params.set('kc_idp_hint', options.idpHint);
    }
    if (options.action) {
      params.set('kc_action', options.action);
    }

    const endpoint = options.register ? getRegistrationEndpoint() : getAuthorizationEndpoint();
    return `${endpoint}?${params.toString()}`;
  }

  /** Sends the browser to Keycloak's login page (or sign-up page, or action). */
  static async login(options: LoginOptions = {}): Promise<void> {
    globalThis.location.assign(await this.createAuthorizationUrl(options));
  }

  /** Sends the browser to Keycloak to set a new password, then back to `returnTo` (default: here). */
  static async changePassword(returnTo?: string): Promise<void> {
    const { pathname, search, hash } = globalThis.location;
    await this.login({ action: 'UPDATE_PASSWORD', returnTo: returnTo ?? `${pathname}${search}${hash}` });
  }

  /**
   * Finishes signing in on the callback page: checks `state` against the pending logins and
   * exchanges the code, with the PKCE code verifier, for tokens.
   *
   * @param search the callback's query string, e.g. `?code=...&state=...`
   * @throws UnknownLoginResponseError if the state matches no pending login of this browser
   * @throws ExpiredLoginError if Keycloak expired the sign-in because another tab finished it
   */
  static async completeLogin(search: string): Promise<CompletedLogin> {
    const params = new URLSearchParams(search);
    const error = params.get('error');
    const expired = error === 'temporarily_unavailable' && params.get('error_description') === 'authentication_expired';
    const pending = takePendingLogin(params.get('state'));
    // Checked first, so that only Keycloak's answers to our own requests show their text.
    if (!pending) {
      // Two tabs share one sign-in, and the other tab has used it: the session it creates lets
      // this tab sign in again at once.
      if (expired) {
        throw new ExpiredLoginError('/', false);
      }
      throw new UnknownLoginResponseError(
        'This sign-in response does not belong to a sign-in started in this browser. Please sign in again.',
      );
    }

    if (error) {
      if (expired) {
        throw new ExpiredLoginError(pending.returnTo, pending.retried === true);
      }
      throw new Error(params.get('error_description') || error);
    }

    const code = params.get('code')?.trim();
    if (!code) {
      throw new Error('The sign-in response has no authorization code. Please sign in again.');
    }

    const response = await fetch(getTokenEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: getKeycloakClientId(),
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.codeVerifier,
      }).toString(),
    });

    if (!response.ok) {
      const message = await readErrorMessage(response);
      throw new Error(message || 'Signing in failed. Please try again.');
    }

    const tokens: AuthResponse = await response.json();
    // A new session: nothing of an earlier one (its cached user, its ID token) may remain.
    this.clearStoredSession();
    this.storeTokens(tokens);
    return { tokens, returnTo: pending.returnTo };
  }

  private static clearStoredSession(): void {
    for (const key of TOKEN_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  }

  private static storeTokens(tokens: AuthResponse): void {
    const now = Date.now();
    localStorage.setItem('auth.access_token', tokens.access_token);
    localStorage.setItem('auth.expires_in', String(tokens.expires_in));
    localStorage.setItem('auth.access_expires_at', String(now + tokens.expires_in * 1000));

    if (tokens.refresh_token) {
      localStorage.setItem('auth.refresh_token', tokens.refresh_token);
    }
    if (tokens.refresh_expires_in) {
      localStorage.setItem('auth.refresh_expires_in', String(tokens.refresh_expires_in));
      localStorage.setItem('auth.refresh_expires_at', String(now + tokens.refresh_expires_in * 1000));
    }
    // A refresh response may leave out the ID token; keep the one from signing in then.
    if (tokens.id_token) {
      localStorage.setItem('auth.id_token', tokens.id_token);
    }
    if (tokens.token_type) {
      localStorage.setItem('auth.token_type', tokens.token_type);
    }
    if (tokens.session_state) {
      localStorage.setItem('auth.session_state', tokens.session_state);
    }
    if (tokens.scope) {
      localStorage.setItem('auth.scope', tokens.scope);
    }
    if (tokens['not-before-policy'] !== undefined) {
      localStorage.setItem('auth.not_before_policy', String(tokens['not-before-policy']));
    }
  }

  /**
   * Gets a new access token at Keycloak's token endpoint. Concurrent callers share one request.
   * Returns null if there is no usable refresh token, Keycloak refuses it (then the session is
   * cleared) or Keycloak can't be reached (then the tokens are kept for the next attempt).
   */
  static refreshToken(): Promise<AuthResponse | null> {
    this.refreshInFlight ??= this.requestNewTokens().finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private static async requestNewTokens(): Promise<AuthResponse | null> {
    const refreshToken = localStorage.getItem('auth.refresh_token');
    if (!refreshToken) {
      return null;
    }

    const refreshExpiresAt = Number.parseInt(localStorage.getItem('auth.refresh_expires_at') ?? '', 10);
    if (Number.isFinite(refreshExpiresAt) && Date.now() >= refreshExpiresAt) {
      this.signOut();
      return null;
    }

    let response: Response;
    try {
      response = await fetch(getTokenEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: getKeycloakClientId(),
          refresh_token: refreshToken,
        }).toString(),
      });
    } catch (error) {
      console.error('Failed to refresh token: Keycloak is not reachable', error);
      return null;
    }

    if (!response.ok) {
      console.error('Failed to refresh token:', response.status, await readErrorMessage(response));
      // 400 invalid_grant: the session ended or the token was revoked, so signing in again is
      // the only way on. Other statuses (e.g. 503 while Keycloak restarts) may pass.
      // Only if it refused the current session, not one another tab has replaced meanwhile.
      if ((response.status === 400 || response.status === 401)
        && localStorage.getItem('auth.refresh_token') === refreshToken) {
        this.signOut();
      }
      return null;
    }

    const tokens: AuthResponse = await response.json();
    // The user may have signed out while the request was under way.
    if (localStorage.getItem('auth.refresh_token') !== refreshToken) {
      return null;
    }
    this.storeTokens(tokens);
    return tokens;
  }

  /** Forgets the session in this browser only; Keycloak's session stays. */
  static signOut(): void {
    this.clearStoredSession();
    try {
      globalThis.dispatchEvent(new Event('auth:signout'));
    } catch {
      // ignore
    }
  }

  /** Signs out of this app and of Keycloak, then returns to the sign-in page. */
  static logout(): void {
    const idToken = localStorage.getItem('auth.id_token');
    this.signOut();

    const fields: Record<string, string> = {
      client_id: getKeycloakClientId(),
      post_logout_redirect_uri: getPostLogoutRedirectUri(),
    };
    // With the ID token Keycloak signs out without asking the user to confirm.
    if (idToken) {
      fields.id_token_hint = idToken;
    }

    // POSTed rather than put in the URL, so the ID token stays out of the browser history and
    // the proxy's access logs.
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = getEndSessionEndpoint();
    form.style.display = 'none';
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  }

  private static isAccessTokenValid(now: number): boolean {
    const accessToken = localStorage.getItem('auth.access_token');
    const accessExpiresAt = Number.parseInt(localStorage.getItem('auth.access_expires_at') ?? '', 10);
    return !!accessToken && Number.isFinite(accessExpiresAt) && now < accessExpiresAt;
  }

  private static isRefreshTokenValid(now: number): boolean {
    const refreshToken = localStorage.getItem('auth.refresh_token');
    const refreshExpiresAt = Number.parseInt(localStorage.getItem('auth.refresh_expires_at') ?? '', 10);
    return !!refreshToken && Number.isFinite(refreshExpiresAt) && now < refreshExpiresAt;
  }

  static isAuthenticated(): boolean {
    const now = Date.now();
    return this.isAccessTokenValid(now) || this.isRefreshTokenValid(now);
  }

  /** An access token that is still valid for a moment, refreshed first if needed. */
  static async ensureValidToken(): Promise<string | null> {
    const now = Date.now();
    if (this.isAccessTokenValid(now + ACCESS_TOKEN_EXPIRY_MARGIN_MS)) {
      return localStorage.getItem('auth.access_token');
    }

    if (!this.isRefreshTokenValid(now)) {
      if (!this.isAccessTokenValid(now)) {
        this.signOut();
        return null;
      }
      // No way to refresh, but the token still works for a few seconds.
      return localStorage.getItem('auth.access_token');
    }

    const tokens = await this.refreshToken();
    if (tokens) {
      return tokens.access_token;
    }
    // Another tab may have refreshed meanwhile, or the current token still has a few seconds.
    return this.isAccessTokenValid(Date.now()) ? localStorage.getItem('auth.access_token') : null;
  }

  static getAccessToken(): string | null {
    if (!this.isAuthenticated()) {
      return null;
    }
    return localStorage.getItem('auth.access_token');
  }

  static getCurrentUser(): User | null {
    const userData = localStorage.getItem('auth.user');
    if (!userData) {
      return null;
    }

    try {
      return JSON.parse(userData);
    } catch {
      return null;
    }
  }

  static setCurrentUser(user: User): void {
    localStorage.setItem('auth.user', JSON.stringify(user));
  }
}

/** Opens Keycloak's page for a new password from a click handler; it returns to this page after. */
export function startPasswordChange(): void {
  AuthService.changePassword().catch((error: unknown) => {
    console.error('Unable to open the password change:', error);
  });
}
