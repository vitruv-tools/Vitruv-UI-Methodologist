import {
  EMBEDDED_MODE_STORAGE_KEY,
  getEmbeddedMode,
  parseEmbeddedMode,
  resetEmbeddedMode,
} from '../../config/embeddedMode';

describe('parseEmbeddedMode', () => {
  it('is off without the query parameter and the build flag', () => {
    expect(parseEmbeddedMode('?theme=dark&hideLogo=1')).toEqual({
      enabled: false,
      hideLogo: false,
      hideMinimap: false,
    });
  });

  it('is on with ?embedded=1 or ?embedded=true', () => {
    expect(parseEmbeddedMode('?embedded=1').enabled).toBe(true);
    expect(parseEmbeddedMode('?embedded=true').enabled).toBe(true);
    expect(parseEmbeddedMode('?embedded=0').enabled).toBe(false);
  });

  it('is on with REACT_APP_EMBEDDED=true at build time', () => {
    expect(parseEmbeddedMode('', { REACT_APP_EMBEDDED: 'true' }).enabled).toBe(true);
  });

  it('reads the options from the query and the build flags', () => {
    expect(parseEmbeddedMode('?embedded=1&hideLogo=1&theme=dark&readOnlyLabel=%20Served%20read-only%20'))
      .toEqual({
        enabled: true,
        hideLogo: true,
        hideMinimap: false,
        theme: 'dark',
        readOnlyLabel: 'Served read-only',
      });
    expect(parseEmbeddedMode('', { REACT_APP_EMBEDDED: 'true', REACT_APP_EMBEDDED_HIDE_MINIMAP: 'true' }).hideMinimap)
      .toBe(true);
  });

  it('ignores an unknown theme, an empty label and cuts a long one', () => {
    const mode = parseEmbeddedMode(`?embedded=1&theme=blue&readOnlyLabel=${'x'.repeat(200)}`);
    expect(mode.theme).toBeUndefined();
    expect(mode.readOnlyLabel).toHaveLength(80);
    expect(parseEmbeddedMode('?embedded=1&readOnlyLabel=%20').readOnlyLabel).toBeUndefined();
  });
});

describe('getEmbeddedMode', () => {
  afterEach(() => {
    globalThis.history.replaceState({}, '', '/');
    resetEmbeddedMode();
  });

  it('reads the page URL once and keeps the mode for the session', () => {
    globalThis.history.replaceState({}, '', '/canvas/1?embedded=1&hideMinimap=1');
    resetEmbeddedMode();

    expect(getEmbeddedMode()).toMatchObject({ enabled: true, hideMinimap: true });
    expect(sessionStorage.getItem(EMBEDDED_MODE_STORAGE_KEY)).not.toBeNull();

    // In-app navigation drops the query; a reload then still finds the mode in sessionStorage.
    globalThis.history.replaceState({}, '', '/canvas/2');
    expect(getEmbeddedMode().enabled).toBe(true);
    const stored = sessionStorage.getItem(EMBEDDED_MODE_STORAGE_KEY);
    resetEmbeddedMode();
    sessionStorage.setItem(EMBEDDED_MODE_STORAGE_KEY, stored!);
    expect(getEmbeddedMode()).toMatchObject({ enabled: true, hideMinimap: true });
  });

  it('is off for a normal page', () => {
    resetEmbeddedMode();
    expect(getEmbeddedMode().enabled).toBe(false);
    expect(sessionStorage.getItem(EMBEDDED_MODE_STORAGE_KEY)).toBeNull();
  });
});
