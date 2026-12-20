import {
  locateTourTarget,
  MISSING_TARGET_GRACE_MS,
  REVEAL_WAIT_MS,
  type TargetSearch,
} from '../../../components/tour/useTourTarget';
import type { TourStep } from '../../../components/tour/tourSteps';

const step = (overrides: Partial<TourStep> = {}): TourStep => ({
  id: 'test',
  targets: ['.target'],
  title: 'Title',
  body: 'Body',
  placement: 'right',
  ...overrides,
});

const rect = (left: number, top: number) => ({
  top, left, width: 100, height: 50, right: left + 100, bottom: top + 50, x: left, y: top, toJSON: () => ({}),
}) as DOMRect;

function addTarget(id: string, at: DOMRect): HTMLElement {
  const element = document.createElement('div');
  element.className = 'target';
  element.dataset.id = id;
  element.getBoundingClientRect = () => at;
  document.body.appendChild(element);
  return element;
}

const freshSearch = (): TargetSearch => ({ missingSince: 0, revealed: null });

describe('locateTourTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows a visible target', () => {
    const element = addTarget('a', rect(200, 200));
    expect(locateTourTarget(step(), freshSearch(), 0, false)).toEqual({ kind: 'show', element });
  });

  it('waits a moment for a missing target, then skips it', () => {
    const search = freshSearch();
    expect(locateTourTarget(step(), search, MISSING_TARGET_GRACE_MS, false).kind).toBe('hold');
    expect(locateTourTarget(step(), search, MISSING_TARGET_GRACE_MS + 1, false).kind).toBe('skip');
  });

  it('does not skip a missing target while a dialog covers the page', () => {
    const search = freshSearch();
    expect(locateTourTarget(step(), search, 10_000, true).kind).toBe('hold');
    expect(search.missingSince).toBe(10_000);
  });

  it('shows the card centered when the step allows it', () => {
    expect(locateTourTarget(step({ centerWhenMissing: true }), freshSearch(), 0, false))
      .toEqual({ kind: 'show', element: null });
  });

  describe('with revealTarget', () => {
    const revealStep = step({ revealTarget: true });
    let revealed: string[];
    const onReveal = (event: Event) => {
      revealed.push((event as CustomEvent<{ nodeId: string }>).detail.nodeId);
    };

    beforeEach(() => {
      revealed = [];
      globalThis.addEventListener('vitruv.revealEcoreNode', onReveal);
    });

    afterEach(() => {
      globalThis.removeEventListener('vitruv.revealEcoreNode', onReveal);
    });

    it('points at the newest target without panning when it is in view', () => {
      addTarget('old', rect(200, 200));
      const newest = addTarget('new', rect(400, 300));
      expect(locateTourTarget(revealStep, freshSearch(), 0, false)).toEqual({ kind: 'show', element: newest });
      expect(revealed).toEqual([]);
    });

    it('asks the canvas once to pan to the newest target, and waits for it', () => {
      addTarget('old', rect(200, 200));
      addTarget('new', rect(3000, 300));
      const search = freshSearch();
      expect(locateTourTarget(revealStep, search, 0, false).kind).toBe('pending');
      expect(locateTourTarget(revealStep, search, REVEAL_WAIT_MS - 1, false).kind).toBe('pending');
      expect(revealed).toEqual(['new']);
    });

    it('does not pan while a dialog covers the canvas', () => {
      addTarget('new', rect(3000, 300));
      expect(locateTourTarget(revealStep, freshSearch(), 0, true).kind).toBe('hold');
      expect(revealed).toEqual([]);
    });

    it('gives up waiting and shows the card centered when the target stays off screen', () => {
      addTarget('new', rect(3000, 300));
      const search = freshSearch();
      locateTourTarget(revealStep, search, 0, false);
      expect(locateTourTarget(revealStep, search, REVEAL_WAIT_MS, false)).toEqual({ kind: 'show', element: null });
    });

    it('gives up waiting and points at a target that is partly on screen', () => {
      const element = addTarget('new', rect(20, 300));
      const search = freshSearch();
      locateTourTarget(revealStep, search, 0, false);
      expect(locateTourTarget(revealStep, search, REVEAL_WAIT_MS, false)).toEqual({ kind: 'show', element });
    });

    it('cannot pan to an element that is not a canvas node', () => {
      const element = addTarget('x', rect(3000, 300));
      delete element.dataset.id;
      expect(locateTourTarget(revealStep, freshSearch(), 0, false).kind).toBe('pending');
      expect(revealed).toEqual([]);
    });
  });
});
