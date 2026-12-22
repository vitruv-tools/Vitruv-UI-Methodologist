import { Edge, Node } from 'reactflow';
import {
  getPendingDeleteConfirmMessage,
  mapEcoreFlowNode,
  mapEditableFlowNode,
  mapFlowCanvasEdge,
  type MapFlowEdgeContext,
} from '../../../components/flow/flowCanvasRenderUtils';
import { FINE_REACTION_SEPARATION } from '../../../utils/reactionEdgeGeometry';

const ecoreNode = (id = 'ecore-1'): Node =>
  ({ id, position: { x: 0, y: 0 }, data: { fileName: 'A.ecore' }, type: 'ecoreFile' } as Node);

const editableNode = (id = 'uml-1'): Node =>
  ({ id, position: { x: 0, y: 0 }, data: { label: 'Class' }, type: 'editable' } as Node);

const ecoreOptions = (overrides: Record<string, unknown> = {}) => ({
  readOnly: false,
  expandedFileId: null,
  selectedFileIds: [],
  connectionDragState: null,
  addReactionMode: false,
  reactionSourceId: null,
  constraintHighlightNodeId: null,
  constraintFilterNodeId: null,
  edgeDistribution: undefined,
  handleEcoreFileExpand: vi.fn(),
  handleEcoreFileSelect: vi.fn(),
  onEcoreFileDelete: vi.fn(),
  handleRequestDelete: vi.fn(),
  onEcoreFileRename: vi.fn(),
  handleShowDetails: vi.fn(),
  handleConnectionStart: vi.fn(),
  ...overrides,
});

describe('mapEcoreFlowNode', () => {
  it('is draggable for an editor', () => {
    expect(mapEcoreFlowNode(ecoreNode(), ecoreOptions()).draggable).toBe(true);
  });

  it('marks the model as selected when it is one of the selected models', () => {
    const options = ecoreOptions({ selectedFileIds: ['other', 'ecore-1'] });

    expect(mapEcoreFlowNode(ecoreNode(), options).selected).toBe(true);
    expect(mapEcoreFlowNode(ecoreNode('ecore-2'), options).selected).toBe(false);
  });

  it('gives a selected model that can be grouped the Group action for its menu', () => {
    const groupSelection = { count: 2, onGroup: vi.fn() };

    expect(mapEcoreFlowNode(ecoreNode(), ecoreOptions({ groupSelection })).data.groupSelection).toBe(groupSelection);
    expect(mapEcoreFlowNode(ecoreNode(), ecoreOptions()).data.groupSelection).toBeUndefined();
  });

  it('is draggable for a viewer, so large models can be rearranged locally', () => {
    expect(mapEcoreFlowNode(ecoreNode(), ecoreOptions({ readOnly: true })).draggable).toBe(true);
  });

  it('freezes on a locked canvas', () => {
    const options = ecoreOptions({ readOnly: true, locked: true });

    expect(mapEcoreFlowNode(ecoreNode(), options).draggable).toBe(false);
  });

  it('tells the model card that the canvas is locked', () => {
    const options = ecoreOptions({ readOnly: true, locked: true });

    expect(mapEcoreFlowNode(ecoreNode(), options).data.locked).toBe(true);
  });

  it('keeps the model card clickable on a locked canvas', () => {
    const options = ecoreOptions({ readOnly: true, locked: true });

    expect(mapEcoreFlowNode(ecoreNode(), options).style?.pointerEvents).toBe('all');
  });

  it('leaves pointer events to React Flow on an unlocked canvas', () => {
    expect(mapEcoreFlowNode(ecoreNode(), ecoreOptions()).style?.pointerEvents).toBeUndefined();
  });

  it('freezes while a connection is being dragged', () => {
    const options = ecoreOptions({ connectionDragState: { isActive: true } });

    expect(mapEcoreFlowNode(ecoreNode(), options).draggable).toBe(false);
  });

  it('freezes in add-reaction mode, where a drag would fight the click gesture', () => {
    const options = ecoreOptions({ addReactionMode: true });

    expect(mapEcoreFlowNode(ecoreNode(), options).draggable).toBe(false);
  });

  it('still withholds delete and rename from a viewer', () => {
    const mapped = mapEcoreFlowNode(ecoreNode(), ecoreOptions({ readOnly: true }));

    expect(mapped.data.onDelete).toBeUndefined();
    expect(mapped.data.onRequestDelete).toBeUndefined();
    expect(mapped.data.onRename).toBeUndefined();
    expect(mapped.data.readOnly).toBe(true);
  });

  it('still withholds connection starting from a viewer', () => {
    const mapped = mapEcoreFlowNode(
      ecoreNode(),
      ecoreOptions({ readOnly: true, handleConnectionStart: vi.fn() }),
    );

    expect(mapped.data.onConnectionStart).toBeUndefined();
  });

  it('keeps delete and rename available to an editor', () => {
    const mapped = mapEcoreFlowNode(ecoreNode(), ecoreOptions());

    expect(mapped.data.onDelete).toBeDefined();
    expect(mapped.data.onRename).toBeDefined();
  });
});

