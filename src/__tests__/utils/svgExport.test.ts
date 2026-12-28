import { svgFileContent, svgToPng } from '../../utils/svgExport';

function drawing(inner: string): SVGSVGElement {
  const host = document.createElement('div');
  host.innerHTML = `<svg width="10" height="20" data-testid="drawing" style="display: block">${inner}</svg>`;
  return host.firstElementChild as SVGSVGElement;
}

describe('svgFileContent', () => {
  it('replaces theme colours by their light values', () => {
    const content = svgFileContent(drawing('<rect fill="var(--v-surface, #ffffff)" stroke="#049484"/>'));
    expect(content).toContain('fill="#ffffff"');
    expect(content).toContain('stroke="#049484"');
    expect(content).not.toContain('var(');
  });

  it('leaves out what is only for working with the drawing, without changing the drawing', () => {
    const svg = drawing(
      '<g role="button" tabindex="0" aria-label="open"><path data-export="skip" d="M 0,0"/><text>A &amp; B</text></g>',
    );
    const content = svgFileContent(svg);

    expect(content).toContain('A &amp; B');
    expect(content).not.toMatch(/skip|role|tabindex|aria-label|data-testid|style/);
    expect(svg.querySelector('path')).not.toBeNull();
    expect(svg.querySelector('g')).toHaveAttribute('role', 'button');
  });

  it('is an SVG file of the same size that can be read on its own', () => {
    const parsed = new DOMParser().parseFromString(svgFileContent(drawing('<title>x</title>')), 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(parsed.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(parsed.documentElement.getAttribute('width')).toBe('10');
    expect(parsed.documentElement.getAttribute('height')).toBe('20');
  });
});

describe('svgToPng', () => {
  const drawImage = vi.fn();
  const revokeObjectURL = vi.fn();
  let canvas: { width: number; height: number; getContext: () => unknown; toBlob: (done: (blob: Blob | null) => void) => void };
  let png: Blob | null;
  let imageLoads: boolean;

  beforeEach(() => {
    drawImage.mockClear();
    revokeObjectURL.mockClear();
    png = new Blob(['png'], { type: 'image/png' });
    imageLoads = true;
    canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: done => done(png) };
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (
      tag === 'canvas' ? canvas : createElement(tag)
    )) as typeof document.createElement);
    vi.stubGlobal('Image', class {
      onload?: () => void;
      onerror?: () => void;
      set src(_url: string) {
        queueMicrotask(() => (imageLoads ? this.onload?.() : this.onerror?.()));
      }
    });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:drawing', revokeObjectURL }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws the file in twice its size', async () => {
    await expect(svgToPng('<svg/>', { width: 300, height: 200 })).resolves.toBe(png);
    expect(canvas).toMatchObject({ width: 600, height: 400 });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 600, 400);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:drawing');
  });

  it('draws very long drawings smaller, since browsers limit the size of a canvas', async () => {
    await svgToPng('<svg/>', { width: 1000, height: 20_000 });
    expect(canvas).toMatchObject({ width: 800, height: 16_000 });
  });

  it('fails if the file cannot be read or drawn, and releases it', async () => {
    imageLoads = false;
    await expect(svgToPng('<svg/>', { width: 1, height: 1 })).rejects.toThrow('could not be read');
    imageLoads = true;
    png = null;
    await expect(svgToPng('<svg/>', { width: 1, height: 1 })).rejects.toThrow('too large');
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
