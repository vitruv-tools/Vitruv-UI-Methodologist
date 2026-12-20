import React from 'react';
import { Link } from 'react-router-dom';
import { useLoginCallback } from '../../hooks/useLoginCallback';
import './Auth.css';

/**
 * The page Keycloak sends the browser back to after signing in (/login/callback?code=...).
 */
export function LoginCallback() {
  const { error } = useLoginCallback();

  if (error) {
    return (
      <div className="auth-container" style={{ backgroundColor: '#f0f0f0' }}>
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <div className="auth-header">
            <h1>Sign-in Failed</h1>
            <p>We could not complete signing in.</p>
          </div>
          <div className="error-message" style={{ marginBottom: '20px' }}>
            <span className="error-icon">⚠️</span>
            {error}
          </div>
          <Link to="/login" className="auth-button primary" style={{ textDecoration: 'none' }}>
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        fontSize: '18px',
        color: '#666',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <div className="spinner" style={{ width: 40, height: 40, borderWidth: 3 }} />
      <div>Signing in...</div>
    </div>
  );
}
