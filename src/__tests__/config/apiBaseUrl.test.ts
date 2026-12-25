import { resolveApiBaseUrl } from '../../config/apiBaseUrl';

describe('resolveApiBaseUrl', () => {
  it.each(['http://localhost:9811', 'https://mwa.sdq.kastel.kit.edu'])('keeps the URL %j', (value) => {
    expect(resolveApiBaseUrl(value)).toBe(value);
  });

  it('uses the given origin for same-origin', () => {
    expect(resolveApiBaseUrl('same-origin', 'https://example.org:8443')).toBe('https://example.org:8443');
  });

  it('uses the origin of the page for same-origin', () => {
    expect(resolveApiBaseUrl('same-origin')).toBe(globalThis.location.origin);
  });
});
