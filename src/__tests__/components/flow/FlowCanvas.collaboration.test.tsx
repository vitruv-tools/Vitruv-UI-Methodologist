import React, { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Edge, Node } from 'reactflow';
import { FlowCanvas } from '../../../components/flow/FlowCanvas';

// The canvas starts with these; the mocked flow state below keeps them as real state.
const initial = vi.hoisted(() => ({ nodes: [] as any[], edges: [] as any[], canUndo: false, canRedo: false, undo: null as any }));
/** The props the canvas gave the last rendered <ReactFlow>: its nodes have the callbacks of the boxes. */
const flow = vi.hoisted(() => ({ props: null as any }));

vi.mock('reactflow', () => {
  const MockReactFlow = (props: any) => {
    flow.props = props;
    return <div data-testid="react-flow" className="react-flow">{props.children}</div>;
  };
  return {
    __esModule: true,
    default: MockReactFlow,
    ReactFlow: MockReactFlow,
    MiniMap: () => <div />,
    Background: () => <div />,
    Controls: () => <div />,
    Handle: ({ children }: any) => <div>{children}</div>,
    Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
    MarkerType: { ArrowClosed: 'arrowclosed', Arrow: 'arrow' },
    ConnectionMode: { Loose: 'loose', Strict: 'strict' },
    SelectionMode: { Partial: 'partial', Full: 'full' },
    useStoreApi: () => ({ setState: vi.fn(), getState: vi.fn(() => ({})) }),
    useReactFlow: () => ({ screenToFlowPosition: vi.fn(() => ({ x: 0, y: 0 })), getNodes: vi.fn(() => []), getEdges: vi.fn(() => []), fitView: vi.fn(), project: vi.fn((p: any) => p) }),
    useNodes: vi.fn(() => []),
    useEdges: vi.fn(() => []),
    useStore: vi.fn(() => ({})),
    applyNodeChanges: vi.fn((_c: any, nodes: any) => nodes),
    applyEdgeChanges: vi.fn((_c: any, edges: any) => edges),
    addEdge: vi.fn((edge: any, edges: any) => [...edges, edge]),
    getBezierPath: vi.fn(() => ['M0,0', 0, 0, 0, 0]),
    getStraightPath: vi.fn(() => ['M0,0', 0, 0]),
    getSimpleBezierPath: vi.fn(() => ['M0,0', 0, 0, 0, 0]),
  };
});

vi.mock('../../../hooks/useFlowState', async () => {
  const { useState, useCallback } = await import('react');
  return {
    useFlowState: () => {
      const [nodes, setNodes] = useState<any[]>(initial.nodes);
      const [edges, setEdges] = useState<any[]>(initial.edges);
      const addNode = useCallback((node: any) => { setNodes((current) => [...current, node]); return node.id; }, []);
      const addEdge = useCallback((edge: any) => { setEdges((current) => [...current, edge]); return edge.id; }, []);
      const removeNode = useCallback((id: string) => {
        setNodes((current) => current.filter((n) => n.id !== id));
        setEdges((current) => current.filter((e) => e.source !== id && e.target !== id));
      }, []);
      const removeEdge = useCallback((id: string) => setEdges((current) => current.filter((e) => e.id !== id)), []);
      return {
        nodes, edges, setNodes, setEdges, addNode, addEdge, removeNode, removeEdge,
        onNodesChange: vi.fn(), onEdgesChange: vi.fn(), onConnect: vi.fn(), updateNodeLabel: vi.fn(),
        undo: initial.undo ?? vi.fn(), redo: vi.fn(), canUndo: initial.canUndo, canRedo: initial.canRedo, updateEdgeCode: vi.fn(),
        setHistoryPaused: vi.fn(), establishBaseline: vi.fn(),
      };
    },
  };
});

vi.mock('../../../hooks/useDragAndDrop', () => ({ useDragAndDrop: () => ({ onDrop: vi.fn(), onDragOver: vi.fn() }) }));
vi.mock('../../../components/flow/EditableNode', () => ({ EditableNode: () => <div /> }));
vi.mock('../../../components/flow/EcoreFileBox', () => ({ EcoreFileBox: () => <div>Ecore File</div> }));
vi.mock('../../../components/flow/UMLRelationship', () => ({ UMLRelationship: () => null }));
vi.mock('../../../components/flow/ReactionRelationship', () => ({ ReactionRelationship: () => null }));
vi.mock('../../../components/flow/ConnectionLine', () => ({ ConnectionLine: () => <svg /> }));
vi.mock('../../../components/flow/canvas/CircleOverlay', () => ({ CircleOverlay: () => <div /> }));
vi.mock('../../../components/flow/CodeEditorModal', () => ({ CodeEditorModal: () => <div /> }));
vi.mock('../../../services/api', () => ({
  apiService: {
    getFile: vi.fn(),
    getVsumDetails: vi.fn().mockResolvedValue({ data: { views: [] }, message: 'ok' }),
    uploadFile: vi.fn().mockResolvedValue({ data: { id: 42 } }),
    updateReactionFile: vi.fn().mockResolvedValue(undefined),
    updateMetaModel: vi.fn().mockResolvedValue(undefined),
  },
}));