describe('mapEditableFlowNode', () => {
  const labelChange = vi.fn();
  const removeNode = vi.fn();

  it('is draggable for an editor', () => {
    expect(mapEditableFlowNode(editableNode(), false, labelChange, removeNode).draggable).toBe(true);
  });

  it('is draggable for a viewer', () => {
    expect(mapEditableFlowNode(editableNode(), true, labelChange, removeNode).draggable).toBe(true);
  });

  it('freezes on a locked canvas', () => {
    expect(mapEditableFlowNode(editableNode(), true, labelChange, removeNode, true).draggable)
      .toBe(false);
  });

  it('still withholds label editing and deletion from a viewer', () => {
    const mapped = mapEditableFlowNode(editableNode(), true, labelChange, removeNode);

    expect(mapped.data.onLabelChange).toBeUndefined();
    expect(mapped.data.onDelete).toBeUndefined();
  });

  it('keeps label editing and deletion available to an editor', () => {
    const mapped = mapEditableFlowNode(editableNode(), false, labelChange, removeNode);

    expect(mapped.data.onLabelChange).toBe(labelChange);
    expect(mapped.data.onDelete).toBe(removeNode);
  });
});

const emptyMerge = {
  mergePoint: undefined,
  hasMerge: false,
  isFirstInMergeGroup: false,
  mergeGroupSourceNodes: [] as string[],
};

function mapContext(overrides: Partial<MapFlowEdgeContext> = {}): MapFlowEdgeContext {
  return {
    readOnly: false,
    routingStyle: 'orthogonal',
    hoveredMergeGroup: null,
    getDistribution: () => ({}),
    getUmlMerge: () => emptyMerge,
    handleMergeGroupHover: vi.fn(),
    handleEdgeDoubleClick: vi.fn(),
    handleEdgeDragStart: vi.fn(),
    handleEdgeDrag: vi.fn(),
    handleEdgeDragEnd: vi.fn(),
    handleEdgeHandleChange: vi.fn(),
    handleEdgeReorderRequest: vi.fn(),
    ...overrides,
  };
}

describe('mapFlowCanvasEdge fine-granular parallel meta', () => {
  it('preserves UML parallel metadata and passes the shared expanded layout to the renderer', () => {
    const edge: Edge = { id: 'uml-1', source: 'a', target: 'b', type: 'uml',
      data: { expandedIntraModel: true, parallelIndex: 1, parallelCount: 3 } };
    const layout = { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], midpoint: { x: 50, y: 0 } };
    const mapped = mapFlowCanvasEdge(edge, mapContext({ getExpandedUmlLayout: () => layout }));
    expect(mapped.data.parallelIndex).toBe(1);
    expect(mapped.data.parallelCount).toBe(3);
    expect(mapped.data.expandedLayout).toBe(layout);
    expect(mapped.data.routeWaypoints).toBe(layout.points);
  });
  it('stamps parallelCount from the fine-edge indexer', () => {
    const edge = {
      id: 'fg-1',
      source: 'a',
      target: 'b',
      type: 'fine-granular-reaction',
      sourceHandle: 'reaction-source-http://a#A',
      targetHandle: 'reaction-target-http://b#B',
    } as Edge;

    const mapped = mapFlowCanvasEdge(edge, mapContext({
      getFineParallel: () => ({ index: 1, total: 2 }),
    }));

    expect(mapped.data.fineGranular).toBe(true);
    expect(mapped.data.sourceHandleId).toBe('reaction-source-http://a#A');
    expect(mapped.data.targetHandleId).toBe('reaction-target-http://b#B');
    expect(mapped.data.parallelIndex).toBe(1);
    expect(mapped.data.parallelCount).toBe(2);
    expect(mapped.data.separation).toBe(FINE_REACTION_SEPARATION);
    expect(mapped.data.routingStyle).toBe('curved');
  });

  it('stamps A* waypoints onto fine-granular reaction edges', () => {
    const edge = {
      id: 'fg-1',
      source: 'a',
      target: 'b',
      type: 'fine-granular-reaction',
    } as Edge;
    const points = [{ x: 0, y: 0 }, { x: 40, y: 80 }];
    const mapped = mapFlowCanvasEdge(edge, mapContext({
      getReactionRoute: () => ({ points }),
    }));
    expect(mapped.data.routeWaypoints).toEqual(points);
  });

  it('stamps A* waypoints onto modeling reaction edges', () => {
    const edge = {
      id: 'r1',
      source: 'a',
      target: 'b',
      type: 'reactions',
    } as Edge;
    const points = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 80 }];
    const mapped = mapFlowCanvasEdge(edge, mapContext({
      getReactionRoute: () => ({ points }),
    }));
    expect(mapped.data.routeWaypoints).toEqual(points);
  });

  it('drops custom control points on expanded intra-model associations', () => {
    const edge = {
      id: 'uml-1',
      source: 'a',
      target: 'b',
      type: 'uml',
      data: {
        expandedIntraModel: true,
        customControlPoint: { x: 10, y: 20 },
      },
    } as Edge;

    const mapped = mapFlowCanvasEdge(edge, mapContext());
    expect(mapped.data.customControlPoint).toBeUndefined();
  });
});

describe('getPendingDeleteConfirmMessage', () => {
  const pending = (fileIds: string[], edgeIds: string[] = []) => ({ nodeIds: [], edgeIds, fileIds });

  it('asks about one meta model like before', () => {
    expect(getPendingDeleteConfirmMessage(pending(['a']))).toBe('Do you really want to remove this element from the canvas?');
  });

  it('names how many meta models are removed', () => {
    expect(getPendingDeleteConfirmMessage(pending(['a', 'b', 'c']))).toBe('Remove the 3 selected meta models from the canvas?');
  });

  it('mentions connections removed along with one or several meta models', () => {
    expect(getPendingDeleteConfirmMessage(pending(['a'], ['e']))).toBe('Remove the selected connection(s) and the meta model from the canvas?');
    expect(getPendingDeleteConfirmMessage(pending(['a', 'b'], ['e']))).toBe('Remove the selected connection(s) and the 2 meta models from the canvas?');
  });
});
