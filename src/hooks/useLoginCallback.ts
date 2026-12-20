import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

/**
 * Finishes signing in when Keycloak sends the browser back to /login/callback?code=...&state=...,
 * then continues at the page the user started from.
 *
 * The authorization code is single-use, so the exchange runs once even though React.StrictMode
 * runs effects twice in development: the ref survives StrictMode's second run.
 */
export function useLoginCallback(): { error: string | null } {
  const navigate = useNavigate();
  const { completeLogin } = useAuth();
  const startedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const search = globalThis.location.search;
    // Take the code and state out of the address bar and the history right away.
    globalThis.history.replaceState(globalThis.history.state, '', globalThis.location.pathname);

    completeLogin(search)
      .then((result) => {
        // Without a result the browser is on its way back to Keycloak.
        if (result) navigate(result.returnTo, { replace: true });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Signing in failed. Please try again.';
        console.error('[Login] Callback handling failed:', message);
        setError(message);
      });
  }, [completeLogin, navigate]);

  return { error };
}
