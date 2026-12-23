/**
 * Embedded mode: the canvas runs inside a host application (an iframe, or a desktop application's web view) that
 * has its own header with project selection, user and theme switch. Off by default; the web app is unchanged.
 *
 * Switched on by `?embedded=1` in the URL or by `REACT_APP_EMBEDDED=true` at build time. Further options, only
 * read while embedded:
 * - `hideLogo=1` / `REACT_APP_EMBEDDED_HIDE_LOGO=true`: no Vitruvius logo (the "back to overview" button),
 * - `hideMinimap=1` / `REACT_APP_EMBEDDED_HIDE_MINIMAP=true`: no minimap,
 * - `theme=light|dark`: the theme to start with (see `theme.ts`),
 * - `readOnlyLabel=…`: the text of the view-only badge.
 *
 * The settings from the URL are kept in sessionStorage, so navigating or reloading inside the app keeps them.
 */

export interface EmbeddedMode {
  enabled: boolean;
  hideLogo: boolean;
  hideMinimap: boolean;
  theme?: 'light' | 'dark';
  readOnlyLabel?: string;
}

/** The build-time switches; `process.env` in the app. */
export interface EmbeddedModeEnv {
  REACT_APP_EMBEDDED?: string;
  REACT_APP_EMBEDDED_HIDE_LOGO?: string;
  REACT_APP_EMBEDDED_HIDE_MINIMAP?: string;
}

export const EMBEDDED_MODE_STORAGE_KEY = 'vitruv.embeddedMode';

const READ_ONLY_LABEL_MAX = 80;

const OFF: EmbeddedMode = { enabled: false, hideLogo: false, hideMinimap: false };

function isOn(value: string | null | undefined): boolean {
  return value === '1' || value === 'true';
}

/** The embedded-mode settings from a query string and the build-time switches. */
export function parseEmbeddedMode(search: string, env: EmbeddedModeEnv = {}): EmbeddedMode {
  const params = new URLSearchParams(search);
  if (!isOn(env.REACT_APP_EMBEDDED) && !isOn(params.get('embedded'))) return OFF;
  const theme = params.get('theme');
  const readOnlyLabel = params.get('readOnlyLabel')?.trim().slice(0, READ_ONLY_LABEL_MAX);
  return {
    enabled: true,
    hideLogo: isOn(env.REACT_APP_EMBEDDED_HIDE_LOGO) || isOn(params.get('hideLogo')),
    hideMinimap: isOn(env.REACT_APP_EMBEDDED_HIDE_MINIMAP) || isOn(params.get('hideMinimap')),
    theme: theme === 'light' || theme === 'dark' ? theme : undefined,
    readOnlyLabel: readOnlyLabel || undefined,
  };
}

function readStored(): EmbeddedMode | null {
  try {
    const stored = sessionStorage.getItem(EMBEDDED_MODE_STORAGE_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as Partial<EmbeddedMode>;
    return parsed.enabled === true ? { ...OFF, ...parsed } : null;
  } catch {
    return null;
  }
}

function store(mode: EmbeddedMode): void {
  try {
    sessionStorage.setItem(EMBEDDED_MODE_STORAGE_KEY, JSON.stringify(mode));
  } catch {
    // private mode / unavailable storage: the mode then lasts until the next reload
  }
}

let current: EmbeddedMode | undefined;

/** The embedded-mode settings of this page, read once. */
export function getEmbeddedMode(): EmbeddedMode {
  if (current) return current;
  const fromUrl = parseEmbeddedMode(globalThis.location?.search ?? '', process.env as EmbeddedModeEnv);
  if (fromUrl.enabled) {
    store(fromUrl);
    current = fromUrl;
  } else {
    current = readStored() ?? OFF;
  }
  return current;
}

/** Forgets the settings read so far, so the next `getEmbeddedMode` reads them again. For tests. */
export function resetEmbeddedMode(): void {
  current = undefined;
  try {
    sessionStorage.removeItem(EMBEDDED_MODE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
