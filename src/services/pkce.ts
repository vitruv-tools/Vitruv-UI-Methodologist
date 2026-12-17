/**
 * Helpers for the authorization code flow with PKCE (RFC 7636): random values for the code
 * verifier and `state`, and the S256 code challenge.
 */

function getCrypto(): Crypto {
  const crypto = globalThis.crypto;
  if (!crypto?.getRandomValues || !crypto.subtle) {
    throw new Error(
      'Signing in needs a secure connection. Open this page over HTTPS or on localhost.',
    );
  }
  return crypto;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** A random URL-safe string; 32 bytes give the 43 characters RFC 7636 asks for at least. */
export function createRandomString(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  getCrypto().getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** BASE64URL(SHA-256(code verifier)), the `S256` code challenge. */
export async function createCodeChallenge(codeVerifier: string): Promise<string> {
  const digest = await getCrypto().subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  return base64UrlEncode(new Uint8Array(digest));
}
