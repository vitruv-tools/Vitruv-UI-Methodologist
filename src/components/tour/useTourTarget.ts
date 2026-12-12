import { useEffect, useEffectEvent, useState } from 'react';
import { sameTourRect, type TourRect } from './tourPosition';
import type { TourStep } from './tourSteps';
import {
  findNewestTourTarget,
  findVisibleTourTarget,
  isInTourSafeArea,
  isOnScreen,
  isTourBlocked,
  requestTourReveal,
  toTourRect,
} from './tourDom';

/** How long a step waits for its control to appear before it is skipped. */
export const MISSING_TARGET_GRACE_MS = 500;
/** How long the tour waits for the canvas to pan a target into view. */
export const REVEAL_WAIT_MS = 1200;

/** What the tour does on one animation frame. */
export type TargetFrame =
  /** Point at the element, or show the card in the middle of the window when it is null. */
  | { kind: 'show'; element: HTMLElement | null }
  /** Hide the card while the canvas pans to the target. */
  | { kind: 'pending' }
  /** Keep showing what is shown now. */
  | { kind: 'hold' }
  /** The target is gone: move on to another step. */
  | { kind: 'skip' };

/** What the search for a step's target remembers from one frame to the next. */
export interface TargetSearch {
  /** When the target was last seen. */
  missingSince: number;
  /** The element the canvas was last asked to pan to, and when. */
  revealed: { element: HTMLElement; at: number } | null;
}

const HOLD: TargetFrame = { kind: 'hold' };
const PENDING: TargetFrame = { kind: 'pending' };
const SKIP: TargetFrame = { kind: 'skip' };
const SHOW_CENTERED: TargetFrame = { kind: 'show', element: null };

function missingTargetFrame(step: TourStep, search: TargetSearch, now: number, blocked: boolean): TargetFrame {
  if (step.centerWhenMissing) return SHOW_CENTERED;
  if (blocked) {
    // A dialog may cover the control; wait until it closes before deciding it is gone.
    search.missingSince = now;
    return HOLD;
  }
  return now - search.missingSince > MISSING_TARGET_GRACE_MS ? SKIP : HOLD;
}

function revealTargetFrame(element: HTMLElement, search: TargetSearch, now: number, blocked: boolean): TargetFrame {
  const rect = element.getBoundingClientRect();
  if (isInTourSafeArea(rect)) return { kind: 'show', element };
  // Pan only once the user can see the canvas move.
  if (blocked) return HOLD;
  if (search.revealed?.element !== element) {
    search.revealed = { element, at: now };
    requestTourReveal(element);
    return PENDING;
  }
  if (now - search.revealed.at < REVEAL_WAIT_MS) return PENDING;
  // The canvas didn't bring it fully into view: point at what can be seen of it.
  return { kind: 'show', element: isOnScreen(rect) ? element : null };
}

/** Decides, for one frame, where the tour points. Updates `search` for the next frame. */
export function locateTourTarget(step: TourStep, search: TargetSearch, now: number, blocked: boolean): TargetFrame {
  const element = step.revealTarget
    ? findNewestTourTarget(step.targets)
    : findVisibleTourTarget(step.targets);
  if (!element) return missingTargetFrame(step, search, now, blocked);
  search.missingSince = now;
  return step.revealTarget
    ? revealTargetFrame(element, search, now, blocked)
    : { kind: 'show', element };
}

export interface TourTargetState {
  /** Where the current step's control is, or null to show the card in the middle. */
  targetRect: TourRect | null;
  /** The last control the tour pointed at, where the cursor rests between steps. */
  lastTargetRect: TourRect | null;
  /** True once the current step knows where to point. */
  resolved: boolean;
  /** True while a dialog covers the page or the tour is suspended. */
  blocked: boolean;
}

/**
 * Follows the current step's control on every frame, so the spotlight stays on it while the
 * window resizes or the canvas moves. Calls `onMissing` when the control does not show up.
 */
export function useTourTarget(step: TourStep | null, suspended: boolean, onMissing: () => void): TourTargetState {
  const [targetRect, setTargetRect] = useState<TourRect | null>(null);
  const [lastTargetRect, setLastTargetRect] = useState<TourRect | null>(null);
  const [resolved, setResolved] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const skipStep = useEffectEvent(onMissing);

  useEffect(() => {
    if (!step) return;
    setResolved(false);
    const search: TargetSearch = { missingSince: performance.now(), revealed: null };
    let frame = 0;

    const show = (element: HTMLElement | null) => {
      const rect = element ? toTourRect(element.getBoundingClientRect()) : null;
      setTargetRect(prev => (sameTourRect(prev, rect) ? prev : rect));
      if (rect) setLastTargetRect(prev => (sameTourRect(prev, rect) ? prev : rect));
      setResolved(true);
    };

    const tick = () => {
      const isBlocked = suspended || isTourBlocked();
      setBlocked(isBlocked);
      const result = locateTourTarget(step, search, performance.now(), isBlocked);
      if (result.kind === 'skip') {
        skipStep();
        return;
      }
      if (result.kind === 'show') show(result.element);
      if (result.kind === 'pending') setResolved(false);
      frame = requestAnimationFrame(tick);
    };

    tick();
    return () => cancelAnimationFrame(frame);
  }, [step, suspended]);

  return { targetRect, lastTargetRect, resolved, blocked };
}
