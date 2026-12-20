import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { KEYCLOAK_IDP } from '../../config/keycloak';
import { LoginOptions, toSafeReturnPath } from '../../services/auth';
import { AuthLayout, AuthErrorBanner } from './AuthLayout';
import { KitLogoIcon } from './KitLogoIcon';

interface LoginLocationState {
  /** The protected page the user was sent here from. */
  from?: { pathname?: string; search?: string; hash?: string };
}

function getReturnPath(state: unknown): string {
  const from = (state as LoginLocationState | null)?.from;
  if (!from?.pathname) return '/';
  return toSafeReturnPath(`${from.pathname}${from.search ?? ''}${from.hash ?? ''}`);
}

/**
 * The sign-in page. Signing in, signing up and resetting a password happen on Keycloak's pages;
 * this page only sends the browser there.
 */
export function LoginPage() {
  const { login, isAuthenticated, isLoading: isCheckingSession } = useAuth();
  const location = useLocation();
  const returnTo = getReturnPath(location.state);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Coming Back from Keycloak can restore this page as it was left, buttons disabled included.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsRedirecting(false);
    };
    globalThis.addEventListener('pageshow', onPageShow);
    return () => globalThis.removeEventListener('pageshow', onPageShow);
  }, []);

  if (!isCheckingSession && isAuthenticated) {
    return <Navigate to={returnTo} replace />;
  }

  const goToKeycloak = async (options: LoginOptions) => {
    setError(null);
    setIsRedirecting(true);
    try {
      await login({ ...options, returnTo });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open the sign-in page. Please try again.');
      setIsRedirecting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="mock-auth-header">
        <h1>Welcome Back</h1>
        <p>Log in to your Vitruv account</p>
      </div>

      <AuthErrorBanner message={error} />

      <button
        type="button"
        className="mock-action-button"
        onClick={() => void goToKeycloak({})}
        disabled={isRedirecting}
      >
        {isRedirecting ? 'Opening sign-in...' : 'Sign In'}
      </button>

      <div className="mock-auth-divider">
        <span>or</span>
      </div>

      <button
        type="button"
        className="mock-action-button mock-fast-login-button"
        onClick={() => void goToKeycloak({ idpHint: KEYCLOAK_IDP.KIT })}
        disabled={isRedirecting}
      >
        <KitLogoIcon className="mock-fast-login-icon" />
        <span className="mock-fast-login-label">Log in with KIT account</span>
      </button>

      <div className="mock-auth-footer">
        <p>
          Don't have an account yet?{' '}
          <button
            type="button"
            className="mock-signup-link"
            onClick={() => void goToKeycloak({ register: true })}
            disabled={isRedirecting}
          >
            Sign Up
          </button>
        </p>
      </div>
    </AuthLayout>
  );
}
