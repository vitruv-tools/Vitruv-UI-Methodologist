import type { Mock } from 'vitest';
import {
  AuthResponse,
  AuthService,
  ExpiredLoginError,
  PENDING_LOGIN_PREFIX,
  startPasswordChange,
  toSafeReturnPath,
  UnknownLoginResponseError,
} from '../services/auth';
import { createCodeChallenge } from '../services/pkce';

const ORIGIN = 'http://localhost:3000';
const KEYCLOAK = 'https://sso.example.org/auth';
const OIDC = `${KEYCLOAK}/realms/methodologist/protocol/openid-connect`;

const tokenResponse: AuthResponse = {
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  id_token: 'id-token',
  expires_in: 300,
  refresh_expires_in: 1800,
  token_type: 'Bearer',
  session_state: 'session-1',
  scope: 'openid profile email',
  'not-before-policy': 0,
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function textResponse(text: string, status: number) {
  return { ok: false, status, statusText: '', json: async () => JSON.parse(text), text: async () => text };
}

function sentForm(callIndex = 0): URLSearchParams {
  const [, init] = (globalThis.fetch as Mock).mock.calls[callIndex];
  return new URLSearchParams(init.body);
}

/** Stores a session whose tokens expire the given number of seconds from now. */
function seedSession(accessSeconds: number, refreshSeconds: number | null = 1800) {
  const now = Date.now();
  localStorage.setItem('auth.access_token', 'old-access');
  localStorage.setItem('auth.access_expires_at', String(now + accessSeconds * 1000));
  localStorage.setItem('auth.id_token', 'old-id');
  if (refreshSeconds !== null) {
    localStorage.setItem('auth.refresh_token', 'old-refresh');
    localStorage.setItem('auth.refresh_expires_at', String(now + refreshSeconds * 1000));
  }
}

/** The pending logins in storage, by state. */
function pendingLogins(): Record<string, any> {
  return Object.fromEntries(
    Object.keys(localStorage)
      .filter((key) => key.startsWith(PENDING_LOGIN_PREFIX))
      .map((key) => [key.slice(PENDING_LOGIN_PREFIX.length), JSON.parse(localStorage.getItem(key)!)]),
  );
}

function onlyPendingLogin(): any {
  const all = Object.values(pendingLogins());
  expect(all).toHaveLength(1);
  return all[0];
}

let assign: Mock;
const originalLocation = globalThis.location;

beforeEach(() => {
  localStorage.clear();
  process.env.REACT_APP_KEYCLOAK_URL = KEYCLOAK;
  globalThis.fetch = vi.fn() as Mock;
  assign = vi.fn();
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: ORIGIN, pathname: '/canvas/7', search: '?tab=2', hash: '#c1', assign },
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: originalLocation });
});

afterAll(() => {
  delete process.env.REACT_APP_KEYCLOAK_URL;
});

