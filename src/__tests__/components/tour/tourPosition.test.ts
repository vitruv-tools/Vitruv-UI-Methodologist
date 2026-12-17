import {
  placeTourCard,
  tourSpotlightRect,
  TOUR_CARD_GAP,
  TOUR_SPOTLIGHT_PADDING,
  TOUR_VIEWPORT_MARGIN,
} from '../../../components/tour/tourPosition';
import { EDITOR_TOUR_STEPS, projectTourSteps, VIEWER_TOUR_STEPS } from '../../../components/tour/tourSteps';

const viewport = { width: 1200, height: 800 };
const card = { width: 300, height: 160 };

describe('placeTourCard', () => {
  it('puts the card on the preferred side of the target', () => {
    const target = { top: 300, left: 20, width: 52, height: 52 };
    expect(placeTourCard(target, 'right', card, viewport)).toEqual({
      top: 300 + 26 - 80,
      left: 20 + 52 + TOUR_CARD_GAP,
    });
  });

  it('flips to the other side when the preferred side has no room', () => {
    const target = { top: 300, left: 1100, width: 52, height: 52 };
    const point = placeTourCard(target, 'right', card, viewport);
    expect(point.left).toBe(1100 - card.width - TOUR_CARD_GAP);
  });

  it('keeps the card inside the window', () => {
    const target = { top: 10, left: 1150, width: 40, height: 30 };
    const point = placeTourCard(target, 'bottom', card, viewport);
    expect(point.left).toBe(viewport.width - card.width - TOUR_VIEWPORT_MARGIN);
    expect(point.top).toBeGreaterThanOrEqual(TOUR_VIEWPORT_MARGIN);
  });

  it('centers the card when there is no target', () => {
    expect(placeTourCard(null, 'right', card, viewport)).toEqual({ top: 320, left: 450 });
  });
});

describe('tourSpotlightRect', () => {
  it('pads the target', () => {
    expect(tourSpotlightRect({ top: 100, left: 100, width: 50, height: 20 }, viewport)).toEqual({
      top: 100 - TOUR_SPOTLIGHT_PADDING,
      left: 100 - TOUR_SPOTLIGHT_PADDING,
      width: 50 + TOUR_SPOTLIGHT_PADDING * 2,
      height: 20 + TOUR_SPOTLIGHT_PADDING * 2,
    });
  });

  it('shrinks to a point in the middle of the window without a target', () => {
    expect(tourSpotlightRect(null, viewport)).toEqual({ top: 400, left: 600, width: 0, height: 0 });
  });
});

describe('projectTourSteps', () => {
  it('keeps the tour short for everyone', () => {
    expect(projectTourSteps(false).length).toBeLessThanOrEqual(6);
    expect(projectTourSteps(true).length).toBeLessThanOrEqual(6);
  });

  it('leaves editing steps out for view-only users', () => {
    const viewerIds = projectTourSteps(true).map(step => step.id);
    expect(viewerIds).toEqual(['models', 'mode-toggle', 'view-reaction', 'download', 'people']);
  });

  it('shows editors how to build, publish and share', () => {
    const editorIds = projectTourSteps(false).map(step => step.id);
    expect(editorIds).toEqual(['add-meta-models', 'models', 'mode-toggle', 'check-build', 'publish', 'share']);
  });

  it('gives every step a unique id', () => {
    for (const steps of [EDITOR_TOUR_STEPS, VIEWER_TOUR_STEPS]) {
      const ids = steps.map(step => step.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('lets people who cannot share fall back to the people list', () => {
    expect(EDITOR_TOUR_STEPS.at(-1)?.targets).toEqual(['[data-tour="share"]', '[data-tour="people"]']);
  });
});
