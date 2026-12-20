import { config } from './environment';

/** Identity providers in the realm that the sign-in page can skip straight to. */
export const KEYCLOAK_IDP = {
  KIT: 'kit',
  FELS: 'fels',
} as const;

export type KeycloakIdp = (typeof KEYCLOAK_IDP)[keyof typeof KEYCLOAK_IDP];

export const LOGIN_PATH = '/login';

/** Frontend route that receives the authorization code from Keycloak. */
export const LOGIN_CALLBACK_PATH = '/login/callback';

const DEFAULT_REALM = 'methodologist';
const DEFAULT_CLIENT_ID = 'methodologist-frontend';

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Keycloak's public URL including its path, without a trailing slash, e.g.
 * `https://mwa.sdq.kastel.kit.edu/auth` or `http://localhost:7668`.
 *
 * REACT_APP_KEYCLOAK_URL sets it. Without it, it is REACT_APP_KEYCLOAK_BASE_URL (or the API
 * base URL) plus `/auth`, the address the KIT login used so far.
 */
export function getKeycloakUrl(): string {
  const configured = process.env.REACT_APP_KEYCLOAK_URL?.trim();
  if (configured) {
    return withoutTrailingSlash(configured);
  }
  const base = process.env.REACT_APP_KEYCLOAK_BASE_URL?.trim() || config.apiBaseUrl;
  return `${withoutTrailingSlash(base)}/auth`;
}

export function getKeycloakRealm(): string {
  return process.env.REACT_APP_KEYCLOAK_REALM?.trim() || DEFAULT_REALM;
}

/** The realm's public client with PKCE for this frontend. */
export function getKeycloakClientId(): string {
  return process.env.REACT_APP_KEYCLOAK_CLIENT_ID?.trim() || DEFAULT_CLIENT_ID;
}

function getOpenIdConnectUrl(endpoint: string): string {
  const realm = encodeURIComponent(getKeycloakRealm());
  return `${getKeycloakUrl()}/realms/${realm}/protocol/openid-connect/${endpoint}`;
}

export function getAuthorizationEndpoint(): string {
  return getOpenIdConnectUrl('auth');
}

/** Same parameters as the authorization endpoint, but opens the sign-up page. */
export function getRegistrationEndpoint(): string {
  return getOpenIdConnectUrl('registrations');
}

export function getTokenEndpoint(): string {
  return getOpenIdConnectUrl('token');
}

export function getEndSessionEndpoint(): string {
  return getOpenIdConnectUrl('logout');
}

/** Where Keycloak sends the browser back to with the authorization code. */
export function getLoginRedirectUri(): string {
  return `${globalThis.location.origin}${LOGIN_CALLBACK_PATH}`;
}

/** Where Keycloak sends the browser after signing out. */
export function getPostLogoutRedirectUri(): string {
  return `${globalThis.location.origin}${LOGIN_PATH}`;
}
