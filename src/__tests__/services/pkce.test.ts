import { base64UrlEncode, createCodeChallenge, createRandomString } from '../../services/pkce';

describe('pkce', () => {
  it('computes the S256 challenge of RFC 7636, appendix B', async () => {
    await expect(createCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('creates 43 URL-safe characters from 32 random bytes', () => {
    const value = createRandomString();
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('creates a different value each time', () => {
    expect(createRandomString()).not.toBe(createRandomString());
  });

  it('encodes base64url without padding', () => {
    expect(base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('-__-');
    expect(base64UrlEncode(new Uint8Array([1]))).toBe('AQ');
  });

  it('refuses to run without Web Crypto, e.g. on plain HTTP', () => {
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) },
    });
    try {
      expect(() => createRandomString()).toThrow(/secure connection/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: originalCrypto });
    }
  });
});
