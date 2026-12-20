import { useEffect } from 'react';
import { AuthService } from '../services/auth';

/** Refresh when the access token has less than this left (Keycloak's default lifespan is 5 min). */
export const REFRESH_BEFORE_EXPIRY_MS = 60 * 1000;
export const REFRESH_CHECK_INTERVAL_MS = 30 * 1000;

function refreshIfExpiringSoon(): void {
  const accessExpiresAt = Number.parseInt(localStorage.getItem('auth.access_expires_at') ?? '', 10);
  if (!Number.isFinite(accessExpiresAt) || !localStorage.getItem('auth.refresh_token')) {
    return;
  }
  if (accessExpiresAt - Date.now() < REFRESH_BEFORE_EXPIRY_MS) {
    AuthService.refreshToken().catch((error) => {
      // A background operation: callers that need a token refresh again on demand.
      console.error('Automatic token refresh failed:', error);
    });
  }
}

/**
 * Keeps the access token fresh while the app is open, also after signing in without a reload,
 * so that synchronous readers (WebSockets) get a valid token.
 */
export function useTokenRefresh() {
  useEffect(() => {
    refreshIfExpiringSoon();
    const interval = setInterval(refreshIfExpiringSoon, REFRESH_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  // Function to manually refresh token
  const refreshToken = async () => {
    try {
      return await AuthService.refreshToken();
    } catch (error) {
      console.error('Manual token refresh failed:', error);
      throw error;
    }
  };

  // Function to get a valid token (refreshes if needed)
  const getValidToken = async () => {
    try {
      return await AuthService.ensureValidToken();
    } catch (error) {
      console.error('Failed to get valid token:', error);
      throw error;
    }
  };

  return {
    refreshToken,
    getValidToken,
  };
}