const box = (sourceId: number, x = 0, y = 0, extra: Partial<Node> = {}): Node => ({
  id: `ecore-${sourceId}`,
  type: 'ecoreFile',
  position: { x, y },
  data: { fileName: `M${sourceId}.ecore`, displayName: `M${sourceId}`, metaModelId: sourceId, metaModelSourceId: sourceId, nsUri: `ns:${sourceId}` },
  ...extra,
});
const reaction = (source: number, target: number, reactionFileId: number | null = 30, extra: Partial<Edge> = {}): Edge => ({
  id: `edge-${source}-${target}`,
  source: `ecore-${source}`,
  target: `ecore-${target}`,
  type: 'reactions',
  data: { reactionFileId },
  ...extra,
});

function collaborationMock() {
  const listeners = new Set<(history: { canUndo: boolean; canRedo: boolean }) => void>();
  let views: {
    key: string;
    backendId: number | null;
    name: string;
    description: string;
    fileStorageId: number | null;
    metaModelIds: number[];
  }[] = [];
  const viewListeners = new Set<(next: typeof views) => void>();
  const mock = {
    pushLocalChanges: vi.fn(),
    pushMappings: vi.fn(),
    pushReactionLayout: vi.fn(),
    pushVsumCircle: vi.fn(),
    seedVsumCircle: vi.fn(),
    pushMetaModelGroups: vi.fn(),
    removeModels: vi.fn(),
    removeRelation: vi.fn(),
    restoreModel: vi.fn(),
    deleteModelPermanently: vi.fn(),
    moveDeletedModels: vi.fn(),
    undo: vi.fn(() => true),
    redo: vi.fn(() => true),
    state: { canUndo: false, canRedo: false },
    history: vi.fn(() => mock.state),
    onHistoryChange: vi.fn((listener: (history: { canUndo: boolean; canRedo: boolean }) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    readViews: vi.fn(() => views),
    onViewsChange: vi.fn((listener: (next: typeof views) => void) => {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    }),
    addView: vi.fn(),
    removeView: vi.fn(),
    /** A view arrived in the shared project, as when someone else created it. */
    setViews(next: typeof views) {
      views = next;
      viewListeners.forEach((listener) => listener(views));
    },
    /** The shared history changes, e.g. because the user did something. */
    setHistory(canUndo: boolean, canRedo: boolean) {
      mock.state = { canUndo, canRedo };
      listeners.forEach((listener) => listener(mock.state));
    },
  };
  return mock;
}

function renderCanvas(props: Partial<React.ComponentProps<typeof FlowCanvas>> = {}) {
  const ref = createRef<any>();
  render(<FlowCanvas ref={ref} {...props} />);
  const ids = (items: { id: string }[]) => items.map((i) => i.id);
  return { ref, nodeIds: () => ids(ref.current.getNodes()), edgeIds: () => ids(ref.current.getEdges()) };
}

beforeEach(() => {
  initial.canUndo = false;
  initial.canRedo = false;
  initial.undo = null;
  initial.nodes = [box(1, 0, 0), box(2, 100, 0), box(3, 200, 0)];
  initial.edges = [reaction(1, 2), reaction(2, 3)];
  localStorage.clear();
});

describe('showing the changes of other users', () => {
  it('removes the box of a metamodel with its relations', () => {
    const { ref, nodeIds, edgeIds } = renderCanvas();

    act(() => ref.current.removeEcoreFileBySourceId(2));

    expect(nodeIds()).toEqual(['ecore-1', 'ecore-3']);
    expect(edgeIds()).toEqual([]);
  });

  it('does nothing for a metamodel that is not on the canvas', () => {
    const { ref, nodeIds, edgeIds } = renderCanvas();

    act(() => ref.current.removeEcoreFileBySourceId(9));

    expect(nodeIds()).toHaveLength(3);
    expect(edgeIds()).toHaveLength(2);
  });

  it('moves boxes', () => {
    const { ref } = renderCanvas();

    act(() => ref.current.setEcorePositions(new Map([[2, { x: 7, y: 8 }]])));

    expect(ref.current.getNodes().find((n: Node) => n.id === 'ecore-2').position).toEqual({ x: 7, y: 8 });
    expect(ref.current.getNodes().find((n: Node) => n.id === 'ecore-1').position).toEqual({ x: 0, y: 0 });
  });

  it('adds a relation, changes its reaction file and removes it', () => {
    const { ref, edgeIds } = renderCanvas();

    act(() => ref.current.upsertReactionRelation({ sourceId: 1, targetId: 3, reactionFileId: 40 }));
    const added = ref.current.getEdges().find((e: Edge) => e.source === 'ecore-1' && e.target === 'ecore-3');
    expect(added).toMatchObject({ type: 'reactions', data: { reactionFileId: 40 } });

    act(() => ref.current.upsertReactionRelation({ sourceId: 1, targetId: 3, reactionFileId: 41 }));
    expect(ref.current.getEdges().filter((e: Edge) => e.target === 'ecore-3' && e.source === 'ecore-1')).toHaveLength(1);
    expect(ref.current.getEdges().find((e: Edge) => e.id === added.id).data.reactionFileId).toBe(41);

    act(() => ref.current.removeReactionRelation(1, 3));
    expect(edgeIds()).toEqual(['edge-1-2', 'edge-2-3']);
  });

  it('shows a relation to a box that was added a moment before, once that box is on the canvas', () => {
    const { ref } = renderCanvas();

    act(() => {
      ref.current.addEcoreFile('M4.ecore', '<ecore:EPackage name="m4"/>', { metaModelId: 4, metaModelSourceId: 4, fromServerLoad: true });
    });
    act(() => ref.current.upsertReactionRelation({ sourceId: 1, targetId: 4, reactionFileId: 50 }));

    expect(ref.current.getEdges().some((e: Edge) => e.source === 'ecore-1' && e.target === 'ecore-4')).toBe(true);
  });

  it('puts a box that was added exactly where the other user put it, and leaves the selection alone', () => {
    const onEcoreFileSelect = vi.fn();
    const { ref } = renderCanvas({ onEcoreFileSelect });

    act(() => {
      ref.current.addEcoreFile('M4.ecore', '<ecore:EPackage name="m4"/>', {
        metaModelId: 4,
        metaModelSourceId: 4,
        displayName: 'M4',
        fromServerLoad: true,
        position: { x: 100, y: 0 }, // where box 2 is
        exactPosition: true,
        keepSelection: true,
      });
    });

    expect(ref.current.getNodes().find((n: Node) => n.id === 'ecore-4').position).toEqual({ x: 100, y: 0 });
    expect(onEcoreFileSelect).not.toHaveBeenCalled();
  });

  it('shows them to a viewer, whose canvas cannot be edited', () => {
    const { ref, nodeIds } = renderCanvas({ readOnly: true });

    act(() => ref.current.removeEcoreFileBySourceId(3));

    expect(nodeIds()).toEqual(['ecore-1', 'ecore-2']);
  });

  it('moves a box that is added by the user to a free place, as before', () => {
    const { ref } = renderCanvas();

    act(() => {
      ref.current.addEcoreFile('M4.ecore', '<ecore:EPackage name="m4"/>', { metaModelId: 4, metaModelSourceId: 4, position: { x: 100, y: 0 } });
    });

    expect(ref.current.getNodes().find((n: Node) => n.id === 'ecore-4').position).not.toEqual({ x: 100, y: 0 });
  });
});

describe('meta model groups', () => {
  afterEach(() => localStorage.clear());

  it('are shared with the project, and the canvas takes over the groups of others without sending them back', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, vsumId: '42' });

    let groupId: string | undefined;
    act(() => { groupId = ref.current.groupLibraryMetaModels(1, [1, 2]); });

    expect(collaboration.pushMetaModelGroups).toHaveBeenCalledTimes(1);
    expect(collaboration.pushMetaModelGroups.mock.calls[0][0]).toEqual([
      { id: groupId, primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true },
    ]);

    act(() => ref.current.replaceMetaModelGroups([]));
    expect(collaboration.pushMetaModelGroups).toHaveBeenCalledTimes(1);
  });

  it('are handed to the page to be saved right away when there is no collaboration, but not by a viewer', () => {
    const onMetaModelGroupsChange = vi.fn();
    const { ref } = renderCanvas({ vsumId: '42', onMetaModelGroupsChange });
    act(() => { ref.current.groupLibraryMetaModels(1, [1, 2]); });
    expect(onMetaModelGroupsChange).toHaveBeenCalledTimes(1);

    const viewerChange = vi.fn();
    const viewer = renderCanvas({ vsumId: '43', readOnly: true, onMetaModelGroupsChange: viewerChange });
    act(() => { viewer.ref.current.groupLibraryMetaModels(1, [1, 2]); });
    expect(viewerChange).not.toHaveBeenCalled();
  });

  it('are not handed to the page when they are shared through the project', () => {
    const onMetaModelGroupsChange = vi.fn();
    const { ref } = renderCanvas({ collaboration: collaborationMock(), vsumId: '42', onMetaModelGroupsChange });
    act(() => { ref.current.groupLibraryMetaModels(1, [1, 2]); });
    expect(onMetaModelGroupsChange).not.toHaveBeenCalled();
  });

  it('get boxes of their own when added at once, as with a meta model and its dependencies', () => {
    const { ref } = renderCanvas({ vsumId: '42' });

    act(() => {
      for (const id of [11, 12, 13]) {
        ref.current.addEcoreFile(`M${id}.ecore`, `<ecore:EPackage name="m${id}"/>`, { metaModelId: id, metaModelSourceId: id });
      }
    });

    const positions = ['ecore-11', 'ecore-12', 'ecore-13']
      .map(id => ref.current.getNodes().find((n: Node) => n.id === id).position);
    expect(new Set(positions.map(p => `${p.x},${p.y}`)).size).toBe(3);
  });

  it('are not written into the project by a viewer', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, vsumId: '42', readOnly: true });

    act(() => { ref.current.groupLibraryMetaModels(1, [1, 2]); });

    expect(collaboration.pushMetaModelGroups).not.toHaveBeenCalled();
  });
});

