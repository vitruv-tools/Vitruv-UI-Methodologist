import type { TourPlacement } from './tourSteps';

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourSize {
  width: number;
  height: number;
}

export interface TourPoint {
  top: number;
  left: number;
}

/** Space between the highlighted control and the tip card. */
export const TOUR_CARD_GAP = 18;
/** Smallest distance the tip card keeps from the window edge. */
export const TOUR_VIEWPORT_MARGIN = 12;
/** Padding of the spotlight around the highlighted control. */
export const TOUR_SPOTLIGHT_PADDING = 6;

const OPPOSITE: Record<TourPlacement, TourPlacement> = {
  right: 'left',
  left: 'right',
  bottom: 'top',
  top: 'bottom',
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** Where the card goes for each placement, before it is kept inside the window. */
const PLACEMENTS: Record<TourPlacement, (target: TourRect, card: TourSize) => TourPoint> = {
  right: (target, card) => ({ top: centeredTop(target, card), left: target.left + target.width + TOUR_CARD_GAP }),
  left: (target, card) => ({ top: centeredTop(target, card), left: target.left - card.width - TOUR_CARD_GAP }),
  bottom: (target, card) => ({ top: target.top + target.height + TOUR_CARD_GAP, left: centeredLeft(target, card) }),
  top: (target, card) => ({ top: target.top - card.height - TOUR_CARD_GAP, left: centeredLeft(target, card) }),
};

function centeredTop(target: TourRect, card: TourSize): number {
  return target.top + target.height / 2 - card.height / 2;
}

function centeredLeft(target: TourRect, card: TourSize): number {
  return target.left + target.width / 2 - card.width / 2;
}

function positionFor(target: TourRect, placement: TourPlacement, card: TourSize): TourPoint {
  return PLACEMENTS[placement](target, card);
}

function fitsInViewport(point: TourPoint, card: TourSize, viewport: TourSize): boolean {
  return (
    point.left >= TOUR_VIEWPORT_MARGIN &&
    point.top >= TOUR_VIEWPORT_MARGIN &&
    point.left + card.width <= viewport.width - TOUR_VIEWPORT_MARGIN &&
    point.top + card.height <= viewport.height - TOUR_VIEWPORT_MARGIN
  );
}

/**
 * Where the tip card goes: on the preferred side of the target, on the opposite side when it
 * does not fit there, and in the middle of the window when there is no target. The result is
 * always kept inside the window.
 */
export function placeTourCard(
  target: TourRect | null,
  placement: TourPlacement,
  card: TourSize,
  viewport: TourSize,
): TourPoint {
  let point: TourPoint;
  if (target) {
    point = positionFor(target, placement, card);
    if (!fitsInViewport(point, card, viewport)) {
      const flipped = positionFor(target, OPPOSITE[placement], card);
      if (fitsInViewport(flipped, card, viewport)) point = flipped;
    }
  } else {
    point = {
      top: (viewport.height - card.height) / 2,
      left: (viewport.width - card.width) / 2,
    };
  }
  return {
    top: clamp(point.top, TOUR_VIEWPORT_MARGIN, viewport.height - card.height - TOUR_VIEWPORT_MARGIN),
    left: clamp(point.left, TOUR_VIEWPORT_MARGIN, viewport.width - card.width - TOUR_VIEWPORT_MARGIN),
  };
}

/** Where the tip of the tour cursor rests on a target: a little below and right of its center. */
export function tourCursorPoint(target: TourRect): TourPoint {
  return {
    top: target.top + target.height * 0.6,
    left: target.left + target.width * 0.58,
  };
}

/** The spotlight hole around a target, or a zero-size hole in the middle of the window. */
export function tourSpotlightRect(target: TourRect | null, viewport: TourSize): TourRect {
  if (!target) {
    return { top: viewport.height / 2, left: viewport.width / 2, width: 0, height: 0 };
  }
  return {
    top: target.top - TOUR_SPOTLIGHT_PADDING,
    left: target.left - TOUR_SPOTLIGHT_PADDING,
    width: target.width + TOUR_SPOTLIGHT_PADDING * 2,
    height: target.height + TOUR_SPOTLIGHT_PADDING * 2,
  };
}

export function sameTourRect(a: TourRect | null, b: TourRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}
