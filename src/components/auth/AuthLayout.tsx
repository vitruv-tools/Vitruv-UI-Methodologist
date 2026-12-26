import React from 'react';
import { ThemeToggle } from '../ui/ThemeToggle';

// ── Shared styles ─────────────────────────────────────────────────────────────
// The sign-in page's CSS.
const AUTH_STYLES = `
  .unified-auth-container {
    position: relative;
    display: flex;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
    min-height: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    background-color: #f7f9fa;
  }

  .auth-bg-video {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    z-index: 1;
    pointer-events: none;
    filter: blur(2px);
    transform: scale(1.05);
    transform-origin: bottom center;
  }

  .auth-left-image-area {
    position: relative;
    z-index: 2;
    flex: 0 0 50%;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding: 40px 0;
    box-sizing: border-box;
    overflow: visible;
  }

  .auth-floating-img {
    width: 100%;
    height: 100%;
    max-height: 90vh;
    object-fit: contain;
    object-position: left center;
    transform: scale(2.0);
    transform-origin: left center;
  }

  .auth-right-form-area {
    position: relative;
    z-index: 2;
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 32px 40px;
    box-sizing: border-box;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  @media (max-width: 950px) {
    .auth-left-image-area { display: none; }
    .auth-right-form-area { flex: 0 0 100%; }
  }

  .mock-auth-card {
    position: relative;
    background: #ffffff;
    width: 100%;
    max-width: 460px;
    border-radius: 16px;
    padding: 35px 35px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.06);
    text-align: center;
    box-sizing: border-box;
    margin: auto 0;
    flex-shrink: 0;
  }

  .mock-logo-container {
    margin-bottom: 20px;
    display: flex;
    justify-content: center;
  }

  .fallback-logo {
    font-size: 32px;
    font-weight: 900;
    color: #1f9f92;
    letter-spacing: -1.5px;
  }

  .mock-auth-header h1 {
    font-size: 28px;
    color: #09182e;
    margin: 0 0 6px 0;
    font-weight: 700;
  }

  .mock-auth-header p {
    font-size: 14px;
    color: #64748b;
    margin: 0 0 24px 0;
  }

  .mock-action-button {
    width: 100%;
    min-height: 48px;
    padding: 12px 16px;
    border: none;
    border-radius: 4px;
    background: #00876c;
    color: #ffffff;
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 0.2s, opacity 0.2s;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: 8px;
  }

  .mock-action-button:hover:not(:disabled) {
    background: #00755d;
  }

  .mock-action-button:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }

  .mock-auth-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 18px 0 14px;
    color: #94a3b8;
    font-size: 13px;
    font-weight: 600;
    text-transform: lowercase;
  }

  .mock-auth-divider::before,
  .mock-auth-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: #e2e8f0;
  }

  .mock-fast-login-button {
    display: flex;
    align-items: center;
    padding: 13px 16px;
    position: relative;
  }

  .mock-fast-login-icon {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    display: block;
    object-fit: contain;
  }

  .mock-fast-login-label {
    flex: 1;
    text-align: center;
    padding-right: 24px;
    line-height: 1.2;
    letter-spacing: 0.01em;
  }

  .mock-auth-footer {
    margin-top: 20px;
    font-size: 14px;
    color: #475569;
    text-align: center;
  }

  .mock-signup-link {
    background: none;
    border: none;
    color: #0f172a;
    font-weight: 700;
    cursor: pointer;
    padding: 0;
  }

  .auth-theme-toggle {
    position: absolute;
    top: 12px;
    right: 12px;
    z-index: 2;
    background: var(--v-surface-muted);
    border: 1px solid var(--v-border);
    border-radius: 10px;
    padding: 2px;
  }

  [data-theme="dark"] .mock-auth-card {
    background: rgba(15, 23, 42, 0.88);
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
    color: #f1f5f9;
  }
  [data-theme="dark"] .mock-auth-header h1 { color: #f8fafc; }
  [data-theme="dark"] .mock-auth-header p,
  [data-theme="dark"] .mock-auth-footer { color: #94a3b8; }
  [data-theme="dark"] .mock-signup-link { color: #e2e8f0; }
  [data-theme="dark"] .mock-auth-divider::before,
  [data-theme="dark"] .mock-auth-divider::after { background: #334155; }
  [data-theme="dark"] .auth-theme-toggle {
    background: var(--v-chrome-hover);
    border-color: var(--v-border);
  }
`;

// ── AuthErrorBanner ────────────────────────────────────────────────────────────

interface AuthErrorBannerProps {
  message: string | null;
}

export const AuthErrorBanner: React.FC<AuthErrorBannerProps> = ({ message }) => {
  if (!message) return null;
  return (
    <div style={{
      backgroundColor: '#fef2f2', color: '#991b1b',
      padding: '12px', borderRadius: 'var(--v-radius-control)', marginBottom: '16px',
      fontSize: '14px', whiteSpace: 'pre-line', lineHeight: '1.5',
    }}>
      ⚠️ {message}
    </div>
  );
};

// ── AuthLayout ─────────────────────────────────────────────────────────────────

interface AuthLayoutProps {
  /** Content rendered inside the card, after the logo. */
  children: React.ReactNode;
}

/**
 * Page shell for the sign-in page.
 * Renders the background video, the decorative left-side image, and the white
 * card on the right. The logo is included so callers only need to provide their
 * header, buttons and footer.
 */
export function AuthLayout({ children }: Readonly<AuthLayoutProps>) {
  return (
    <div className="unified-auth-container">
      <style>{AUTH_STYLES}</style>

      {/* Background video */}
      <video className="auth-bg-video" autoPlay loop muted playsInline>
        <source src={`${process.env.PUBLIC_URL}/assets/signInBackground.mp4`} type="video/mp4" />
      </video>

      {/* Left decorative image */}
      <div className="auth-left-image-area">
        <img
          src={`${process.env.PUBLIC_URL}/assets/loginside.png`}
          alt="Vitruvius Graphics"
          className="auth-floating-img"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      </div>

      {/* Right form card */}
      <div className="auth-right-form-area">
        <div className="mock-auth-card">
          <div className="auth-theme-toggle">
            <ThemeToggle />
          </div>

          {/* Logo */}
          <div className="mock-logo-container">
            <img
              src={`${process.env.PUBLIC_URL}/assets/vitruvius1.png`}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                const container = e.currentTarget.parentElement;
                if (container && !container.querySelector('.fallback-logo')) {
                  const fallback = document.createElement('div');
                  fallback.className = 'fallback-logo';
                  fallback.innerText = 'VITRUVIUS';
                  container.appendChild(fallback);
                }
              }}
              style={{ height: '100px', objectFit: 'contain' }}
            />
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