describe('writing the changes of the user into the project', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does so once the canvas has been still for a moment', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => { vi.advanceTimersByTime(1000); });
    collaboration.pushLocalChanges.mockClear();

    act(() => ref.current.setEcorePositions(new Map([[1, { x: 50, y: 50 }]])));
    act(() => { vi.advanceTimersByTime(150); });
    expect(collaboration.pushLocalChanges).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(100); });

    expect(collaboration.pushLocalChanges).toHaveBeenCalledTimes(1);
  });

  it('waits while the canvas keeps changing, like during a drag', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => { vi.advanceTimersByTime(1000); });
    collaboration.pushLocalChanges.mockClear();

    for (let x = 1; x <= 10; x++) {
      act(() => ref.current.setEcorePositions(new Map([[1, { x, y: 0 }]])));
      act(() => { vi.advanceTimersByTime(100); });
    }
    expect(collaboration.pushLocalChanges).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(250); });

    expect(collaboration.pushLocalChanges).toHaveBeenCalledTimes(1);
  });

  it('keeps writing at short intervals while a box is dragged, so that others see it move', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => { vi.advanceTimersByTime(1000); });
    collaboration.pushLocalChanges.mockClear();

    // The user drags box 1 for about a second: the canvas changes every frame.
    for (let frame = 1; frame <= 60; frame++) {
      act(() => ref.current.loadDiagramData(
        ref.current.getNodes().map((n: Node) => (n.id === 'ecore-1' ? { ...n, dragging: true, position: { x: frame * 5, y: 0 } } : n)),
        ref.current.getEdges(),
      ));
      act(() => { vi.advanceTimersByTime(16); });
    }

    // About once per frame (16 ms) while the box is still held, and never more often than that.
    expect(collaboration.pushLocalChanges.mock.calls.length).toBeGreaterThanOrEqual(30);
    expect(collaboration.pushLocalChanges.mock.calls.length).toBeLessThanOrEqual(62);
  });

  it('writes the final position once the box is let go', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => { vi.advanceTimersByTime(1000); });
    act(() => ref.current.loadDiagramData(
      ref.current.getNodes().map((n: Node) => (n.id === 'ecore-1' ? { ...n, dragging: true, position: { x: 9, y: 9 } } : n)),
      ref.current.getEdges(),
    ));
    act(() => { vi.advanceTimersByTime(500); });
    collaboration.pushLocalChanges.mockClear();

    act(() => ref.current.loadDiagramData(
      ref.current.getNodes().map((n: Node) => (n.id === 'ecore-1' ? { ...n, dragging: false, position: { x: 10, y: 10 } } : n)),
      ref.current.getEdges(),
    ));
    act(() => { vi.advanceTimersByTime(300); });

    expect(collaboration.pushLocalChanges).toHaveBeenCalledTimes(1);
  });

  it('does not for a viewer, nor without collaboration', () => {
    const viewer = collaborationMock();
    const { ref } = renderCanvas({ collaboration: viewer, readOnly: true });
    act(() => ref.current.setEcorePositions(new Map([[1, { x: 50, y: 50 }]])));
    act(() => { vi.advanceTimersByTime(1000); });

    expect(viewer.pushLocalChanges).not.toHaveBeenCalled();
    expect(() => renderCanvas()).not.toThrow();
  });

  it('does not for changes that do not matter to the project, like selecting a box', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => { vi.advanceTimersByTime(1000); });
    collaboration.pushLocalChanges.mockClear();

    act(() => ref.current.loadDiagramData(
      ref.current.getNodes().map((n: Node) => ({ ...n, selected: true })),
      ref.current.getEdges(),
    ));
    act(() => { vi.advanceTimersByTime(1000); });

    expect(collaboration.pushLocalChanges).not.toHaveBeenCalled();
  });
});

