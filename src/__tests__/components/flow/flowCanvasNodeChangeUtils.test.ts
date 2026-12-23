import { Edge, Node } from 'reactflow';
import {
  applyNodeChangesToSnapshot,
  clampNodeChanges,
  clearUmlCustomControlPoints,
  collectNodeFollowChanges,
  getNodeDragFlags,
  isLockedBlockedNodeChange,
  isReadOnlyBlockedEdgeChange,
  isReadOnlyBlockedNodeChange,
  renameEcoreFileNode,
  syncBboxDraggingIds,
} from '../../../components/flow/flowCanvasNodeChangeUtils';

describe('isReadOnlyBlockedNodeChange', () => {
  it('blocks removing a node', () => {
    expect(isReadOnlyBlockedNodeChange({ type: 'remove' })).toBe(true);
  });

  it('allows a node to be dragged', () => {
    expect(isReadOnlyBlockedNodeChange({ type: 'position', dragging: true })).toBe(false);
  });

  it('allows the settling position when a drag ends', () => {
    expect(isReadOnlyBlockedNodeChange({ type: 'position', dragging: false })).toBe(false);
  });

  it('allows selection and dimension changes', () => {
    expect(isReadOnlyBlockedNodeChange({ type: 'select' })).toBe(false);
    expect(isReadOnlyBlockedNodeChange({ type: 'dimensions' })).toBe(false);
  });
});

describe('isLockedBlockedNodeChange', () => {
  it('blocks removing and moving a node', () => {
    expect(isLockedBlockedNodeChange({ type: 'remove' })).toBe(true);
    expect(isLockedBlockedNodeChange({ type: 'position' })).toBe(true);
  });

  it('allows selection and dimension changes', () => {
    expect(isLockedBlockedNodeChange({ type: 'select' })).toBe(false);
    expect(isLockedBlockedNodeChange({ type: 'dimensions' })).toBe(false);
  });
});

describe('isReadOnlyBlockedEdgeChange', () => {
  it('blocks removing an edge', () => {
    expect(isReadOnlyBlockedEdgeChange({ type: 'remove' })).toBe(true);
  });

  it('allows selecting an edge', () => {
    expect(isReadOnlyBlockedEdgeChange({ type: 'select' })).toBe(false);
  });
});

describe('getNodeDragFlags', () => {
  it('reports an in-flight drag', () => {
    expect(getNodeDragFlags([{ type: 'position', dragging: true }]))
      .toEqual({ isDragging: true, dragEnded: false });
  });

  it('reports a finished drag', () => {
    expect(getNodeDragFlags([{ type: 'position', dragging: false }]))
      .toEqual({ isDragging: false, dragEnded: true });
  });

  it('reports neither for unrelated changes', () => {
    expect(getNodeDragFlags([{ type: 'select' }]))
      .toEqual({ isDragging: false, dragEnded: false });
  });
});

describe('syncBboxDraggingIds', () => {
  it('tracks bbox drag start and end', () => {
    const ids = new Set<string>();
    syncBboxDraggingIds([{ type: 'position', id: 'bbox-a', dragging: true }], ids);
    expect(ids.has('bbox-a')).toBe(true);
    syncBboxDraggingIds([{ type: 'position', id: 'bbox-a', dragging: false }], ids);
    expect(ids.has('bbox-a')).toBe(false);
  });

  it('ignores non-bbox position changes', () => {
    const ids = new Set<string>();
    syncBboxDraggingIds([{ type: 'position', id: 'eobj-1', dragging: true }], ids);
    expect(ids.size).toBe(0);
  });
});

describe('applyNodeChangesToSnapshot', () => {
  const node = { id: 'n1', type: 'eobject', position: { x: 0, y: 0 }, data: {} } as Node;

  it('applies position and dimension changes', () => {
    const [updated] = applyNodeChangesToSnapshot(
      [node],
      [
        { type: 'position', id: 'n1', position: { x: 10, y: 20 } },
        { type: 'dimensions', id: 'n1', dimensions: { width: 80, height: 40 } },
      ],
    );
    expect(updated.position).toEqual({ x: 10, y: 20 });
    expect(updated.width).toBe(80);
    expect(updated.height).toBe(40);
  });
});

