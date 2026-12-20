import type { Mocked } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { REFRESH_BEFORE_EXPIRY_MS, REFRESH_CHECK_INTERVAL_MS, useTokenRefresh } from '../../hooks/useTokenRefresh';
import { AuthService, AuthResponse } from '../../services/auth';

// Mock AuthService
vi.mock('../../services/auth', () => ({
    AuthService: {
        isAuthenticated: vi.fn(),
        refreshToken: vi.fn(),
        ensureValidToken: vi.fn(),
    },
}));

const mockAuthService = AuthService as Mocked<typeof AuthService>;

const mockAuthResponse: AuthResponse = {
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
    expires_in: 3600,
    refresh_expires_in: 7200,
    token_type: 'Bearer',
    session_state: 'session-123',
    scope: 'openid',
    'not-before-policy': 0,
};

const setTokenExpiry = (msFromNow: number) => {
    localStorage.setItem('auth.access_expires_at', String(Date.now() + msFromNow));
    localStorage.setItem('auth.refresh_token', 'refresh-token');
};

describe('useTokenRefresh', () => {

    beforeEach(() => {
        vi.useFakeTimers();
        localStorage.clear();
        vi.clearAllMocks();
        mockAuthService.refreshToken.mockResolvedValue(mockAuthResponse);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('background refresh', () => {
        it('does nothing without a session', () => {
            renderHook(() => useTokenRefresh());
            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS * 3);

            expect(mockAuthService.refreshToken).not.toHaveBeenCalled();
        });

        it('does nothing without a refresh token', () => {
            localStorage.setItem('auth.access_expires_at', String(Date.now() + 1000));

            renderHook(() => useTokenRefresh());

            expect(mockAuthService.refreshToken).not.toHaveBeenCalled();
        });

        it('refreshes right away when the access token is about to expire', () => {
            setTokenExpiry(REFRESH_BEFORE_EXPIRY_MS - 1000);

            renderHook(() => useTokenRefresh());

            expect(mockAuthService.refreshToken).toHaveBeenCalledTimes(1);
        });

        it('does not refresh a token with enough time left', () => {
            setTokenExpiry(4 * 60 * 1000);

            renderHook(() => useTokenRefresh());
            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS);

            expect(mockAuthService.refreshToken).not.toHaveBeenCalled();
        });

        it('refreshes once the token gets close to its expiry', () => {
            setTokenExpiry(REFRESH_BEFORE_EXPIRY_MS + REFRESH_CHECK_INTERVAL_MS / 2);

            renderHook(() => useTokenRefresh());
            expect(mockAuthService.refreshToken).not.toHaveBeenCalled();

            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS);
            expect(mockAuthService.refreshToken).toHaveBeenCalledTimes(1);
        });

        it('starts refreshing for a session that begins after mounting', () => {
            renderHook(() => useTokenRefresh());
            setTokenExpiry(REFRESH_BEFORE_EXPIRY_MS - 1000);

            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS);

            expect(mockAuthService.refreshToken).toHaveBeenCalledTimes(1);
        });

        it('logs a failed background refresh and keeps checking', async () => {
            const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
            mockAuthService.refreshToken.mockRejectedValueOnce(new Error('boom'));
            setTokenExpiry(REFRESH_BEFORE_EXPIRY_MS - 1000);

            renderHook(() => useTokenRefresh());
            await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith('Automatic token refresh failed:', expect.any(Error)));

            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS);
            expect(mockAuthService.refreshToken).toHaveBeenCalledTimes(2);
        });

        it('stops checking on unmount', () => {
            const { unmount } = renderHook(() => useTokenRefresh());
            unmount();
            setTokenExpiry(REFRESH_BEFORE_EXPIRY_MS - 1000);

            vi.advanceTimersByTime(REFRESH_CHECK_INTERVAL_MS * 2);

            expect(mockAuthService.refreshToken).not.toHaveBeenCalled();
        });
    });

    describe('refreshToken', () => {
        it('should call AuthService.refreshToken', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.refreshToken.mockResolvedValue(mockAuthResponse);

            const { result } = renderHook(() => useTokenRefresh());

            await act(async () => {
                await result.current.refreshToken();
            });

            expect(mockAuthService.refreshToken).toHaveBeenCalledTimes(1);
        });

        it('should return the AuthResponse on success', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.refreshToken.mockResolvedValue(mockAuthResponse);

            const { result } = renderHook(() => useTokenRefresh());

            let response: AuthResponse | null = null;
            await act(async () => {
                response = await result.current.refreshToken();
            });

            expect(response).toEqual(mockAuthResponse);
        });

        it('should throw if AuthService.refreshToken fails', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.refreshToken.mockRejectedValue(new Error('Failed'));

            const { result } = renderHook(() => useTokenRefresh());

            await expect(
                act(async () => { await result.current.refreshToken(); })
            ).rejects.toThrow('Failed');
        });
    });

    describe('getValidToken', () => {
        it('should call AuthService.ensureValidToken', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.ensureValidToken.mockResolvedValue('valid-token');

            const { result } = renderHook(() => useTokenRefresh());

            await act(async () => {
                await result.current.getValidToken();
            });

            expect(mockAuthService.ensureValidToken).toHaveBeenCalledTimes(1);
        });

        it('should return the token string on success', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.ensureValidToken.mockResolvedValue('valid-token');

            const { result } = renderHook(() => useTokenRefresh());

            let token: string | null = null;
            await act(async () => {
                token = await result.current.getValidToken();
            });

            expect(token).toBe('valid-token');
        });

        it('should return null if no valid token exists', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.ensureValidToken.mockResolvedValue(null);

            const { result } = renderHook(() => useTokenRefresh());

            let token: string | null = 'initial';
            await act(async () => {
                token = await result.current.getValidToken();
            });

            expect(token).toBeNull();
        });

        it('should throw if AuthService.ensureValidToken fails', async () => {
            mockAuthService.isAuthenticated.mockReturnValue(false);
            mockAuthService.ensureValidToken.mockRejectedValue(new Error('No valid token'));

            const { result } = renderHook(() => useTokenRefresh());

            await expect(
                act(async () => { await result.current.getValidToken(); })
            ).rejects.toThrow('No valid token');
        });
    });

});