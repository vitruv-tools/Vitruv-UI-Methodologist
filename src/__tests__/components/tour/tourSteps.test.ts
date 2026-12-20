import {
  hasSeenProjectTour,
  markProjectTourSeen,
  PROJECT_TOUR_STORAGE_KEY,
} from '../../../components/tour/tourSteps';
import { isTypingTarget } from '../../../components/tour/tourDom';

describe('project tour storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('remembers that the tour was seen', () => {
    expect(hasSeenProjectTour()).toBe(false);
    markProjectTourSeen();
    expect(localStorage.getItem(PROJECT_TOUR_STORAGE_KEY)).toBe('done');
    expect(hasSeenProjectTour()).toBe(true);
  });

  it('does not show the tour when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(hasSeenProjectTour()).toBe(true);
  });

  it('ignores storage that cannot be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => markProjectTourSeen()).not.toThrow();
  });
});

describe('isTypingTarget', () => {
  it('is true for text fields', () => {
    expect(isTypingTarget(document.createElement('input'))).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
  });

  it('is false for other elements and non-elements', () => {
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