describe('collectNodeFollowChanges', () => {
  const bbox = {
    id: 'bbox-a',
    type: 'boundingBox',
    position: { x: 0, y: 0 },
    data: {},
  } as Node;
  const child = {
    id: 'eobj-1',
    type: 'eobject',
    position: { x: 10, y: 10 },
    data: { group: 'bbox-a' },
  } as Node;

  it('moves grouped children when the bbox is dragged', () => {
    const extra = collectNodeFollowChanges({
      clampedChanges: [{
        type: 'position',
        id: 'bbox-a',
        position: { x: 5, y: 8 },
        dragging: true,
      }],
      liveNodes: [bbox, child],
      edges: [],
      bboxDraggingIds: new Set(['bbox-a']),
    });
    expect(extra).toEqual([
      {
        type: 'position',
        id: 'eobj-1',
        position: { x: 15, y: 18 },
        dragging: true,
      },
    ]);
  });

  it('moves grouped children on the bbox drop as well', () => {
    const extra = collectNodeFollowChanges({
      clampedChanges: [{
        type: 'position',
        id: 'bbox-a',
        position: { x: 5, y: 8 },
        dragging: false,
      }],
      liveNodes: [bbox, child],
      edges: [],
      bboxDraggingIds: new Set(),
    });
    expect(extra).toEqual([
      {
        type: 'position',
        id: 'eobj-1',
        position: { x: 15, y: 18 },
        dragging: true,
      },
    ]);
  });

  it('updates the bbox when a grouped eobject moves', () => {
    const extra = collectNodeFollowChanges({
      clampedChanges: [{
        type: 'position',
        id: 'eobj-1',
        position: { x: 40, y: 50 },
      }],
      liveNodes: [bbox, child],
      edges: [],
      bboxDraggingIds: new Set(),
    });
    expect(extra.some((c) => c.type === 'position' && c.id === 'bbox-a')).toBe(true);
    expect(extra.some((c) => c.type === 'dimensions' && c.id === 'bbox-a')).toBe(true);
  });
});

describe('clearUmlCustomControlPoints', () => {
  it('clears custom control points on UML edges only', () => {
    const edges = [
      { id: 'u', type: 'uml', source: 'a', target: 'b', data: { customControlPoint: { x: 1, y: 2 } } },
      { id: 'r', type: 'reactions', source: 'a', target: 'b', data: { customControlPoint: { x: 1, y: 2 } } },
    ] as Edge[];
    const [uml, reaction] = clearUmlCustomControlPoints(edges);
    expect(uml.data?.customControlPoint).toBeUndefined();
    expect(reaction.data?.customControlPoint).toEqual({ x: 1, y: 2 });
  });
});

describe('renameEcoreFileNode', () => {
  const nodes = [
    { id: 'ecore-1', type: 'ecoreFile', position: { x: 0, y: 0 }, data: { fileName: 'Old.ecore' } },
    { id: 'other', type: 'editable', position: { x: 1, y: 1 }, data: { label: 'Class' } },
  ] as Node[];

  it('updates the matching ecore file name and keeps the .ecore suffix', () => {
    const [renamed] = renameEcoreFileNode(nodes, 'ecore-1', 'New Name');
    expect(renamed.data.fileName).toBe('New Name.ecore');
    expect(renameEcoreFileNode(nodes, 'ecore-1', 'New Name.ecore')[0].data.fileName).toBe('New Name.ecore');
  });

  it('changes the title the box shows, which a display name would otherwise keep as it was', () => {
    const named = [{ id: 'ecore-1', type: 'ecoreFile', position: { x: 0, y: 0 }, data: { fileName: 'Old.ecore', displayName: 'Old' } }] as Node[];

    expect(renameEcoreFileNode(named, 'ecore-1', 'New Name')[0].data.displayName).toBe('New Name');
  });

  it('leaves nodes unchanged for a blank name or a missing id', () => {
    expect(renameEcoreFileNode(nodes, 'ecore-1', '   ')).toBe(nodes);
    expect(renameEcoreFileNode(nodes, 'missing', 'New')[1].data.label).toBe('Class');
    expect(renameEcoreFileNode(nodes, 'missing', 'New')[0].data.fileName).toBe('Old.ecore');
  });
});

describe('clampNodeChanges', () => {
  const box = (id: string, x: number, y = 0): Node => ({ id, type: 'ecoreFile', position: { x, y }, data: {} });
  const move = (id: string, x: number, y = 0) => ({ id, type: 'position', position: { x, y }, dragging: true });
  const ctx = (nodes: Node[]) => ({ circleVisible: false, circle: { cx: 0, cy: 0, r: 1 }, nodes });

  it('keeps a box where it is when it would overlap a box that stays put', () => {
    const nodes = [box('a', 0), box('b', 2000)];

    expect(clampNodeChanges([move('a', 1990)], ctx(nodes))[0].position).toEqual({ x: 0, y: 0 });
  });

  it('lets boxes that move together pass each other, like the members of a moved group stack', () => {
    const nodes = [box('a', 0), box('b', 400)];

    const changes = clampNodeChanges([move('a', 50), move('b', 450)], ctx(nodes));

    expect(changes.map(change => change.position)).toEqual([{ x: 50, y: 0 }, { x: 450, y: 0 }]);
  });
});