describe('the shared VSUM circle', () => {
  const circle = { cx: 0, cy: 0, r: 300 };
  /** Whether a box (as large as the circle checks it) at this position lies inside the circle. */
  const inside = (p: { x: number; y: number }, c: { cx: number; cy: number; r: number }) =>
    [[0, 0], [280, 0], [0, 180], [280, 180]].every(([dx, dy]) => Math.hypot(p.x + dx - c.cx, p.y + dy - c.cy) <= c.r + 1);

  it('does not move boxes until the circle is confirmed as the shared one', () => {
    initial.nodes = [box(1, 0, 0), box(2, 2000, 0)];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, canvasMode: 'views' });

    act(() => ref.current.setVsumCircle(circle, false));
    expect(ref.current.getNodes().find((n: Node) => n.id === 'ecore-2').position).toEqual({ x: 2000, y: 0 });
  });

  it('places a box the user adds inside the circle, so that the circle does not grow', () => {
    initial.nodes = [];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    const far = { cx: 5000, cy: 5000, r: 400 };
    act(() => ref.current.setVsumCircle(far, true));
    collaboration.pushVsumCircle.mockClear();

    act(() => {
      ref.current.addEcoreFile('M4.ecore', '<ecore:EPackage name="m4"/>', { metaModelId: 4, metaModelSourceId: 4 });
    });

    expect(inside(ref.current.getNodes().find((n: Node) => n.id === 'ecore-4').position, far)).toBe(true);
    expect(collaboration.pushVsumCircle).not.toHaveBeenCalled();
  });
});

