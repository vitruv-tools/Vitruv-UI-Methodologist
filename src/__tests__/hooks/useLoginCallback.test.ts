import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { useLoginCallback } from '../../hooks/useLoginCallback';

const mockNavigate = vi.fn();
const mockCompleteLogin = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ completeLogin: mockCompleteLogin }),
}));

const originalLocation = globalThis.location;

function setSearch(search: string) {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: originalLocation.origin, search, pathname: '/login/callback' },
  });
}

describe('useLoginCallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'location', { configurable: true, value: originalLocation });
  });

  it('finishes signing in and continues at the return path', async () => {
    setSearch('?code=abc&state=xyz');
    mockCompleteLogin.mockResolvedValue({ user: { id: '1', username: 'jane' }, returnTo: '/canvas/4' });

    const { result } = renderHook(() => useLoginCallback());

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/canvas/4', { replace: true }));
    expect(mockCompleteLogin).toHaveBeenCalledWith('?code=abc&state=xyz');
    expect(result.current.error).toBeNull();
  });

  it('takes the code and state out of the address bar', async () => {
    setSearch('?code=abc&state=xyz');
    mockCompleteLogin.mockResolvedValue({ user: { id: '1', username: 'jane' }, returnTo: '/' });
    const replaceState = vi.spyOn(globalThis.history, 'replaceState');

    renderHook(() => useLoginCallback());

    expect(replaceState).toHaveBeenCalledWith(globalThis.history.state, '', '/login/callback');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
  });

  it('stays put while the browser goes back to Keycloak', async () => {
    setSearch('?error=temporarily_unavailable&error_description=authentication_expired&state=xyz');
    mockCompleteLogin.mockResolvedValue(null);

    const { result } = renderHook(() => useLoginCallback());

    await waitFor(() => expect(mockCompleteLogin).toHaveBeenCalled());
    await Promise.resolve();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('shows the error and stays on the page when signing in fails', async () => {
    setSearch('?code=abc&state=forged');
    mockCompleteLogin.mockRejectedValue(new Error('This sign-in response does not belong to this tab.'));

    const { result } = renderHook(() => useLoginCallback());

    await waitFor(() => expect(result.current.error).toBe('This sign-in response does not belong to this tab.'));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows a generic message for errors without a message', async () => {
    setSearch('?code=abc&state=xyz');
    mockCompleteLogin.mockRejectedValue('nope');

    const { result } = renderHook(() => useLoginCallback());

    await waitFor(() => expect(result.current.error).toBe('Signing in failed. Please try again.'));
  });

  it('exchanges the code only once under StrictMode', async () => {
    setSearch('?code=abc&state=xyz');
    mockCompleteLogin.mockResolvedValue({ user: { id: '1', username: 'jane' }, returnTo: '/' });

    renderHook(() => useLoginCallback(), { wrapper: React.StrictMode });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockCompleteLogin).toHaveBeenCalledTimes(1);
  });
});
