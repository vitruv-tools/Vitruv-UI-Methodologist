import { fitMinimapContent, minimapToContent, type MinimapBox } from '../../utils/umlMinimapFit';

const box = (id: string, x: number, y: number, w = 190, h = 100): MinimapBox => ({ id, x, y, w, h });

describe('fitMinimapContent', () => {
  it('fits a large diagram completely into the map', () => {
    const boxes = [box('A', 0, 0), box('B', 9810, 0), box('C', 0, 5900)];
    const fit = fitMinimapContent(boxes, 220, 150);

    const right = (10_000 - fit.minX) * fit.scale + fit.dx;
    const bottom = (6000 - fit.minY) * fit.scale + fit.dy;
    expect(fit.dx).toBeGreaterThanOrEqual(0);
    expect(fit.dy).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(220);
    expect(bottom).toBeLessThanOrEqual(150);
  });

  it('centers the content and does not blow up small diagrams', () => {
    const fit = fitMinimapContent([box('A', 100, 50)], 220, 150);

    expect(fit.scale).toBe(0.25);
    expect(fit.dx + (190 * fit.scale) / 2).toBeCloseTo(110);
    expect(fit.dy + (100 * fit.scale) / 2).toBeCloseTo(75);
  });

  it('handles an empty diagram', () => {
    expect(fitMinimapContent([], 220, 150).scale).toBeGreaterThan(0);
  });
});

describe('minimapToContent', () => {
  it('is the inverse of the fit', () => {
    const fit = fitMinimapContent([box('A', -400, 300), box('B', 2000, 1800)], 220, 150);
    const content = { x: 750, y: 1200 };
    const mapX = (content.x - fit.minX) * fit.scale + fit.dx;
    const mapY = (content.y - fit.minY) * fit.scale + fit.dy;

    const back = minimapToContent(fit, mapX, mapY);
    expect(back.x).toBeCloseTo(content.x);
    expect(back.y).toBeCloseTo(content.y);
  });
});