describe('views on the shared VSUM circle', () => {
  it('shows a view someone else added without reopening the project', async () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, vsumId: '9', canvasMode: 'views' });
    await waitFor(() => expect(ref.current.getViewTypes()).toEqual([]));

    act(() => {
      collaboration.setViews([{
        key: '4',
        backendId: 4,
        name: 'Wheel',
        description: '',
        fileStorageId: 55,
        metaModelIds: [1],
      }]);
    });

    await waitFor(() => {
      expect(ref.current.getViewTypes()).toEqual([
        expect.objectContaining({
          id: '4',
          label: 'Wheel',
          metaModelSourceIds: [1],
          linkedNodeIds: ['ecore-1'],
        }),
      ]);
    });
  });
});

describe('deleting', () => {
  /** Asks to remove a box, like the canvas does when its delete button is used, and confirms. */
  function removeBoxAndConfirm(sourceId: number) {
    const node = flow.props.nodes.find((n: Node) => n.id === `ecore-${sourceId}`);
    act(() => node.data.onRequestDelete(node.id));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  }

  it('a box tells the project, which then deletes the metamodel', () => {
    const collaboration = collaborationMock();
    const { ref, nodeIds } = renderCanvas({ collaboration });

    removeBoxAndConfirm(2);

    expect(collaboration.removeModels).toHaveBeenCalledTimes(1);
    expect(collaboration.removeModels).toHaveBeenCalledWith([2]);
    expect(nodeIds()).toEqual(['ecore-1', 'ecore-3']);
  });

  /** Selects a box like a click on it; `additive` like Shift/Cmd+click. */
  function select(sourceId: number, additive = false) {
    const node = flow.props.nodes.find((n: Node) => n.id === `ecore-${sourceId}`);
    act(() => node.data.onSelect(node.data.fileName, { additive }));
  }

  it('several selected boxes go with one confirmation, and the project is told once, so one undo brings them back', () => {
    const collaboration = collaborationMock();
    const onEcoreFileDelete = vi.fn();
    const { nodeIds, edgeIds } = renderCanvas({ collaboration, onEcoreFileDelete });
    select(1);
    select(3, true);

    act(() => { fireEvent.keyDown(document, { key: 'Delete' }); });
    expect(screen.getByText('Remove the 2 selected meta models from the canvas?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(nodeIds()).toEqual(['ecore-2']);
    expect(edgeIds()).toEqual([]);
    expect(collaboration.removeModels).toHaveBeenCalledTimes(1);
    expect(collaboration.removeModels).toHaveBeenCalledWith([1, 3]);
    expect(onEcoreFileDelete.mock.calls).toEqual([['ecore-1'], ['ecore-3']]);
  });

  it('the delete button of a selected box removes all selected boxes', () => {
    const { nodeIds } = renderCanvas();
    select(1);
    select(3, true);

    removeBoxAndConfirm(3);

    expect(nodeIds()).toEqual(['ecore-2']);
  });

  it('the delete button of a box outside the selection removes only that box', () => {
    const { nodeIds } = renderCanvas();
    select(1);
    select(3, true);

    removeBoxAndConfirm(2);

    expect(nodeIds()).toEqual(['ecore-1', 'ecore-3']);
  });

  it('does not let the flow library delete on its own key, which would skip the confirmation and the project', () => {
    renderCanvas({ collaboration: collaborationMock() });

    expect(flow.props.deleteKeyCode).toBeNull();
  });

  it('is only told once the user confirmed', () => {
    const collaboration = collaborationMock();
    const { ref, nodeIds } = renderCanvas({ collaboration });
    const node = flow.props.nodes.find((n: Node) => n.id === 'ecore-2');

    act(() => node.data.onRequestDelete(node.id));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(collaboration.removeModels).not.toHaveBeenCalled();
    expect(nodeIds()).toHaveLength(3);
  });

  it('a relation tells the project, with the library IDs of its metamodels', () => {
    initial.nodes = [box(1), { ...box(2), data: { ...box(2).data, metaModelId: 1002, metaModelSourceId: 2 } }];
    initial.edges = [reaction(1, 2, 30, { selected: true })];
    const collaboration = collaborationMock();
    renderCanvas({ collaboration });

    act(() => { fireEvent.keyDown(document, { key: 'Delete' }); });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(collaboration.removeRelation).toHaveBeenCalledWith(1, 2);
    expect(collaboration.removeModels).not.toHaveBeenCalled();
  });

  it('never happens because the canvas was emptied, as when another project is loaded', () => {
    const collaboration = collaborationMock();
    const { ref, nodeIds } = renderCanvas({ collaboration });

    act(() => ref.current.loadDiagramData([], []));

    expect(nodeIds()).toEqual([]);
    expect(collaboration.removeModels).not.toHaveBeenCalled();
    expect(collaboration.removeRelation).not.toHaveBeenCalled();
  });

  it('is not told for a viewer', () => {
    const collaboration = collaborationMock();
    renderCanvas({ collaboration, readOnly: true });
    const node = flow.props.nodes.find((n: Node) => n.id === 'ecore-2');

    act(() => node.data.onRequestDelete?.(node.id));

    expect(collaboration.removeModels).not.toHaveBeenCalled();
  });

  it('works as before without collaboration', () => {
    const { ref, nodeIds } = renderCanvas();

    removeBoxAndConfirm(2);

    expect(nodeIds()).toEqual(['ecore-1', 'ecore-3']);
  });
});

describe('undo', () => {
  it('is available as before without collaboration', () => {
    initial.canUndo = true;
    initial.canRedo = true;
    const onHistoryChange = vi.fn();

    renderCanvas({ onHistoryChange });

    expect(onHistoryChange).toHaveBeenLastCalledWith(true, true);
  });

  it('is off when it is disabled, since it would also undo what other users did', () => {
    initial.canUndo = true;
    initial.canRedo = true;
    const onHistoryChange = vi.fn();

    renderCanvas({ onHistoryChange, disableUndo: true });

    expect(onHistoryChange).toHaveBeenLastCalledWith(false, false);
  });

  it('is not done by the keyboard when it is disabled', () => {
    initial.canUndo = true;
    initial.undo = vi.fn().mockReturnValue(null);
    renderCanvas({ disableUndo: true });

    act(() => { fireEvent.keyDown(document, { key: 'z', metaKey: true }); });
    act(() => { fireEvent.keyDown(document, { key: 'z', ctrlKey: true }); });

    expect(initial.undo).not.toHaveBeenCalled();
  });

  it('is done by the keyboard otherwise', () => {
    initial.canUndo = true;
    initial.undo = vi.fn().mockReturnValue(null);
    renderCanvas();

    act(() => { fireEvent.keyDown(document, { key: 'z', ctrlKey: true }); });

    expect(initial.undo).toHaveBeenCalled();
  });
});

describe('undoing own changes', () => {
  it('uses the history of the shared project, not the snapshots of the canvas', () => {
    initial.canUndo = true;
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, disableUndo: true });

    expect(ref.current.canUndo).toBe(false);
    act(() => collaboration.setHistory(true, false));

    expect(ref.current.canUndo).toBe(true);
    expect(ref.current.canRedo).toBe(false);
    act(() => ref.current.undo());
    expect(collaboration.undo).toHaveBeenCalledTimes(1);
  });

  it('redoes in the shared project', () => {
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, disableUndo: true });
    act(() => collaboration.setHistory(false, true));

    expect(ref.current.canRedo).toBe(true);
    act(() => ref.current.redo());

    expect(collaboration.redo).toHaveBeenCalledTimes(1);
  });

  it('starts with what the project already has to undo', () => {
    const collaboration = collaborationMock();
    collaboration.state = { canUndo: true, canRedo: true };
    const { ref } = renderCanvas({ collaboration, disableUndo: true });

    expect(ref.current.canUndo).toBe(true);
    expect(ref.current.canRedo).toBe(true);
  });

  it('tells the page what there is to undo and redo, for the buttons', () => {
    const collaboration = collaborationMock();
    const onHistoryChange = vi.fn();
    renderCanvas({ collaboration, disableUndo: true, onHistoryChange });

    act(() => collaboration.setHistory(true, false));

    expect(onHistoryChange).toHaveBeenLastCalledWith(true, false);
  });

  it('is done with Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z', () => {
    const collaboration = collaborationMock();
    renderCanvas({ collaboration, disableUndo: true });
    act(() => collaboration.setHistory(true, true));

    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true, shiftKey: true });

    expect(collaboration.undo).toHaveBeenCalledTimes(1);
    expect(collaboration.redo).toHaveBeenCalledTimes(1);
  });

  it('is not possible for a viewer', () => {
    const collaboration = collaborationMock();
    collaboration.state = { canUndo: true, canRedo: true };
    const { ref } = renderCanvas({ collaboration, disableUndo: true, readOnly: true });

    expect(ref.current.canUndo).toBe(false);
    act(() => ref.current.undo());
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });

    expect(collaboration.undo).not.toHaveBeenCalled();
  });

  it('stops listening to the project when the canvas goes away', () => {
    const collaboration = collaborationMock();
    const { unmount } = render(<FlowCanvas collaboration={collaboration} disableUndo />);
    const stop = collaboration.onHistoryChange.mock.results[0].value as () => boolean;

    unmount();

    expect(stop).toBeDefined();
    expect(() => collaboration.setHistory(true, true)).not.toThrow();
  });

  it('marks the positions written while a box is dragged, so that the whole drag is one step', () => {
    vi.useFakeTimers();
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, disableUndo: true });
    act(() => { vi.advanceTimersByTime(1000); });
    collaboration.pushLocalChanges.mockClear();

    act(() => ref.current.loadDiagramData(
      ref.current.getNodes().map((n: Node) => (n.id === 'ecore-1' ? { ...n, dragging: true, position: { x: 5, y: 0 } } : n)),
      ref.current.getEdges(),
    ));
    act(() => { vi.advanceTimersByTime(100); });
    expect(collaboration.pushLocalChanges).toHaveBeenLastCalledWith({ dragging: true });

    act(() => ref.current.loadDiagramData(
      ref.current.getNodes().map((n: Node) => (n.id === 'ecore-1' ? { ...n, dragging: false, position: { x: 9, y: 0 } } : n)),
      ref.current.getEdges(),
    ));
    act(() => { vi.advanceTimersByTime(300); });

    expect(collaboration.pushLocalChanges).toHaveBeenLastCalledWith({ dragging: false });
    vi.useRealTimers();
  });
});

