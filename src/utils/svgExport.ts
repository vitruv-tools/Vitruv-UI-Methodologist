/** Saving an SVG drawn by the app as a file of its own, as SVG or PNG. */

/** Marks elements that are only for working with the drawing, e.g. click areas. They are not exported. */
export const NOT_EXPORTED = { 'data-export': 'skip' } as const;

/** `var(--name, #fallback)`, the way drawings that can be exported write their theme colours. */
const THEME_COLOR = /var\(\s*--[\w-]+\s*,\s*(#[0-9a-f]{3,8})\s*\)/gi;
const APP_ONLY_ATTRIBUTES = ['role', 'tabindex', 'aria-label', 'data-testid', 'style', 'class'];
const PNG_SCALE = 2;
/** Longest side of a canvas that all common browsers can draw. */
const MAX_CANVAS_SIDE = 16_000;

/**
 * The drawing as the text of an SVG file. Theme colours become their fallbacks, which are those of
 * the light theme: a file doesn't know the app's variables, and documents are usually white.
 */
export function svgFileContent(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll('[data-export="skip"]').forEach(element => element.remove());
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    APP_ONLY_ATTRIBUTES.forEach(name => element.removeAttribute(name));
  }
  return new XMLSerializer().serializeToString(copy).replace(THEME_COLOR, '$1');
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The drawing could not be read as an image.'));
    image.src = url;
  });
}

/** Draws an SVG file of the given size as PNG, in twice its size so that it stays sharp in print. */
export async function svgToPng(content: string, size: { width: number; height: number }): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([content], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await loadImage(url);
    const scale = Math.min(PNG_SCALE, MAX_CANVAS_SIDE / Math.max(size.width, size.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser cannot draw images.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>(resolve => { canvas.toBlob(resolve, 'image/png'); });
    if (!png) throw new Error('The drawing is too large for a PNG file.');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}
