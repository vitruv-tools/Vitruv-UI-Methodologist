import { useCallback, useEffect, useRef, useState } from 'react';
import { hasSeenProjectTour, markProjectTourSeen, type TourStep } from './tourSteps';

export interface UseProductTourOptions {
  steps: TourStep[];
  /** Start on its own once this is true, unless the user has already seen the tour. */
  autoStart: boolean;
  /** Wait this long after `autoStart` turns true, so the canvas can settle first. */
  startDelayMs?: number;
}

export interface ProductTourState {
  active: boolean;
  index: number;
  step: TourStep | null;
  total: number;
  start: () => void;
  next: () => void;
  back: () => void;
  /** Ends the tour and remembers that the user has seen it. */
  finish: () => void;
  /** Skips the current step because its control is not on screen, in the direction the user was going. */
  skipMissing: () => void;
}

export function useProductTour({ steps, autoStart, startDelayMs = 800 }: UseProductTourOptions): ProductTourState {
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const directionRef = useRef<1 | -1>(1);
  const autoStartedRef = useRef(false);

  const total = steps.length;

  const start = useCallback(() => {
    if (total === 0) return;
    directionRef.current = 1;
    setIndex(0);
    setActive(true);
  }, [total]);

  const finish = useCallback(() => {
    setActive(false);
    markProjectTourSeen();
  }, []);

  const goTo = useCallback((target: number) => {
    if (target >= total) {
      finish();
      return;
    }
    setIndex(Math.max(0, target));
  }, [total, finish]);

  const next = useCallback(() => {
    directionRef.current = 1;
    goTo(index + 1);
  }, [goTo, index]);

  const back = useCallback(() => {
    if (index === 0) return;
    directionRef.current = -1;
    goTo(index - 1);
  }, [goTo, index]);

  const skipMissing = useCallback(() => {
    const target = index + directionRef.current;
    // Going back past the first step: turn around instead of getting stuck.
    if (target < 0) {
      directionRef.current = 1;
      goTo(index + 1);
      return;
    }
    goTo(target);
  }, [goTo, index]);

  useEffect(() => {
    if (!autoStart || autoStartedRef.current || hasSeenProjectTour()) return;
    const timer = globalThis.setTimeout(() => {
      autoStartedRef.current = true;
      start();
    }, startDelayMs);
    return () => globalThis.clearTimeout(timer);
  }, [autoStart, startDelayMs, start]);

  return {
    active: active && total > 0,
    index,
    // Clamped, in case the step list got shorter while the tour runs.
    step: active ? steps[Math.min(index, total - 1)] ?? null : null,
    total,
    start,
    next,
    back,
    finish,
    skipMissing,
  };
}