describe('deleted metamodels', () => {
  const deleted = {
    metaModels: [
      { sourceId: 2, name: 'Brake', position: { x: 100, y: 0 } },
      { sourceId: 4, name: 'Seat', position: null },
    ],
    relations: [{ sourceId: 1, targetId: 2 }, { sourceId: 2, targetId: 4 }],
  };
  const drawnDeleted = () => flow.props.nodes.filter((n: Node) => n.type === 'deletedMetaModel');

  it('are drawn greyed out with their relations, apart from the nodes and edges of the canvas', () => {
    initial.nodes = [box(1, 0, 0), box(3, 200, 0)];
    initial.edges = [];
    const { ref, nodeIds, edgeIds } = renderCanvas({ collaboration: collaborationMock() });

    act(() => ref.current.setDeletedMetaModels(deleted));

    expect(drawnDeleted().map((n: Node) => [n.id, n.data.name, n.draggable, n.selectable, n.connectable])).toEqual([
      ['deleted-metamodel-2', 'Brake', true, false, false],
      ['deleted-metamodel-4', 'Seat', true, false, false],
    ]);
    expect(drawnDeleted()[0].position).toEqual({ x: 100, y: 0 });
    // Without a position in the project, a deleted metamodel gets a free place.
    expect(drawnDeleted()[1].position).not.toEqual(drawnDeleted()[0].position);
    expect(flow.props.edges.filter((e: Edge) => e.type === 'deletedRelation').map((e: Edge) => [e.source, e.target])).toEqual([
      ['ecore-1', 'deleted-metamodel-2'],
      ['deleted-metamodel-2', 'deleted-metamodel-4'],
    ]);
    // Saving, building, views and the project read the canvas's own nodes and edges, without them.
    expect(nodeIds()).toEqual(['ecore-1', 'ecore-3']);
    expect(edgeIds()).toEqual([]);
  });

  it('are replaced as a whole', () => {
    const { ref } = renderCanvas({ collaboration: collaborationMock() });
    act(() => ref.current.setDeletedMetaModels(deleted));

    act(() => ref.current.setDeletedMetaModels({ metaModels: [{ sourceId: 5, name: 'Door', position: { x: 1, y: 1 } }], relations: [] }));

    expect(drawnDeleted().map((n: Node) => n.id)).toEqual(['deleted-metamodel-5']);
    expect(flow.props.edges.some((e: Edge) => e.type === 'deletedRelation')).toBe(false);
  });

  it('can be restored by a user who may change the project', () => {
    initial.nodes = [box(1, 0, 0)];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => ref.current.setDeletedMetaModels(deleted));

    act(() => drawnDeleted()[0].data.actions.onRestore(2));

    expect(collaboration.restoreModel).toHaveBeenCalledWith(2);
  });

  it('are deleted for good only once the user confirmed', () => {
    initial.nodes = [box(1, 0, 0)];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => ref.current.setDeletedMetaModels(deleted));

    act(() => drawnDeleted()[0].data.actions.onRequestDeletePermanently(2, 'Brake'));
    expect(screen.getByText(/Delete "Brake" permanently\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(collaboration.deleteModelPermanently).not.toHaveBeenCalled();

    act(() => drawnDeleted()[0].data.actions.onRequestDeletePermanently(2, 'Brake'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(collaboration.deleteModelPermanently).toHaveBeenCalledWith(2);
  });

  it('are dragged by a user who may change the project, and where they are let go is written into the project once', () => {
    initial.nodes = [box(1, 0, 0)];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration });
    act(() => ref.current.setDeletedMetaModels(deleted));
    expect(drawnDeleted()[0].draggable).toBe(true);

    act(() => flow.props.onNodesChange([{ id: 'deleted-metamodel-2', type: 'position', position: { x: 150, y: 10 }, dragging: true }]));
    act(() => flow.props.onNodesChange([{ id: 'deleted-metamodel-2', type: 'position', position: { x: 180, y: 20 }, dragging: true }]));
    expect(drawnDeleted()[0].position).toEqual({ x: 180, y: 20 });
    // The project's positions don't take it away from under the pointer.
    act(() => ref.current.setDeletedMetaModels(deleted));
    expect(drawnDeleted()[0].position).toEqual({ x: 180, y: 20 });
    expect(collaboration.moveDeletedModels).not.toHaveBeenCalled();

    act(() => flow.props.onNodesChange([{ id: 'deleted-metamodel-2', type: 'position', dragging: false }]));

    expect(collaboration.moveDeletedModels).toHaveBeenCalledTimes(1);
    expect(collaboration.moveDeletedModels).toHaveBeenCalledWith(new Map([[2, { x: 180, y: 20 }]]));
    expect(ref.current.getNodes().map((n: Node) => n.id)).toEqual(['ecore-1']);
  });

  it('are deleted again after being restored, and come back greyed out', () => {
    initial.nodes = [box(1, 0, 0)];
    initial.edges = [];
    const collaboration = collaborationMock();
    const { ref, nodeIds } = renderCanvas({ collaboration });
    act(() => ref.current.setDeletedMetaModels(deleted));
    act(() => drawnDeleted()[0].data.actions.onRestore(2));
    expect(collaboration.restoreModel).toHaveBeenCalledWith(2);
    // What the project then shows on the canvas: the box is back, and no longer deleted.
    act(() => {
      ref.current.addEcoreFile('M2.ecore', '<ecore:EPackage name="m2"/>', {
        metaModelId: 102, metaModelSourceId: 2, displayName: 'Brake', fromServerLoad: true, keepSelection: true,
        position: { x: 100, y: 0 }, exactPosition: true,
      });
      ref.current.setDeletedMetaModels({ metaModels: [deleted.metaModels[1]], relations: [] });
    });
    expect(drawnDeleted().map((n: Node) => n.id)).toEqual(['deleted-metamodel-4']);

    const restored = flow.props.nodes.find((n: Node) => n.id === 'ecore-102');
    act(() => restored.data.onRequestDelete(restored.id));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(collaboration.removeModels).toHaveBeenCalledWith([2]);
    expect(nodeIds()).toEqual(['ecore-1']);
    act(() => ref.current.setDeletedMetaModels(deleted));

    expect(drawnDeleted().map((n: Node) => n.id)).toEqual(['deleted-metamodel-2', 'deleted-metamodel-4']);
  });

  it('are shown to a viewer without any action', () => {
    initial.nodes = [box(1, 0, 0)];
    const { ref } = renderCanvas({ collaboration: collaborationMock(), readOnly: true });

    act(() => ref.current.setDeletedMetaModels(deleted));

    expect(drawnDeleted()).toHaveLength(2);
    expect(drawnDeleted().every((n: Node) => n.data.actions === undefined)).toBe(true);
    expect(drawnDeleted().every((n: Node) => n.draggable === false)).toBe(true);
  });

  it('cannot be moved by a viewer', () => {
    initial.nodes = [box(1, 0, 0)];
    const collaboration = collaborationMock();
    const { ref } = renderCanvas({ collaboration, readOnly: true });
    act(() => ref.current.setDeletedMetaModels(deleted));

    act(() => flow.props.onNodesChange([{ id: 'deleted-metamodel-2', type: 'position', position: { x: 150, y: 10 }, dragging: true }]));
    act(() => flow.props.onNodesChange([{ id: 'deleted-metamodel-2', type: 'position', dragging: false }]));

    expect(drawnDeleted()[0].position).toEqual({ x: 100, y: 0 });
    expect(collaboration.moveDeletedModels).not.toHaveBeenCalled();
  });

  it('are hidden while the reaction view shows the classes', () => {
    initial.nodes = [box(1, 0, 0)];
    const { ref } = renderCanvas({ collaboration: collaborationMock(), addReactionMode: true });

    act(() => ref.current.setDeletedMetaModels(deleted));

    expect(drawnDeleted().every((n: Node) => n.hidden)).toBe(true);
  });
});
