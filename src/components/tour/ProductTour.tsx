import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MODAL_Z_INDEX } from '../ui/modalUtils';
import { projectTourSteps, type TourStep } from './tourSteps';
import { placeTourCard, tourCursorPoint, tourSpotlightRect, type TourPoint, type TourSize } from './tourPosition';
import { findVisibleTourTarget, isTypingTarget, readViewport } from './tourDom';
import { useProductTour } from './useProductTour';
import { useTourTarget } from './useTourTarget';
import {
  TOUR_CARD_WIDTH,
  TOUR_CSS,
  TOUR_FONT,
  TourCard,
  TourCursor,
  TourReplayButton,
  TourSpotlight,
} from './TourParts';

/** Above the canvas chrome, below dialogs: the tour hides itself while a dialog is open anyway. */
const TOUR_Z_INDEX = MODAL_Z_INDEX - 10;
const DEFAULT_CARD_HEIGHT = 170;
/** Lets the click on a highlighted control finish before the tour moves on. */
const ADVANCE_AFTER_CLICK_MS = 150;

function useViewportSize(active: boolean): TourSize {
  const [viewport, setViewport] = useState<TourSize>(readViewport);
  useEffect(() => {
    if (!active) return;
    const onResize = () => setViewport(readViewport());
    onResize();
    globalThis.addEventListener('resize', onResize);
    return () => globalThis.removeEventListener('resize', onResize);
  }, [active]);
  return viewport;
}

/**
 * Escape ends the tour anywhere. The arrow keys only work while the card has the focus,
 * so that they don't clash with moving things on the canvas.
 */
function useTourKeyboard(
  enabled: boolean,
  cardRef: React.RefObject<HTMLElement | null>,
  actions: { next: () => void; back: () => void; finish: () => void },
): void {
  const { next, back, finish } = actions;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isTypingTarget(event.target)) {
        event.preventDefault();
        finish();
        return;
      }
      if (!cardRef.current?.contains(document.activeElement)) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        next();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        back();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled, cardRef, next, back, finish]);
}

/** Clicking the highlighted control does what it always does, and moves the tour on. */
function useAdvanceOnTargetClick(step: TourStep | null, next: () => void): void {
  useEffect(() => {
    if (!step?.advanceOnTargetClick) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (event: MouseEvent) => {
      const element = findVisibleTourTarget(step.targets);
      if (element && event.target instanceof Node && element.contains(event.target)) {
        timer = globalThis.setTimeout(next, ADVANCE_AFTER_CLICK_MS);
      }
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      globalThis.clearTimeout(timer);
    };
  }, [step, next]);
}

export interface ProductTourProps {
  /** View-only users get a shorter tour without the editing steps. */
  readOnly: boolean;
  /** Start the tour on its own once this is true, if the user has not seen it yet. */
  autoStart: boolean;
  /** Hide the tour without ending it, e.g. while a full-screen overlay covers the canvas. */
  suspended?: boolean;
  showReplayButton?: boolean;
  startDelayMs?: number;
}

/**
 * A short guided tour of the project page. An animated cursor moves from control to control,
 * a spotlight highlights it, and a small card explains it. The tour never blocks the page:
 * clicking a highlighted control works as usual and can move the tour on.
 */
export function ProductTour({
  readOnly,
  autoStart,
  suspended = false,
  showReplayButton = true,
  startDelayMs,
}: Readonly<ProductTourProps>) {
  const steps = useMemo(() => projectTourSteps(readOnly), [readOnly]);
  const { active, step, index, start, next, back, finish, skipMissing } = useProductTour({
    steps,
    autoStart: autoStart && !suspended,
    startDelayMs,
  });
  const { targetRect, lastTargetRect, resolved, blocked } = useTourTarget(step, suspended, skipMissing);
  const viewport = useViewportSize(active);
  const [cardHeight, setCardHeight] = useState(DEFAULT_CARD_HEIGHT);
  const cardRef = useRef<HTMLDialogElement>(null);
  const primaryButtonRef = useRef<HTMLButtonElement>(null);

  const visible = active && resolved && !blocked;

  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight;
    if (height) setCardHeight(height);
  }, [step, visible]);

  // Put the keyboard on the card, so Enter and Space go to "Next".
  useEffect(() => {
    if (visible) primaryButtonRef.current?.focus({ preventScroll: true });
  }, [visible, index]);

  useTourKeyboard(active && !blocked, cardRef, { next, back, finish });
  useAdvanceOnTargetClick(step, next);

  if (!active || !step) {
    return showReplayButton && !suspended ? <TourReplayButton onClick={start} /> : null;
  }

  const cardPosition = placeTourCard(
    targetRect,
    step.placement,
    { width: TOUR_CARD_WIDTH, height: cardHeight },
    viewport,
  );
  const viewportCenter: TourPoint = { top: viewport.height / 2, left: viewport.width / 2 };
  const cursorPoint = lastTargetRect ? tourCursorPoint(lastTargetRect) : viewportCenter;

  return createPortal(
    <div
      data-testid="product-tour"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: TOUR_Z_INDEX,
        pointerEvents: 'none',
        visibility: blocked ? 'hidden' : 'visible',
        fontFamily: TOUR_FONT,
      }}
    >
      <style>{TOUR_CSS}</style>
      <TourSpotlight rect={tourSpotlightRect(targetRect, viewport)} hasTarget={targetRect !== null} visible={visible} />
      <TourCursor point={cursorPoint} visible={visible && targetRect !== null} stepKey={step.id} />
      <TourCard
        steps={steps}
        index={index}
        position={cardPosition}
        visible={visible}
        showReplayHint={showReplayButton}
        cardRef={cardRef}
        primaryButtonRef={primaryButtonRef}
        onNext={next}
        onBack={back}
        onSkip={finish}
      />
    </div>,
    document.body,
  );
}
