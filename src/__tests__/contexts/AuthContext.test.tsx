import type { Mock } from 'vitest';
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../../contexts/AuthContext';
import { AuthService, ExpiredLoginError, UnknownLoginResponseError } from '../../services/auth';
import { apiService } from '../../services/api';

// ── mocks ─────────────────────────────────────────────────────────────────────

global.btoa = (str: string) => Buffer.from(str, 'binary').toString('base64');
global.atob = (str: string) => Buffer.from(str, 'base64').toString('binary');

vi.mock('../../services/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/auth')>()),
  AuthService: {
    isAuthenticated:  vi.fn(),
    getCurrentUser:   vi.fn(),
    setCurrentUser:   vi.fn(),
    getAccessToken:   vi.fn(),
    login:            vi.fn(),
    completeLogin:    vi.fn(),
    signOut:          vi.fn(),
    logout:           vi.fn(),
    refreshToken:     vi.fn(),
  },
}));

vi.mock('../../services/api', () => ({
  apiService: {
    getUserInfo: vi.fn(),
  },
}));

vi.mock('../../hooks/useTokenRefresh', () => ({
  useTokenRefresh: () => ({ refreshToken: vi.fn().mockResolvedValue(null) }),
}));

// ── helpers ───────────────────────────────────────────────────────────────────

