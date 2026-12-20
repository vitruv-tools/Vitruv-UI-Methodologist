import {
  getAuthorizationEndpoint,
  getEndSessionEndpoint,
  getKeycloakClientId,
  getKeycloakRealm,
  getKeycloakUrl,
  getLoginRedirectUri,
  getPostLogoutRedirectUri,
  getRegistrationEndpoint,
  getTokenEndpoint,
  LOGIN_CALLBACK_PATH,
  LOGIN_PATH,
} from '../../config/keycloak';

const KEYCLOAK_ENV = [
  'REACT_APP_KEYCLOAK_URL',
  'REACT_APP_KEYCLOAK_BASE_URL',
  'REACT_APP_KEYCLOAK_REALM',
  'REACT_APP_KEYCLOAK_CLIENT_ID',
] as const;

describe('keycloak config', () => {
  beforeEach(() => {
    for (const name of KEYCLOAK_ENV) {
      delete process.env[name];
    }
  });

  afterAll(() => {
    for (const name of KEYCLOAK_ENV) {
      delete process.env[name];
    }
  });

  describe('getKeycloakUrl', () => {
    it('takes REACT_APP_KEYCLOAK_URL as it is, without a trailing slash', () => {
      process.env.REACT_APP_KEYCLOAK_URL = 'http://localhost:7668/';
      expect(getKeycloakUrl()).toBe('http://localhost:7668');
    });

    it('keeps a path in REACT_APP_KEYCLOAK_URL', () => {
      process.env.REACT_APP_KEYCLOAK_URL = 'https://example.org/sso';
      expect(getKeycloakUrl()).toBe('https://example.org/sso');
    });

    it('falls back to REACT_APP_KEYCLOAK_BASE_URL plus /auth', () => {
      process.env.REACT_APP_KEYCLOAK_BASE_URL = 'https://keycloak.example.org/';
      expect(getKeycloakUrl()).toBe('https://keycloak.example.org/auth');
    });

    it('falls back to the API base URL plus /auth', () => {
      expect(getKeycloakUrl()).toBe(`${process.env.REACT_APP_API_BASE_URL}/auth`);
    });

    it('ignores a blank REACT_APP_KEYCLOAK_URL', () => {
      process.env.REACT_APP_KEYCLOAK_URL = '   ';
      process.env.REACT_APP_KEYCLOAK_BASE_URL = 'https://keycloak.example.org';
      expect(getKeycloakUrl()).toBe('https://keycloak.example.org/auth');
    });
  });

  it('uses the methodologist realm and the methodologist-frontend client by default', () => {
    expect(getKeycloakRealm()).toBe('methodologist');
    expect(getKeycloakClientId()).toBe('methodologist-frontend');
  });

  it('takes realm and client from the environment', () => {
    process.env.REACT_APP_KEYCLOAK_REALM = 'other-realm';
    process.env.REACT_APP_KEYCLOAK_CLIENT_ID = 'other-client';
    expect(getKeycloakRealm()).toBe('other-realm');
    expect(getKeycloakClientId()).toBe('other-client');
  });

  it('builds the OpenID Connect endpoints under the realm', () => {
    process.env.REACT_APP_KEYCLOAK_URL = 'https://example.org/auth';
    const base = 'https://example.org/auth/realms/methodologist/protocol/openid-connect';
    expect(getAuthorizationEndpoint()).toBe(`${base}/auth`);
    expect(getRegistrationEndpoint()).toBe(`${base}/registrations`);
    expect(getTokenEndpoint()).toBe(`${base}/token`);
    expect(getEndSessionEndpoint()).toBe(`${base}/logout`);
  });

  it('encodes the realm name in the endpoints', () => {
    process.env.REACT_APP_KEYCLOAK_URL = 'https://example.org';
    process.env.REACT_APP_KEYCLOAK_REALM = 'a/b';
    expect(getTokenEndpoint()).toBe('https://example.org/realms/a%2Fb/protocol/openid-connect/token');
  });

  it('derives the redirect addresses from the current origin', () => {
    expect(getLoginRedirectUri()).toBe(`${globalThis.location.origin}${LOGIN_CALLBACK_PATH}`);
    expect(getPostLogoutRedirectUri()).toBe(`${globalThis.location.origin}${LOGIN_PATH}`);
  });

  it.each([
    ['https://mwa.sdq.kastel.kit.edu'],
    ['https://[2001:7c0:2313:1:f816:3eff:fe18:4ccf]'],
  ])('uses the origin %s for the redirect addresses', (origin) => {
    const originalLocation = globalThis.location;
    Object.defineProperty(globalThis, 'location', { configurable: true, value: { origin } });
    try {
      expect(getLoginRedirectUri()).toBe(`${origin}/login/callback`);
      expect(getPostLogoutRedirectUri()).toBe(`${origin}/login`);
    } finally {
      Object.defineProperty(globalThis, 'location', { configurable: true, value: originalLocation });
    }
  });
});
