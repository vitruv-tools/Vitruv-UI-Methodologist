import type { MockedFunction } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  getUmlMultiplicityPosition,
  type UmlDiagramRelationshipLayout,
} from '../../components/canvas/umlDiagramLayoutGeometry';
import type {
  UmlDiagramClass,
} from '../../components/canvas/umlDiagramTypes';
import { useUmlRelationshipLayers } from '../../hooks/useUmlRelationshipLayers';
import { buildUmlEdgeRoutes } from '../../utils/umlEdgeRoutes';

vi.mock('../../components/canvas/umlDiagramLayoutGeometry', async () => {
  const actual = await vi.importActual<any>(
    '../../components/canvas/umlDiagramLayoutGeometry',
  );
  return {
    ...actual,
    getUmlMultiplicityPosition: vi.fn(
      actual.getUmlMultiplicityPosition,
    ),
  };
});

const mockedGetUmlMultiplicityPosition = (
  getUmlMultiplicityPosition as MockedFunction<
    typeof getUmlMultiplicityPosition
  >
);

function createClass(
  id: string,
  x: number,
  y: number,
): UmlDiagramClass {
  return {
    id,
    name: id,
    isAbstract: false,
    isInterface: false,
    attributes: [],
    operations: [],
    x,
    y,
  };
}

function createRelationship(
  id: string,
  sourceId: string,
  targetId: string,
  overrides: Partial<UmlDiagramRelationshipLayout> = {},
): UmlDiagramRelationshipLayout {
  return {
    id,
    sourceId,
    targetId,
    type: 'association',
    ...overrides,
  };
}