const createJwt = (payload: object): string => {
  const h = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const p = btoa(JSON.stringify(payload)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${h}.${p}.sig`;
};

const TestConsumer: React.FC = () => {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div>loading</div>;
  return <div data-testid="user">{user?.username ?? 'none'}</div>;
};

const setup = () => render(<AuthProvider><TestConsumer /></AuthProvider>);

// ── tests ─────────────────────────────────────────────────────────────────────

describe('AuthContext – initial load', () => {
  afterEach(() => vi.clearAllMocks());

  it('resolves to "none" when not authenticated', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(false);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    setup();
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('none'));
  });

  it('sets user from localStorage cache when present', async () => {
    const cachedUser = { id: '1', username: 'cached_user', email: 'c@kit.edu', givenName: 'C', familyName: 'U', emailVerified: true };
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(cachedUser);
    setup();
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('cached_user'));
  });

  it('fetches from API when no cache is present', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    (AuthService.getAccessToken as Mock).mockReturnValue(null);
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 42, email: 'api@kit.edu', firstName: 'Api', lastName: 'User', verified: true },
      message: null,
    });
    setup();
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('api'));
  });

  it('uses preferred_username from JWT when fetching from API', async () => {
    const token = createJwt({ preferred_username: 'jwtuser', email: 'jwt@kit.edu' });
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    (AuthService.getAccessToken as Mock).mockReturnValue(token);
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 7, email: 'jwt@kit.edu', firstName: 'Jwt', lastName: 'User', verified: true },
      message: null,
    });
    setup();
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('jwtuser'));
  });

  it('sets user to none when not authenticated', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(false);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    setup();
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('none'));
  });
});

describe('AuthContext – refreshCurrentUser', () => {
  afterEach(() => vi.clearAllMocks());

  it('updates user state after refresh', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    (AuthService.getAccessToken as Mock).mockReturnValue(null);
    (AuthService.setCurrentUser as Mock).mockImplementation(() => {});
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 5, email: 'refresh@kit.edu', firstName: 'Re', lastName: 'Fresh', verified: true },
      message: null,
    });

    const RefreshConsumer: React.FC = () => {
      const { user, refreshCurrentUser } = useAuth();
      return (
        <div>
          <div data-testid="user">{user?.username ?? 'none'}</div>
          <button onClick={refreshCurrentUser}>refresh</button>
        </div>
      );
    };

    render(<AuthProvider><RefreshConsumer /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('refresh'));

    // simulate name change on backend
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 5, email: 'refresh@kit.edu', firstName: 'Updated', lastName: 'Name', verified: true },
      message: null,
    });
    await act(async () => { screen.getByRole('button', { name: 'refresh' }).click(); });
    await waitFor(() => expect(AuthService.setCurrentUser).toHaveBeenCalled());
  });
});

describe('AuthContext – login', () => {
  afterEach(() => vi.resetAllMocks());

  it('hands the options to AuthService.login', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(false);
    (AuthService.login as Mock).mockResolvedValue(undefined);
    let login!: ReturnType<typeof useAuth>['login'];
    const Probe: React.FC = () => {
      login = useAuth().login;
      return null;
    };
    render(<AuthProvider><Probe /></AuthProvider>);

    await act(async () => { await login({ idpHint: 'kit', returnTo: '/canvas/1' }); });

    expect(AuthService.login).toHaveBeenCalledWith({ idpHint: 'kit', returnTo: '/canvas/1' });
  });
});

describe('AuthContext – completeLogin', () => {
  let completeLogin: ReturnType<typeof useAuth>['completeLogin'];

  const CallbackConsumer: React.FC = () => {
    const auth = useAuth();
    completeLogin = auth.completeLogin;
    return <div data-testid="user">{auth.user?.username ?? 'none'}</div>;
  };

  beforeEach(() => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(false);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    (AuthService.completeLogin as Mock).mockResolvedValue({ tokens: {}, returnTo: '/canvas/9' });
  });

  afterEach(() => vi.resetAllMocks());

  it('loads the user from the backend and returns where to continue', async () => {
    (AuthService.getAccessToken as Mock).mockReturnValue(createJwt({ preferred_username: 'jane' }));
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 7, email: 'jane@kit.edu', firstName: 'Jane', lastName: 'Doe', verified: true },
      message: null,
    });
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    let result!: Awaited<ReturnType<typeof completeLogin>>;
    await act(async () => { result = await completeLogin('?code=c&state=s'); });

    expect(AuthService.completeLogin).toHaveBeenCalledWith('?code=c&state=s');
    expect(result?.returnTo).toBe('/canvas/9');
    expect(result?.user).toEqual(expect.objectContaining({ id: '7', username: 'jane', email: 'jane@kit.edu' }));
    expect(AuthService.setCurrentUser).toHaveBeenCalledWith(result?.user);
    expect(screen.getByTestId('user').textContent).toBe('jane');
  });

  it('takes the user from the token when the backend fails', async () => {
    (AuthService.getAccessToken as Mock).mockReturnValue(
      createJwt({ preferred_username: 'kit-user', email: 'k@kit.edu', given_name: 'K', family_name: 'U' }),
    );
    (apiService.getUserInfo as Mock).mockRejectedValue(new Error('backend down'));
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    let result!: Awaited<ReturnType<typeof completeLogin>>;
    await act(async () => { result = await completeLogin('?code=c&state=s'); });

    expect(result?.user).toEqual(expect.objectContaining({ username: 'kit-user', email: 'k@kit.edu', name: 'K U' }));
  });

  it('signs out again when there is no usable token', async () => {
    (AuthService.getAccessToken as Mock).mockReturnValue(null);
    (apiService.getUserInfo as Mock).mockRejectedValue(new Error('401'));
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    await act(async () => {
      await expect(completeLogin('?code=c&state=s')).rejects.toThrow(/no usable access token/);
    });
    expect(AuthService.signOut).toHaveBeenCalled();
    expect(screen.getByTestId('user').textContent).toBe('none');
  });

  it('continues the session the browser has when the response was used already', async () => {
    const cachedUser = { id: '3', username: 'signed-in', emailVerified: true };
    (AuthService.completeLogin as Mock).mockRejectedValue(new UnknownLoginResponseError('used'));
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(cachedUser);

    let result!: Awaited<ReturnType<typeof completeLogin>>;
    await act(async () => { result = await completeLogin('?code=c&state=old'); });

    expect(result).toEqual({ user: cachedUser, returnTo: '/' });
    expect(screen.getByTestId('user').textContent).toBe('signed-in');
    expect(AuthService.login).not.toHaveBeenCalled();
  });

  it('continues at the return path when another tab finished the sign-in', async () => {
    (AuthService.completeLogin as Mock).mockRejectedValue(new ExpiredLoginError('/canvas/2', false));
    (AuthService.getAccessToken as Mock).mockReturnValue(createJwt({ preferred_username: 'other-tab' }));
    (apiService.getUserInfo as Mock).mockRejectedValue(new Error('backend down'));
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);

    let result!: Awaited<ReturnType<typeof completeLogin>>;
    await act(async () => { result = await completeLogin('?error=temporarily_unavailable&state=s'); });

    expect(result).toEqual({ user: expect.objectContaining({ username: 'other-tab' }), returnTo: '/canvas/2' });
  });

  it('signs in again once when Keycloak expired the sign-in and there is no session', async () => {
    (AuthService.completeLogin as Mock).mockRejectedValue(new ExpiredLoginError('/canvas/2', false));
    (AuthService.login as Mock).mockResolvedValue(undefined);
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    let result: Awaited<ReturnType<typeof completeLogin>> | undefined;
    await act(async () => { result = await completeLogin('?error=temporarily_unavailable&state=s'); });

    expect(result).toBeNull();
    expect(AuthService.login).toHaveBeenCalledWith({ returnTo: '/canvas/2', retry: true });
  });

  it('gives up when the second attempt expires too', async () => {
    const failure = new ExpiredLoginError('/', true);
    (AuthService.completeLogin as Mock).mockRejectedValue(failure);
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    await act(async () => {
      await expect(completeLogin('?error=temporarily_unavailable&state=s')).rejects.toBe(failure);
    });
    expect(AuthService.login).not.toHaveBeenCalled();
  });

  it('shows an unknown response as an error without a session', async () => {
    const failure = new UnknownLoginResponseError('forged');
    (AuthService.completeLogin as Mock).mockRejectedValue(failure);
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    await act(async () => {
      await expect(completeLogin('?code=c&state=forged')).rejects.toBe(failure);
    });
  });

  it('takes the username from the e-mail address when the token has none', async () => {
    (AuthService.getAccessToken as Mock).mockReturnValue(createJwt({ email_verified: false }));
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 8, email: 'nick@kit.edu', firstName: 'N', lastName: 'K', verified: true },
      message: null,
    });
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    let result!: Awaited<ReturnType<typeof completeLogin>>;
    await act(async () => { result = await completeLogin('?code=c&state=s'); });

    expect(result?.user).toEqual(expect.objectContaining({ username: 'nick', emailVerified: false }));
  });

  it('passes on errors of the code exchange', async () => {
    const failure = new Error('state mismatch');
    (AuthService.completeLogin as Mock).mockRejectedValue(failure);
    render(<AuthProvider><CallbackConsumer /></AuthProvider>);

    await act(async () => {
      await expect(completeLogin('?code=c&state=x')).rejects.toBe(failure);
    });
    expect(apiService.getUserInfo).not.toHaveBeenCalled();
  });
});

describe('AuthContext – signOut', () => {
  afterEach(() => vi.clearAllMocks());

  it('clears the user and signs out at Keycloak', async () => {
    const cachedUser = { id: '1', username: 'u', email: 'u@kit.edu', givenName: 'U', familyName: 'U', emailVerified: true };
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(cachedUser);

    const SignOutConsumer: React.FC = () => {
      const { user, signOut } = useAuth();
      return (
        <div>
          <div data-testid="user">{user?.username ?? 'none'}</div>
          <button onClick={signOut}>logout</button>
        </div>
      );
    };

    render(<AuthProvider><SignOutConsumer /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('u'));
    await act(async () => { screen.getByText('logout').click(); });
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('none'));
    expect(AuthService.logout).toHaveBeenCalledTimes(1);
  });
});

describe('AuthContext – e-mail verification', () => {
  afterEach(() => vi.clearAllMocks());

  it('takes emailVerified from the token, not from the backend\'s old flag', async () => {
    (AuthService.isAuthenticated as Mock).mockReturnValue(true);
    (AuthService.getCurrentUser as Mock).mockReturnValue(null);
    (AuthService.getAccessToken as Mock).mockReturnValue(createJwt({ email_verified: true }));
    (apiService.getUserInfo as Mock).mockResolvedValue({
      data: { id: 1, email: 'v@kit.edu', firstName: 'V', lastName: 'U', verified: false },
      message: null,
    });
    const Probe: React.FC = () => {
      const { user } = useAuth();
      return <div data-testid="verified">{String(user?.emailVerified)}</div>;
    };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('verified').textContent).toBe('true'));
  });
});
