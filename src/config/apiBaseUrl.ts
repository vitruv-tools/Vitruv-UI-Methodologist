/** Value of `REACT_APP_API_BASE_URL` that stands for the host that served the page. */
export const SAME_ORIGIN = 'same-origin';

/**
 * Turns the value of `REACT_APP_API_BASE_URL` into the base URL of the backend API.
 *
 * `same-origin` means the backend is the host that served the page, for example a backend that serves
 * the built frontend itself, or a host that embeds it. The base URL is then the page's origin, so one
 * build works under any host name and port. Any other value is returned unchanged.
 */
export function resolveApiBaseUrl(value: string, origin?: string): string {
  if (value !== SAME_ORIGIN) {
    return value;
  }
  return origin ?? globalThis.location.origin;
}