describe('toSafeReturnPath', () => {
  it.each([
    ['/canvas/7?tab=2#c1', '/canvas/7?tab=2#c1'],
    ['/', '/'],
    ['/loginx', '/loginx'],
  ])('keeps the app path %s', (value, expected) => {
    expect(toSafeReturnPath(value)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['canvas'],
    ['https://evil.example/'],
    ['//evil.example/'],
    ['/\\evil.example/'],
    ['/login'],
    ['/login?x=1'],
    ['/login/callback?code=abc'],
  ])('replaces %s by /', (value) => {
    expect(toSafeReturnPath(value)).toBe('/');
  });
});

describe('AuthService.createAuthorizationUrl', () => {
  it('asks for a code with PKCE and state at the authorization endpoint', async () => {
    const url = new URL(await AuthService.createAuthorizationUrl());
    const pending = onlyPendingLogin();

    expect(`${url.origin}${url.pathname}`).toBe(`${OIDC}/auth`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'methodologist-frontend',
      response_type: 'code',
      scope: 'openid',
      redirect_uri: `${ORIGIN}/login/callback`,
      state: pending.state,
      code_challenge: await createCodeChallenge(pending.codeVerifier),
      code_challenge_method: 'S256',
    });
  });

  it('remembers state, code verifier, redirect address and return path for the callback', async () => {
    await AuthService.createAuthorizationUrl({ returnTo: '/canvas/3' });
    const [[key, pending]] = Object.entries(pendingLogins());

    expect(key).toBe(pending.state);
    expect(pending.createdAt).toBeLessThanOrEqual(Date.now());
    expect(pending.retried).toBeUndefined();
    expect(pending.state).toMatch(/^[\w-]{43}$/);
    expect(pending.codeVerifier).toMatch(/^[\w-]{43}$/);
    expect(pending.state).not.toBe(pending.codeVerifier);
    expect(pending.redirectUri).toBe(`${ORIGIN}/login/callback`);
    expect(pending.returnTo).toBe('/canvas/3');
  });

  it('does not remember a return address outside the app', async () => {
    await AuthService.createAuthorizationUrl({ returnTo: '//evil.example/' });
    expect(onlyPendingLogin().returnTo).toBe('/');
  });

  it('keeps the sign-ins of several tabs apart', async () => {
    await AuthService.createAuthorizationUrl({ returnTo: '/a' });
    await AuthService.createAuthorizationUrl({ returnTo: '/b' });
    expect(Object.values(pendingLogins()).map((pending) => pending.returnTo).sort()).toEqual(['/a', '/b']);
  });

  it('marks a sign-in started again', async () => {
    await AuthService.createAuthorizationUrl({ retry: true });
    expect(onlyPendingLogin().retried).toBe(true);
  });

  it('drops pending logins older than an hour and unreadable ones', async () => {
    const old = { state: 'old', codeVerifier: 'v', redirectUri: 'r', returnTo: '/', createdAt: Date.now() - 61 * 60 * 1000 };
    const recent = { ...old, state: 'recent', createdAt: Date.now() - 60 * 1000 };
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}old`, JSON.stringify(old));
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}recent`, JSON.stringify(recent));
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}broken`, '{not json');

    await AuthService.createAuthorizationUrl();

    const states = Object.keys(pendingLogins());
    expect(states).toHaveLength(2);
    expect(states).toContain('recent');
    expect(states).not.toContain('old');
  });

  it('adds the identity provider hint and the action', async () => {
    const url = new URL(await AuthService.createAuthorizationUrl({ idpHint: 'kit', action: 'UPDATE_PASSWORD' }));
    expect(url.searchParams.get('kc_idp_hint')).toBe('kit');
    expect(url.searchParams.get('kc_action')).toBe('UPDATE_PASSWORD');
  });

  it('opens the sign-up page for register', async () => {
    const url = new URL(await AuthService.createAuthorizationUrl({ register: true }));
    expect(`${url.origin}${url.pathname}`).toBe(`${OIDC}/registrations`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });
});

describe('AuthService.login and changePassword', () => {
  it('sends the browser to Keycloak', async () => {
    await AuthService.login({ idpHint: 'kit' });
    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.searchParams.get('kc_idp_hint')).toBe('kit');
  });

  it('asks Keycloak for a new password and returns to the current page', async () => {
    await AuthService.changePassword();
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.searchParams.get('kc_action')).toBe('UPDATE_PASSWORD');
    expect(onlyPendingLogin().returnTo).toBe('/canvas/7?tab=2#c1');
  });

  it('logs instead of throwing when the password change cannot start', async () => {
    const failure = new Error('no crypto');
    vi.spyOn(AuthService, 'changePassword').mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    startPasswordChange();
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith('Unable to open the password change:', failure));
  });
});

describe('AuthService.completeLogin', () => {
  async function startLogin(options: Parameters<typeof AuthService.createAuthorizationUrl>[0] = { returnTo: '/canvas/3' }) {
    const url = new URL(await AuthService.createAuthorizationUrl(options));
    const state = url.searchParams.get('state')!;
    return { state, codeVerifier: pendingLogins()[state].codeVerifier as string };
  }

  it('exchanges the code with the code verifier and stores the tokens', async () => {
    const { state, codeVerifier } = await startLogin();
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(tokenResponse));

    const result = await AuthService.completeLogin(`?code=the-code&state=${state}`);

    expect(globalThis.fetch).toHaveBeenCalledWith(`${OIDC}/token`, expect.objectContaining({ method: 'POST' }));
    expect(Object.fromEntries(sentForm())).toEqual({
      grant_type: 'authorization_code',
      client_id: 'methodologist-frontend',
      code: 'the-code',
      redirect_uri: `${ORIGIN}/login/callback`,
      code_verifier: codeVerifier,
    });
    expect(result).toEqual({ tokens: tokenResponse, returnTo: '/canvas/3' });
    expect(localStorage.getItem('auth.access_token')).toBe('access-token');
    expect(localStorage.getItem('auth.refresh_token')).toBe('refresh-token');
    expect(localStorage.getItem('auth.id_token')).toBe('id-token');
    expect(Number(localStorage.getItem('auth.access_expires_at'))).toBeGreaterThan(Date.now());
    expect(Number(localStorage.getItem('auth.refresh_expires_at'))).toBeGreaterThan(Date.now());
    expect(pendingLogins()).toEqual({});
  });

  it('completes the sign-in of the tab the response belongs to, with that tab\'s verifier', async () => {
    const first = await startLogin({ returnTo: '/first' });
    const second = await startLogin({ returnTo: '/second' });
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(tokenResponse));

    const result = await AuthService.completeLogin(`?code=c&state=${first.state}`);

    expect(result.returnTo).toBe('/first');
    expect(sentForm().get('code_verifier')).toBe(first.codeVerifier);
    expect(Object.keys(pendingLogins())).toEqual([second.state]);
  });

  it('drops what an earlier session left behind', async () => {
    localStorage.setItem('auth.user', JSON.stringify({ id: '1', username: 'someone-else' }));
    localStorage.setItem('auth.id_token', 'earlier-id-token');
    const { state } = await startLogin();
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse({ ...tokenResponse, id_token: undefined }));

    await AuthService.completeLogin(`?code=c&state=${state}`);

    expect(localStorage.getItem('auth.user')).toBeNull();
    expect(localStorage.getItem('auth.id_token')).toBeNull();
  });

  it('refuses a response whose state does not match, and keeps the real sign-in', async () => {
    const { state } = await startLogin();
    await expect(AuthService.completeLogin('?code=c&state=forged')).rejects.toBeInstanceOf(UnknownLoginResponseError);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(Object.keys(pendingLogins())).toEqual([state]);
  });

  it('refuses a response without state', async () => {
    await startLogin();
    await expect(AuthService.completeLogin('?code=c')).rejects.toThrow(/started in this browser/);
  });

  it('does not show error text from a response it did not ask for', async () => {
    const { state } = await startLogin();
    const promise = AuthService.completeLogin('?error=x&error_description=Call+the+helpdesk&state=forged');
    await expect(promise).rejects.toBeInstanceOf(UnknownLoginResponseError);
    await expect(promise).rejects.not.toThrow(/helpdesk/);
    expect(Object.keys(pendingLogins())).toEqual([state]);
  });

  it('refuses a stored login with missing fields', async () => {
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}s`, JSON.stringify({ state: 's', createdAt: Date.now() }));
    await expect(AuthService.completeLogin('?code=c&state=s')).rejects.toBeInstanceOf(UnknownLoginResponseError);
  });

  it('refuses an unreadable stored login', async () => {
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}s`, '{not json');
    await expect(AuthService.completeLogin('?code=c&state=s')).rejects.toBeInstanceOf(UnknownLoginResponseError);
    expect(localStorage.getItem(`${PENDING_LOGIN_PREFIX}s`)).toBeNull();
  });

  it('refuses a sign-in older than an hour', async () => {
    const pending = { state: 's', codeVerifier: 'v', redirectUri: 'r', returnTo: '/', createdAt: Date.now() - 61 * 60 * 1000 };
    localStorage.setItem(`${PENDING_LOGIN_PREFIX}s`, JSON.stringify(pending));
    await expect(AuthService.completeLogin('?code=c&state=s')).rejects.toBeInstanceOf(UnknownLoginResponseError);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('shows the error Keycloak sent back for this sign-in', async () => {
    const { state } = await startLogin();
    await expect(
      AuthService.completeLogin(`?error=access_denied&error_description=User+cancelled&state=${state}`),
    ).rejects.toThrow('User cancelled');
    expect(pendingLogins()).toEqual({});
  });

  it('shows the error code when Keycloak sends no description', async () => {
    const { state } = await startLogin();
    await expect(AuthService.completeLogin(`?error=access_denied&state=${state}`)).rejects.toThrow('access_denied');
  });

  it('reports a sign-in that another tab finished as expired, with where to return', async () => {
    const { state } = await startLogin({ returnTo: '/canvas/8' });

    const failure = await AuthService.completeLogin(
      `?error=temporarily_unavailable&error_description=authentication_expired&state=${state}`,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExpiredLoginError);
    expect(failure).toMatchObject({ returnTo: '/canvas/8', retried: false });
  });

  it('reports an expired answer to a sign-in that another tab used up as expired', async () => {
    await expect(AuthService.completeLogin(
      '?error=temporarily_unavailable&error_description=authentication_expired&state=used-by-other-tab',
    )).rejects.toMatchObject({ constructor: ExpiredLoginError, returnTo: '/', retried: false });
  });

  it('says whether the expired sign-in was already a second attempt', async () => {
    const { state } = await startLogin({ returnTo: '/', retry: true });
    await expect(AuthService.completeLogin(
      `?error=temporarily_unavailable&error_description=authentication_expired&state=${state}`,
    )).rejects.toMatchObject({ retried: true });
  });

  it('refuses a response without a code', async () => {
    const { state } = await startLogin();
    await expect(AuthService.completeLogin(`?state=${state}`)).rejects.toThrow(/no authorization code/);
  });

  it('shows the token endpoint error and stores nothing', async () => {
    const { state } = await startLogin();
    (globalThis.fetch as Mock).mockResolvedValue(
      jsonResponse({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400),
    );

    await expect(AuthService.completeLogin(`?code=c&state=${state}`)).rejects.toThrow('PKCE verification failed');
    expect(localStorage.getItem('auth.access_token')).toBeNull();
  });

  it('falls back to a generic message for an empty error body', async () => {
    const { state } = await startLogin();
    (globalThis.fetch as Mock).mockResolvedValue({ ...textResponse('', 502), text: async () => '' });

    await expect(AuthService.completeLogin(`?code=c&state=${state}`)).rejects.toThrow(/Signing in failed/);
  });

  it('only accepts the code once', async () => {
    const { state } = await startLogin();
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(tokenResponse));
    await AuthService.completeLogin(`?code=c&state=${state}`);

    await expect(AuthService.completeLogin(`?code=c&state=${state}`)).rejects.toBeInstanceOf(UnknownLoginResponseError);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('AuthService.refreshToken', () => {
  it('returns null without a refresh token', async () => {
    seedSession(300, null);
    await expect(AuthService.refreshToken()).resolves.toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('signs out when the refresh token has expired', async () => {
    seedSession(-10, -1);
    const onSignOut = vi.fn();
    globalThis.addEventListener('auth:signout', onSignOut);

    await expect(AuthService.refreshToken()).resolves.toBeNull();

    globalThis.removeEventListener('auth:signout', onSignOut);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('auth.refresh_token')).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('gets new tokens at Keycloak and keeps the ID token and user', async () => {
    seedSession(5);
    localStorage.setItem('auth.user', '{"id":"1","username":"jane"}');
    const refreshed = { ...tokenResponse, access_token: 'new-access', refresh_token: 'new-refresh', id_token: undefined };
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(refreshed));

    await expect(AuthService.refreshToken()).resolves.toEqual(refreshed);

    expect(globalThis.fetch).toHaveBeenCalledWith(`${OIDC}/token`, expect.objectContaining({ method: 'POST' }));
    expect(Object.fromEntries(sentForm())).toEqual({
      grant_type: 'refresh_token',
      client_id: 'methodologist-frontend',
      refresh_token: 'old-refresh',
    });
    expect(localStorage.getItem('auth.access_token')).toBe('new-access');
    expect(localStorage.getItem('auth.refresh_token')).toBe('new-refresh');
    expect(localStorage.getItem('auth.id_token')).toBe('old-id');
    expect(localStorage.getItem('auth.user')).toBe('{"id":"1","username":"jane"}');
  });

  it.each([400, 401])('signs out when Keycloak refuses the refresh token with %s', async (status) => {
    seedSession(5);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse({ error: 'invalid_grant' }, status));

    await expect(AuthService.refreshToken()).resolves.toBeNull();
    expect(localStorage.getItem('auth.access_token')).toBeNull();
  });

  it('keeps a session another tab renewed while an old refresh token was refused', async () => {
    seedSession(5);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis.fetch as Mock).mockImplementation(async () => {
      localStorage.setItem('auth.refresh_token', 'renewed-by-other-tab');
      return jsonResponse({ error: 'invalid_grant' }, 400);
    });

    await expect(AuthService.refreshToken()).resolves.toBeNull();
    expect(localStorage.getItem('auth.refresh_token')).toBe('renewed-by-other-tab');
  });

  it('keeps the session when Keycloak is unavailable', async () => {
    seedSession(5);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis.fetch as Mock).mockResolvedValue(textResponse('down', 503));

    await expect(AuthService.refreshToken()).resolves.toBeNull();
    expect(localStorage.getItem('auth.refresh_token')).toBe('old-refresh');
  });

  it('keeps the session when Keycloak cannot be reached', async () => {
    seedSession(5);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis.fetch as Mock).mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(AuthService.refreshToken()).resolves.toBeNull();
    expect(localStorage.getItem('auth.refresh_token')).toBe('old-refresh');
  });

  it('shares one request between concurrent callers', async () => {
    seedSession(5);
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(tokenResponse));

    const [first, second] = await Promise.all([AuthService.refreshToken(), AuthService.refreshToken()]);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    // The next call sends a new request.
    await AuthService.refreshToken();
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('does not store tokens that arrive after signing out', async () => {
    seedSession(5);
    let respond: (value: unknown) => void = () => {};
    (globalThis.fetch as Mock).mockReturnValue(new Promise((resolve) => { respond = resolve; }));

    const refresh = AuthService.refreshToken();
    AuthService.signOut();
    respond(jsonResponse(tokenResponse));

    await expect(refresh).resolves.toBeNull();
    expect(localStorage.getItem('auth.access_token')).toBeNull();
  });
});

describe('AuthService.ensureValidToken', () => {
  it('returns the access token while it is valid', async () => {
    seedSession(300);
    await expect(AuthService.ensureValidToken()).resolves.toBe('old-access');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('refreshes an access token about to expire', async () => {
    seedSession(5);
    (globalThis.fetch as Mock).mockResolvedValue(jsonResponse(tokenResponse));
    await expect(AuthService.ensureValidToken()).resolves.toBe('access-token');
  });

  it('returns the last seconds of the access token when it cannot refresh', async () => {
    seedSession(5, null);
    await expect(AuthService.ensureValidToken()).resolves.toBe('old-access');
  });

  it('signs out when both tokens have expired', async () => {
    seedSession(-10, -1);
    await expect(AuthService.ensureValidToken()).resolves.toBeNull();
    expect(localStorage.getItem('auth.access_token')).toBeNull();
  });

  it('uses the token another tab stored while its own refresh result was discarded', async () => {
    seedSession(5);
    (globalThis.fetch as Mock).mockImplementation(async () => {
      localStorage.setItem('auth.refresh_token', 'other-refresh');
      localStorage.setItem('auth.access_token', 'other-access');
      localStorage.setItem('auth.access_expires_at', String(Date.now() + 300_000));
      return jsonResponse(tokenResponse);
    });

    await expect(AuthService.ensureValidToken()).resolves.toBe('other-access');
  });

  it('returns null when the refresh fails', async () => {
    seedSession(-10);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (globalThis.fetch as Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(AuthService.ensureValidToken()).resolves.toBeNull();
  });
});

describe('AuthService.logout', () => {
  function submittedForms(submit: Mock) {
    return submit.mock.contexts.map((form) => {
      const element = form as HTMLFormElement;
      return {
        method: element.method,
        action: element.action,
        fields: Object.fromEntries(new FormData(element)),
      };
    });
  }

  it('forgets the session and POSTs the ID token to Keycloak\'s end-session endpoint', () => {
    seedSession(300);
    const onSignOut = vi.fn();
    globalThis.addEventListener('auth:signout', onSignOut);
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});

    AuthService.logout();

    globalThis.removeEventListener('auth:signout', onSignOut);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('auth.access_token')).toBeNull();
    expect(localStorage.getItem('auth.id_token')).toBeNull();
    expect(submittedForms(submit)).toEqual([{
      method: 'post',
      action: `${OIDC}/logout`,
      fields: {
        client_id: 'methodologist-frontend',
        post_logout_redirect_uri: `${ORIGIN}/login`,
        id_token_hint: 'old-id',
      },
    }]);
    expect(assign).not.toHaveBeenCalled();
  });

  it('signs out at Keycloak without an ID token', () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    AuthService.logout();
    expect(submittedForms(submit)[0].fields).not.toHaveProperty('id_token_hint');
  });
});

describe('AuthService session state', () => {
  it('removes every session key on signOut, but not sign-ins under way', async () => {
    seedSession(300);
    localStorage.setItem('auth.user', '{}');
    localStorage.setItem('unrelated', 'kept');
    await AuthService.createAuthorizationUrl();

    AuthService.signOut();

    expect(Object.keys(localStorage).filter((key) => key.startsWith('auth.') && !key.startsWith(PENDING_LOGIN_PREFIX)))
      .toEqual([]);
    expect(Object.keys(pendingLogins())).toHaveLength(1);
    expect(localStorage.getItem('unrelated')).toBe('kept');
  });

  it.each([
    ['a valid access token', 300, 1800, true],
    ['only a valid refresh token', -10, 1800, true],
    ['both tokens expired', -10, -1, false],
  ])('is authenticated with %s: %s', (_label, access, refresh, expected) => {
    seedSession(access, refresh);
    expect(AuthService.isAuthenticated()).toBe(expected);
  });

  it('gives the access token only while authenticated', () => {
    expect(AuthService.getAccessToken()).toBeNull();
    seedSession(300);
    expect(AuthService.getAccessToken()).toBe('old-access');
  });

  it('stores and reads the current user', () => {
    AuthService.setCurrentUser({ id: '1', username: 'jane' });
    expect(AuthService.getCurrentUser()).toEqual({ id: '1', username: 'jane' });
  });

  it('returns null for a malformed current user', () => {
    localStorage.setItem('auth.user', '{not json');
    expect(AuthService.getCurrentUser()).toBeNull();
  });
});