describe('useUmlRelationshipLayers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shortens only the end with the composition diamond', () => {
    const classes = [createClass('A', 0, 0), createClass('B', 0, 400)];
    const relationships = [{ ...createRelationship('comp', 'A', 'B'), type: 'composition' as const }];

    const { result } = renderHook(() => useUmlRelationshipLayers({
      parallelRelationships: relationships,
      classes,
      offsetX: 0,
      offsetY: 0,
    }));

    const [layout] = result.current.edgeLayouts;
    expect(layout.drawP1).not.toEqual(layout.p1);
    expect(layout.drawP2).toEqual(layout.p2);
  });

  it('builds endpoint, inset, and bridge layouts while omitting missing endpoints', () => {
    const classes = [
      createClass('A', 0, 0),
      createClass('B', 400, 400),
      createClass('C', 400, 0),
      createClass('D', 0, 400),
    ];
    const relationships = [
      createRelationship('cross-a', 'A', 'B'),
      createRelationship('cross-b', 'C', 'D'),
      createRelationship('missing', 'A', 'missing'),
    ];

    const { result } = renderHook(() => useUmlRelationshipLayers({
      parallelRelationships: relationships,
      classes,
      offsetX: 0,
      offsetY: 0,
    }));

    expect(result.current.edgeLayouts.map(layout => layout.rel.id)).toEqual([
      'cross-a',
      'cross-b',
    ]);
    // An association has its arrowhead at the target: only that end is shortened, the line
    // ends under the arrowhead and the source end runs up to its box.
    expect(result.current.edgeLayouts[0].drawP1).toEqual(
      result.current.edgeLayouts[0].p1,
    );
    expect(result.current.edgeLayouts[0].drawP2).not.toEqual(
      result.current.edgeLayouts[0].p2,
    );
    expect(result.current.edgeLayouts[0].bridges).toHaveLength(1);
    expect(result.current.edgeLayouts[1].bridges).toHaveLength(0);
  });

  it('consumes parallel relationship metadata when calculating endpoints', () => {
    const classes = [
      createClass('A', 0, 0),
      createClass('B', 400, 0),
    ];
    const relationships = [
      createRelationship('parallel-a', 'A', 'B', {
        parallelIndex: 0,
        parallelCount: 2,
      }),
      createRelationship('parallel-b', 'A', 'B', {
        parallelIndex: 1,
        parallelCount: 2,
      }),
    ];

    const { result } = renderHook(() => useUmlRelationshipLayers({
      parallelRelationships: relationships,
      classes,
      offsetX: 0,
      offsetY: 0,
    }));

    expect(result.current.edgeLayouts[0].rel.parallelIndex).toBe(0);
    expect(result.current.edgeLayouts[1].rel.parallelIndex).toBe(1);
    expect(result.current.edgeLayouts[1].p1.y
      - result.current.edgeLayouts[0].p1.y).toBe(14);
    expect(result.current.edgeLayouts[1].p2.y
      - result.current.edgeLayouts[0].p2.y).toBe(14);
  });

  it('creates multiplicities with marker offsets', () => {
    const classes = [
      createClass('A', 0, 0),
      createClass('B', 400, 0),
    ];
    const relationships = [
      createRelationship('normal-1', 'A', 'B', {
        sourceMultiplicity: '1',
        targetMultiplicity: '0..*',
      }),
    ];

    const { result } = renderHook(() => useUmlRelationshipLayers({
      parallelRelationships: relationships,
      classes,
      offsetX: 0,
      offsetY: 0,
    }));

    expect(result.current.multiplicityBadges.map(badge => ({
      key: badge.key,
      relId: badge.relId,
      text: badge.text,
    }))).toEqual([
      { key: 'normal-1-src', relId: 'normal-1', text: '1' },
      { key: 'normal-1-tgt', relId: 'normal-1', text: '0..*' },
    ]);
    expect(mockedGetUmlMultiplicityPosition).toHaveBeenCalledTimes(2);
    expect(mockedGetUmlMultiplicityPosition.mock.calls[0][4]).toBe('start');
    expect(mockedGetUmlMultiplicityPosition.mock.calls[0][5]).toBe(false);
    expect(mockedGetUmlMultiplicityPosition.mock.calls[1][4]).toBe('end');
    expect(mockedGetUmlMultiplicityPosition.mock.calls[1][5]).toBe(true);
  });

  it('follows a stored orthogonal route while both classes stay in place', () => {
    const relationships = [
      createRelationship('routed', 'A', 'B', { targetMultiplicity: '1' }),
    ];
    const classes = [createClass('A', 0, 300), createClass('B', 200, 0)];
    const rectOf = (id: string) => {
      const classItem = classes.find(c => c.id === id)!;
      return { x: classItem.x, y: classItem.y, width: 190, height: 80 };
    };
    const route = [{ x: 95, y: 300 }, { x: 95, y: 200 }, { x: 295, y: 200 }, { x: 295, y: 80 }];
    const edgeRoutes = buildUmlEdgeRoutes(relationships, new Map([['routed', route]]), rectOf);

    const { result, rerender } = renderHook(
      ({ currentClasses }) => useUmlRelationshipLayers({
        parallelRelationships: relationships,
        classes: currentClasses,
        offsetX: 10,
        offsetY: 20,
        edgeRoutes,
        getBoxHeight: () => 80,
      }),
      { initialProps: { currentClasses: classes } },
    );

    const layout = result.current.edgeLayouts[0];
    expect(layout.routed).toBe(true);
    expect(layout.p1).toEqual({ x: 105, y: 320 });
    expect(layout.p2).toEqual({ x: 305, y: 100 });
    expect(layout.points).toHaveLength(4);
    expect(layout.drawP1).toEqual({ x: 105, y: 320 });
    // The arrowhead (18px) covers the shortened target end.
    expect(layout.drawP2).toEqual({ x: 305, y: 116 });
    // The minimap gets the same route, from border to border, with its bends.
    expect(result.current.minimapEdges[0].points).toEqual([
      { x: 105, y: 320 }, { x: 105, y: 220 }, { x: 305, y: 220 }, { x: 305, y: 100 },
    ]);
    expect(layout.endSegment).toEqual([{ x: 305, y: 220 }, { x: 305, y: 100 }]);
    // The target multiplicity is placed along the last segment, into the target box.
    const endCall = mockedGetUmlMultiplicityPosition.mock.calls.find(call => call[4] === 'end')!;
    expect(endCall.slice(0, 4)).toEqual([305, 220, 305, 100]);

    rerender({ currentClasses: [createClass('A', 40, 300), classes[1]] });
    expect(result.current.edgeLayouts[0].routed).toBe(false);
    expect(result.current.edgeLayouts[0].points).toHaveLength(2);
  });

  it('tracks focused relationship hover state', () => {
    const { result } = renderHook(() => useUmlRelationshipLayers({
      parallelRelationships: [],
      classes: [],
      offsetX: 0,
      offsetY: 0,
    }));

    expect(result.current.hoveredRelationshipId).toBeNull();

    act(() => {
      result.current.handleRelationshipMouseEnter('relationship-1');
    });
    expect(result.current.hoveredRelationshipId).toBe('relationship-1');

    act(() => {
      result.current.handleRelationshipMouseLeave();
    });
    expect(result.current.hoveredRelationshipId).toBeNull();
  });
});
