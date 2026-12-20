import {
  bridgedPolylinePathD,
  computePolylineBridges,
  insetPolylineEnds,
  polylineMidpoint,
} from '../../utils/umlPolylineGeometry';

describe('computePolylineBridges', () => {
  it('bridges the earlier line where two polylines cross', () => {
    const bridges = computePolylineBridges([
      { id: 'a', points: [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 200 }] },
      { id: 'b', points: [{ x: 50, y: 0 }, { x: 50, y: 100 }] },
    ]);
    expect(bridges.get('a')).toEqual([{ segment: 0, t: 0.5, bulgeSign: expect.any(Number) }]);
    expect(bridges.get('b')).toBeUndefined();
  });

  it('finds crossings on later segments and across grid cells', () => {
    const bridges = computePolylineBridges([
      { id: 'a', points: [{ x: 0, y: 0 }, { x: 0, y: 1000 }, { x: 1000, y: 1000 }] },
      { id: 'b', points: [{ x: 500, y: 900 }, { x: 500, y: 1100 }] },
    ]);
    expect(bridges.get('a')).toEqual([{ segment: 1, t: 0.5, bulgeSign: expect.any(Number) }]);
  });

  it('reports each crossing once and ignores lines that only touch at the ends', () => {
    const bridges = computePolylineBridges([
      { id: 'a', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }] },
      { id: 'b', points: [{ x: 300, y: -300 }, { x: 300, y: 300 }] },
      { id: 'c', points: [{ x: 600, y: 0 }, { x: 600, y: 300 }] },
    ]);
    expect(bridges.get('a')).toHaveLength(1);
    expect(bridges.get('b')).toBeUndefined();
  });

  it('never bridges segments of the same line', () => {
    const bridges = computePolylineBridges([
      { id: 'a', points: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }] },
    ]);
    expect(bridges.size).toBe(0);
  });
});

describe('bridgedPolylinePathD', () => {
  it('draws straight segments through all bend points', () => {
    expect(bridgedPolylinePathD([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 20, y: 10 }]))
      .toBe('M 0 0 L 0 10 L 20 10');
  });

  it('adds a hop on the crossed segment only', () => {
    const d = bridgedPolylinePathD(
      [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
      [{ segment: 1, t: 0.5, bulgeSign: 1 }],
    );
    expect(d).toBe('M 0 0 L 100 0 L 100 40 Q 90 50 100 60 L 100 100');
  });

  it('returns an empty path without points', () => {
    expect(bridgedPolylinePathD([])).toBe('');
  });
});

describe('polylineMidpoint', () => {
  it('returns the point halfway along the whole line', () => {
    expect(polylineMidpoint([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }]))
      .toEqual({ x: 0, y: 100 });
    expect(polylineMidpoint([{ x: 0, y: 0 }, { x: 40, y: 0 }])).toEqual({ x: 20, y: 0 });
  });

  it('handles degenerate input', () => {
    expect(polylineMidpoint([])).toEqual({ x: 0, y: 0 });
    expect(polylineMidpoint([{ x: 3, y: 4 }, { x: 3, y: 4 }])).toEqual({ x: 3, y: 4 });
  });
});

describe('insetPolylineEnds', () => {
  it('shortens each end by its own amount, and not at all for 0', () => {
    expect(insetPolylineEnds([{ x: 0, y: 0 }, { x: 0, y: 100 }], 0, 16))
      .toEqual([{ x: 0, y: 0 }, { x: 0, y: 84 }]);
  });


  it('moves both ends inwards along their own segments', () => {
    expect(insetPolylineEnds([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }], 10))
      .toEqual([{ x: 0, y: 10 }, { x: 0, y: 100 }, { x: 90, y: 100 }]);
  });

  it('insets short segments by less', () => {
    const [start] = insetPolylineEnds([{ x: 0, y: 0 }, { x: 20, y: 0 }], 10);
    expect(start).toEqual({ x: 2, y: 0 });
  });
});
