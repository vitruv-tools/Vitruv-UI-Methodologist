import { isAnyModalOpen } from '../ui/modalUtils';
import type { TourRect, TourSize } from './tourPosition';

/** Edges of the window that toolbars cover; a revealed target should be clear of them. */
const TOUR_SAFE_AREA = { left: 90, top: 70, right: 16, bottom: 16 };

export function readViewport(): TourSize {
  return { width: globalThis.innerWidth, height: globalThis.innerHeight };
}

export function toTourRect(rect: DOMRect): TourRect {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

function isDrawn(rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

/** Whether any part of the rect is inside the window. */
export function isOnScreen(rect: DOMRect): boolean {
  const { width, height } = readViewport();
  return rect.right > 0 && rect.bottom > 0 && rect.left < width && rect.top < height;
}

/** Whether all of the rect is in the free part of the window, clear of the toolbars at the edges. */
export function isInTourSafeArea(rect: DOMRect): boolean {
  const { width, height } = readViewport();
  return (
    rect.left >= TOUR_SAFE_AREA.left &&
    rect.top >= TOUR_SAFE_AREA.top &&
    rect.right <= width - TOUR_SAFE_AREA.right &&
    rect.bottom <= height - TOUR_SAFE_AREA.bottom
  );
}

function drawnMatches(selector: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(selector))
    .filter(element => isDrawn(element.getBoundingClientRect()));
}

/** The first element matching one of the selectors that is drawn inside the window. */
export function findVisibleTourTarget(selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const match = drawnMatches(selector).find(element => isOnScreen(element.getBoundingClientRect()));
    if (match) return match;
  }
  return null;
}

/**
 * The last drawn element matching the first selector that matches anything, wherever it is.
 * On the canvas that is the model added last, which may still be outside the window.
 */
export function findNewestTourTarget(selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const newest = drawnMatches(selector).at(-1);
    if (newest) return newest;
  }
  return null;
}

/** Whether a dialog, or something else marked with `data-tour-blocker`, covers the page. */
export function isTourBlocked(): boolean {
  return isAnyModalOpen() || document.querySelector('[data-tour-blocker]') !== null;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Asks the canvas to pan to a canvas node, given its React Flow wrapper element (`data-id`). */
export function requestTourReveal(element: HTMLElement): void {
  const nodeId = element.dataset.id;
  if (!nodeId) return;
  globalThis.dispatchEvent(new CustomEvent('vitruv.revealEcoreNode', { detail: { nodeId } }));
}
