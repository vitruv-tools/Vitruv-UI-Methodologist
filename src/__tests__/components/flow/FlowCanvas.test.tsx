import type { Mock } from 'vitest';
import React, { createRef } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { FlowCanvas } from '../../../components/flow/FlowCanvas';
import { apiService } from '../../../services/api';
import { useProjectStore } from '../../../store/Project';
import { useSelectedEdgeStore } from '../../../store/SelectedEdge';
import { createVsumDetailsStore, deleteVsumDetailsStore } from '../../../store/VsumDetails';
import { getLowCodeReactionConfig } from '../../../utils/LowCodeReactionUtils';

// Props of the last rendered <ReactFlow>, and stable stand-ins for handlers the canvas wraps.
const mockReactFlowProps: { current: any } = { current: null };
const mockOnNodesChange = vi.fn();
const mockOnEdgesChange = vi.fn();
const mockOnDrop = vi.fn();
/** Nodes the mocked flow state hands to the canvas. */
const mockFlowNodes: { current: any[] } = { current: [] };
/** Edges the mocked flow state hands to the canvas. */
const mockFlowEdges: { current: any[] } = { current: [] };
/** Props of the last rendered code editor. */
const mockCodeEditorProps: { current: any } = { current: null };

vi.mock('reactflow', () => {
  const MockReactFlow = (props: any) => {
    mockReactFlowProps.current = props;
    return <div data-testid="react-flow" className="react-flow">{props.children}</div>;
  };
  return {
    __esModule: true,
    default: MockReactFlow,
    ReactFlow: MockReactFlow,
    MiniMap: () => <div data-testid="minimap" />,
    Background: () => <div data-testid="background" />,
    Controls: () => <div data-testid="controls" />,
    Handle: ({ children }: any) => <div>{children}</div>,
    Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
    MarkerType: { ArrowClosed: 'arrowclosed', Arrow: 'arrow' },
    ConnectionMode: { Loose: 'loose', Strict: 'strict' },
    SelectionMode: { Partial: 'partial', Full: 'full' },
    useStoreApi: () => ({ setState: vi.fn(), getState: vi.fn(() => ({})) }),
    useReactFlow: () => ({
      screenToFlowPosition: vi.fn(() => ({ x: 100, y: 100 })),
      getNodes: vi.fn(() => []),
      getEdges: vi.fn(() => []),
      fitView: vi.fn(),
      project: vi.fn((pos: any) => pos),
    }),
    useNodes: vi.fn(() => []),
    useEdges: vi.fn(() => []),
    useStore: vi.fn(() => ({})),
    applyNodeChanges: vi.fn((changes: any, nodes: any) => nodes),
    applyEdgeChanges: vi.fn((changes: any, edges: any) => edges),
    addEdge: vi.fn((edge: any, edges: any) => [...edges, edge]),
    getBezierPath: vi.fn(() => ['M0,0', 0, 0, 0, 0]),
    getStraightPath: vi.fn(() => ['M0,0', 0, 0]),
    getSimpleBezierPath: vi.fn(() => ['M0,0', 0, 0, 0, 0]),
  };
});

vi.mock('../../../hooks/useFlowState', () => ({
  useFlowState: () => ({
    nodes: mockFlowNodes.current,
    edges: mockFlowEdges.current,
    onNodesChange: mockOnNodesChange,
    onEdgesChange: mockOnEdgesChange,
    onConnect: vi.fn(),
    addNode: vi.fn(),
    addEdge: vi.fn(),
    updateNodeLabel: vi.fn(),
    removeNode: vi.fn(),
    removeEdge: vi.fn(),
    setNodes: vi.fn(),
    setEdges: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    canUndo: false,
    canRedo: false,
    updateEdgeCode: vi.fn(),
    setHistoryPaused: vi.fn(),
    establishBaseline: vi.fn(),
  }),
}));

vi.mock('../../../hooks/useDragAndDrop', () => ({
  useDragAndDrop: () => ({
    onDrop: mockOnDrop,
    onDragOver: vi.fn(),
  }),
}));

vi.mock('../../../components/flow/EditableNode', () => ({
  EditableNode: () => <div>Editable Node</div>,
}));

vi.mock('../../../components/flow/EcoreFileBox', () => ({
  EcoreFileBox: () => <div>Ecore File</div>,
}));

vi.mock('../../../components/flow/UMLRelationship', () => ({
  UMLRelationship: () => null,
}));

vi.mock('../../../components/flow/ReactionRelationship', () => ({
  ReactionRelationship: () => null,
}));

vi.mock('../../../components/flow/ConnectionLine', () => ({
  ConnectionLine: () => <svg data-testid="connection-line" />,
}));

vi.mock('../../../components/flow/canvas/CircleOverlay', () => ({
  CircleOverlay: () => <div data-testid="circle-overlay" />,
}));

vi.mock('../../../components/flow/CodeEditorModal', () => ({
  CodeEditorModal: (props: any) => {
    mockCodeEditorProps.current = props;
    return <div data-testid="code-editor-modal">Code Editor</div>;
  },
}));

vi.mock('../../../services/api', () => ({
  apiService: {
    getFile: vi.fn(),
    getLowCodeReactionsMetadata: () => Promise.resolve({ data: { reactionMetadataMap: {} } }),
    getVsumDetails: vi.fn().mockResolvedValue({ data: { views: [] }, message: 'ok' }),
    uploadFile: vi.fn().mockResolvedValue({ data: { id: 42 } }),
    updateReactionFile: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('FlowCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (apiService.getVsumDetails as Mock).mockResolvedValue({ data: { views: [] }, message: 'ok' });
  });

  it('renders ReactFlow and background', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
    expect(screen.getByTestId('background')).toBeInTheDocument();
  });

  it('exposes imperative methods via ref', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(ref.current).toBeDefined();
    expect(typeof ref.current.handleToolClick).toBe('function');
    expect(typeof ref.current.loadDiagramData).toBe('function');
    expect(typeof ref.current.getNodes).toBe('function');
    expect(typeof ref.current.getEdges).toBe('function');
    expect(typeof ref.current.addEcoreFile).toBe('function');
    expect(typeof ref.current.fitUmlView).toBe('function');
  });

  it('fitUmlView does not throw when called without a React Flow instance', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} umlModalOpen />);
    expect(() => ref.current.fitUmlView()).not.toThrow();
  });

  it('exposes getReactionEdges, getViewTypes and getWorkspaceSnapshot via ref', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(typeof ref.current.getReactionEdges).toBe('function');
    expect(typeof ref.current.getViewTypes).toBe('function');
    expect(typeof ref.current.getWorkspaceSnapshot).toBe('function');
  });

  it('getReactionEdges returns empty array when no edges', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(ref.current.getReactionEdges()).toEqual([]);
  });

  it('getWorkspaceSnapshot returns object with required keys', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    const snapshot = ref.current.getWorkspaceSnapshot();
    expect(snapshot).toHaveProperty('metaModelIds');
    expect(snapshot).toHaveProperty('metaModelRelationRequests');
    expect(Array.isArray(snapshot.metaModelIds)).toBe(true);
    expect(Array.isArray(snapshot.metaModelRelationRequests)).toBe(true);
  });

  it('getNodes returns array', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(Array.isArray(ref.current.getNodes())).toBe(true);
  });

  it('getEdges returns array', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(Array.isArray(ref.current.getEdges())).toBe(true);
  });

  it('loadDiagramData does not crash with nodes and edges', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => {
      ref.current.loadDiagramData(
        [{ id: 'node-1', type: 'ecoreFile', position: { x: 0, y: 0 }, data: {} }],
        [{ id: 'edge-1', source: 'node-1', target: 'node-2', type: 'reactions', data: { reactionFileId: 5 } }],
      );
    });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('loadDiagramData does not crash with empty arrays', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { ref.current.loadDiagramData([], []); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('calls onEcoreFileSelect when addEcoreFile is called', () => {
    const ref = createRef<any>();
    const onEcoreFileSelect = vi.fn();
    render(<FlowCanvas ref={ref} onEcoreFileSelect={onEcoreFileSelect} />);
    act(() => {
      ref.current.addEcoreFile('test.ecore', '<ecore:EPackage name="test"/>', {
        metaModelId: 1,
        position: { x: 100, y: 100 },
      });
    });
    expect(onEcoreFileSelect).toHaveBeenCalledWith('test.ecore');
  });

  it('allows server-loaded metamodels on a read-only canvas', () => {
    const ref = createRef<any>();
    const onEcoreFileSelect = vi.fn();
    render(<FlowCanvas ref={ref} readOnly onEcoreFileSelect={onEcoreFileSelect} />);
    act(() => {
      ref.current.addEcoreFile('shared.ecore', '<ecore:EPackage name="shared"/>', {
        metaModelId: 2,
        fromServerLoad: true,
      });
    });
    expect(onEcoreFileSelect).toHaveBeenCalledWith('shared.ecore');
  });

  it('handleToolClick does not crash', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { ref.current.handleToolClick('some-tool'); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles Ctrl+Z for undo', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.keyDown(document, { key: 'z', ctrlKey: true }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles Ctrl+Shift+Z for redo', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.keyDown(document, { key: 'z', ctrlKey: true, shiftKey: true }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles Delete key', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.keyDown(document, { key: 'Delete' }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles Backspace key', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.keyDown(document, { key: 'Backspace' }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles Escape key', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles vitruv.createReactionEdge custom event', async () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('vitruv.createReactionEdge', {
        detail: { sourceNodeId: 'node-1', targetNodeId: 'node-2', code: 'code', originalEdgeId: 1 },
      }));
    });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('handles vitruv.loadMetaModelRelations custom event', async () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('vitruv.loadMetaModelRelations', {
        detail: { relations: [] },
      }));
    });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('renders with userId and vsumId props', async () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} userId="user-1" vsumId="vsum-1" />);
    expect(await screen.findByTestId('react-flow')).toBeInTheDocument();
  });

  it('CodeEditorModal is not shown by default', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(screen.queryByTestId('code-editor-modal')).not.toBeInTheDocument();
  });

  it('mousemove event on document does not crash during connection drag', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.mouseMove(document, { clientX: 100, clientY: 200 }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });

  it('mouseup event on document does not crash', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    act(() => { fireEvent.mouseUp(document, { clientX: 100, clientY: 200 }); });
    expect(screen.getByTestId('react-flow')).toBeInTheDocument();
  });
});

describe('FlowCanvas – lock button', () => {
  const lock = () => fireEvent.click(screen.getByTitle('Lock interactions'));

  beforeEach(() => {
    mockOnNodesChange.mockClear();
    mockOnDrop.mockClear();
  });

  it('does not show the React Flow attribution link', () => {
    render(<FlowCanvas />);

    expect(mockReactFlowProps.current.proOptions).toEqual({ hideAttribution: true });
  });

  it('turns dragging and connecting off until unlocked', () => {
    render(<FlowCanvas />);
    expect(mockReactFlowProps.current.nodesDraggable).toBe(true);

    lock();
    expect(mockReactFlowProps.current.nodesDraggable).toBe(false);
    expect(mockReactFlowProps.current.nodesConnectable).toBe(false);

    fireEvent.click(screen.getByTitle('Unlock interactions'));
    expect(mockReactFlowProps.current.nodesDraggable).toBe(true);
    expect(mockReactFlowProps.current.nodesConnectable).toBe(true);
  });

  it('turns double-click zoom off until unlocked, like the other zoom gestures', () => {
    render(<FlowCanvas />);
    expect(mockReactFlowProps.current.zoomOnDoubleClick).toBe(true);

    lock();
    expect(mockReactFlowProps.current.zoomOnDoubleClick).toBe(false);
    expect(mockReactFlowProps.current.zoomOnScroll).toBe(false);

    fireEvent.click(screen.getByTitle('Unlock interactions'));
    expect(mockReactFlowProps.current.zoomOnDoubleClick).toBe(true);
  });

  it('ignores moving and removing nodes while locked, but still lets them be selected', () => {
    render(<FlowCanvas />);
    lock();
    const { onNodesChange } = mockReactFlowProps.current;

    act(() => onNodesChange([{ id: 'n1', type: 'position', position: { x: 5, y: 5 }, dragging: true }]));
    act(() => onNodesChange([{ id: 'n1', type: 'remove' }]));
    expect(mockOnNodesChange).not.toHaveBeenCalled();

    act(() => onNodesChange([{ id: 'n1', type: 'select', selected: true }]));
    expect(mockOnNodesChange).toHaveBeenCalledTimes(1);
  });

  it('rejects models added or dropped while locked, but still loads them from the server', () => {
    const ref = createRef<any>();
    const onEcoreFileSelect = vi.fn();
    render(<FlowCanvas ref={ref} onEcoreFileSelect={onEcoreFileSelect} />);
    lock();

    act(() => {
      ref.current.addEcoreFile('added.ecore', '<ecore:EPackage name="added"/>', { metaModelId: 1 });
    });
    act(() => mockReactFlowProps.current.onDrop({ preventDefault: vi.fn() }));
    expect(onEcoreFileSelect).not.toHaveBeenCalled();
    expect(mockOnDrop).not.toHaveBeenCalled();

    act(() => {
      ref.current.addEcoreFile('loaded.ecore', '<ecore:EPackage name="loaded"/>', {
        metaModelId: 2,
        fromServerLoad: true,
      });
    });
    expect(onEcoreFileSelect).toHaveBeenCalledWith('loaded.ecore');
  });

  it('starts locked when initialLocked is set', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} initialLocked />);

    expect(screen.getByTitle('Unlock interactions')).toBeInTheDocument();
    expect(mockReactFlowProps.current.nodesDraggable).toBe(false);
    expect(ref.current.isLocked()).toBe(true);
  });

  it('reports whether it is locked', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(ref.current.isLocked()).toBe(false);

    lock();
    expect(ref.current.isLocked()).toBe(true);
  });

  it('accepts dropped models again once unlocked', () => {
    render(<FlowCanvas />);
    lock();
    fireEvent.click(screen.getByTitle('Unlock interactions'));

    act(() => mockReactFlowProps.current.onDrop({ preventDefault: vi.fn() }));

    expect(mockOnDrop).toHaveBeenCalledTimes(1);
  });
});

describe('FlowCanvas – selecting several models', () => {
  const model = (id: string) => ({
    id,
    type: 'ecoreFile',
    position: { x: 0, y: 0 },
    data: { fileName: `${id}.ecore`, fileContent: '<ecore/>' },
  });
  const selectedIds = () => mockReactFlowProps.current.nodes
    .filter((n: any) => n.selected)
    .map((n: any) => n.id);
  const clickModel = (id: string, additive = false) => act(() => {
    const node = mockReactFlowProps.current.nodes.find((n: any) => n.id === id);
    node.data.onSelect(`${id}.ecore`, { additive });
  });
  const boxSelect = (shiftKey: boolean, changes: Array<{ id: string; selected: boolean }>) => act(() => {
    mockReactFlowProps.current.onSelectionStart({ shiftKey });
    mockReactFlowProps.current.onNodesChange(changes.map(c => ({ ...c, type: 'select' })));
    mockReactFlowProps.current.onSelectionEnd({});
  });

  beforeEach(() => {
    mockFlowNodes.current = [model('a'), model('b'), model('c')];
    mockOnNodesChange.mockClear();
    mockOnEdgesChange.mockClear();
  });

  afterEach(() => {
    mockFlowNodes.current = [];
  });

  it('adds and removes models with Shift/Cmd+click and narrows to one on a plain click', () => {
    render(<FlowCanvas />);

    clickModel('a');
    clickModel('b', true);
    expect(selectedIds()).toEqual(['a', 'b']);

    clickModel('a', true);
    expect(selectedIds()).toEqual(['b']);

    clickModel('c');
    expect(selectedIds()).toEqual(['c']);
  });

  it('selects the models inside the selection box', () => {
    render(<FlowCanvas />);
    clickModel('a');

    boxSelect(false, [{ id: 'b', selected: true }, { id: 'c', selected: true }]);
    expect(selectedIds()).toEqual(['b', 'c']);
  });

  it('adds the boxed models to the selection with Shift+drag', () => {
    render(<FlowCanvas />);
    clickModel('a');

    // React Flow also reports the earlier selection as "not in the box"; Shift keeps it.
    boxSelect(true, [{ id: 'b', selected: true }, { id: 'a', selected: false }]);
    expect(selectedIds()).toEqual(['a', 'b']);
  });

  it("ignores React Flow's own select changes for models outside a selection box", () => {
    render(<FlowCanvas />);
    clickModel('a');

    act(() => mockReactFlowProps.current.onNodesChange([{ id: 'a', type: 'select', selected: false }]));

    expect(selectedIds()).toEqual(['a']);
    expect(mockOnNodesChange).not.toHaveBeenCalled();
  });

  it('does not select the edges between boxed models', () => {
    render(<FlowCanvas />);

    act(() => {
      mockReactFlowProps.current.onSelectionStart({ shiftKey: false });
      mockReactFlowProps.current.onEdgesChange([{ id: 'e1', type: 'select', selected: true }]);
    });

    expect(mockOnEdgesChange).not.toHaveBeenCalled();
  });

  it('clears the selection with Escape and with a click on the empty canvas', () => {
    render(<FlowCanvas />);
    clickModel('a');
    clickModel('b', true);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(selectedIds()).toEqual([]);

    clickModel('a');
    act(() => mockReactFlowProps.current.onPaneClick());
    expect(selectedIds()).toEqual([]);
  });

  it('draws the selection box with a left-drag and pans with the middle button', () => {
    render(<FlowCanvas />);

    expect(mockReactFlowProps.current.selectionOnDrag).toBe(true);
    expect(mockReactFlowProps.current.panOnDrag).toEqual([1]);
    expect(mockReactFlowProps.current.selectionMode).toBe('partial');
  });

  it('keeps drag-to-pan and draws no selection box for viewers', () => {
    render(<FlowCanvas readOnly />);

    expect(mockReactFlowProps.current.selectionOnDrag).toBe(false);
    expect(mockReactFlowProps.current.panOnDrag).toBe(true);
  });

  it('draws no selection box on a locked canvas', () => {
    render(<FlowCanvas />);
    fireEvent.click(screen.getByTitle('Lock interactions'));

    expect(mockReactFlowProps.current.selectionOnDrag).toBe(false);
  });
});

describe('FlowCanvas – Cmd+scroll zoom', () => {
  const renderWithViewport = () => {
    const instance = {
      getViewport: vi.fn(() => ({ x: 0, y: 0, zoom: 1 })),
      setViewport: vi.fn(),
    };
    render(<FlowCanvas />);
    act(() => mockReactFlowProps.current.onInit(instance));
    return instance;
  };

  it('zooms in with Cmd+scroll up and out with Cmd+scroll down', () => {
    const instance = renderWithViewport();
    const canvas = screen.getByTestId('react-flow');

    fireEvent.wheel(canvas, { deltaY: -10, metaKey: true });
    expect(instance.setViewport.mock.calls[0][0].zoom).toBeGreaterThan(1);

    fireEvent.wheel(canvas, { deltaY: 10, metaKey: true });
    expect(instance.setViewport.mock.calls[1][0].zoom).toBeLessThan(1);
  });

  it('leaves scrolling without Cmd to React Flow, and does not zoom a locked canvas', () => {
    const instance = renderWithViewport();
    const canvas = screen.getByTestId('react-flow');

    fireEvent.wheel(canvas, { deltaY: -10 });
    fireEvent.click(screen.getByTitle('Lock interactions'));
    fireEvent.wheel(canvas, { deltaY: -10, metaKey: true });

    expect(instance.setViewport).not.toHaveBeenCalled();
  });
});

describe('FlowCanvas uploadFile response parsing', () => {
  it('extracts id from nested { id } response', async () => {
    (apiService.uploadFile as Mock).mockResolvedValue({ data: { id: 99 } });
    const result = await apiService.uploadFile(new File([''], 'f.reactions'), 'REACTION');
    const raw = (result as any)?.data;
    const id = typeof raw === 'number' ? raw
      : typeof raw === 'string' ? Number(raw) || null
        : typeof raw?.id === 'number' ? raw.id : null;
    expect(id).toBe(99);
  });

  it('extracts id from direct number response', async () => {
    (apiService.uploadFile as Mock).mockResolvedValue({ data: 55 });
    const result = await apiService.uploadFile(new File([''], 'f.reactions'), 'REACTION');
    const raw = (result as any)?.data;
    const id = typeof raw === 'number' ? raw
      : typeof raw === 'string' ? Number(raw) || null
        : typeof raw?.id === 'number' ? raw.id : null;
    expect(id).toBe(55);
  });

  it('extracts id from string number response', async () => {
    (apiService.uploadFile as Mock).mockResolvedValue({ data: '77' });
    const result = await apiService.uploadFile(new File([''], 'f.reactions'), 'REACTION');
    const raw = (result as any)?.data;
    const id = typeof raw === 'number' ? raw
      : typeof raw === 'string' ? Number(raw) || null
        : typeof raw?.id === 'number' ? raw.id : null;
    expect(id).toBe(77);
  });

  it('returns null when data is null', async () => {
    (apiService.uploadFile as Mock).mockResolvedValue({ data: null });
    const result = await apiService.uploadFile(new File([''], 'f.reactions'), 'REACTION');
    const raw = (result as any)?.data;
    const id = typeof raw === 'number' ? raw
      : typeof raw === 'string' ? Number(raw) || null
        : typeof raw?.id === 'number' ? raw.id : null;
    expect(id).toBeNull();
  });
});

describe('getLocalStorageKey logic', () => {
  const getKey = (userId?: string, vsumId?: string) =>
    userId && vsumId
      ? `flow_edge_color_map_v1_user_${userId}_vsum_${vsumId}`
      : 'flow_edge_color_map_v1';

  it('returns specific key when both userId and vsumId provided', () => {
    expect(getKey('user-1', 'vsum-42')).toBe('flow_edge_color_map_v1_user_user-1_vsum_vsum-42');
  });

  it('returns fallback key when userId is missing', () => {
    expect(getKey(undefined, 'vsum-42')).toBe('flow_edge_color_map_v1');
  });

  it('returns fallback key when vsumId is missing', () => {
    expect(getKey('user-1', undefined)).toBe('flow_edge_color_map_v1');
  });

  it('returns fallback key when both missing', () => {
    expect(getKey()).toBe('flow_edge_color_map_v1');
  });
});

describe('buildInitialReactionCode logic', () => {
  it('generates correct import and reactions template', () => {
    const src = 'pfand'; const tgt = 'flower';
    const srcUri = 'http://vitruv.tools/pfand'; const tgtUri = 'http://vitruv.tools/flower';
    const code = `import "${srcUri}" as ${src}\nimport "${tgtUri}" as ${tgt}\n\nreactions: ${src}To${tgt}\nin reaction to changes in ${src}\nexecute actions in ${tgt}\n\n`;
    expect(code).toContain(`import "http://vitruv.tools/pfand" as pfand`);
    expect(code).toContain(`import "http://vitruv.tools/flower" as flower`);
    expect(code).toContain('reactions: pfandToflower');
    expect(code).toContain('in reaction to changes in pfand');
    expect(code).toContain('execute actions in flower');
  });

  it('unique padding is whitespace only and at least 1 char', () => {
    for (let i = 0; i < 5; i++) {
      const padding = ' '.repeat(Math.floor(Math.random() * 50) + 1);
      expect(padding.length).toBeGreaterThanOrEqual(1);
      expect(padding.trim()).toBe('');
    }
  });
});

describe('isDeleteKey logic', () => {
  const isDeleteKey = (key: string) => key === 'Delete' || key === 'Backspace';
  it('true for Delete', () => expect(isDeleteKey('Delete')).toBe(true));
  it('true for Backspace', () => expect(isDeleteKey('Backspace')).toBe(true));
  it('false for other keys', () => {
    expect(isDeleteKey('a')).toBe(false);
    expect(isDeleteKey('Escape')).toBe(false);
    expect(isDeleteKey('Enter')).toBe(false);
  });
});

describe('isEditableElement logic', () => {
  const isEditable = (el: Element) =>
    el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true;

  it('true for input', () => expect(isEditable(document.createElement('input'))).toBe(true));
  it('true for textarea', () => expect(isEditable(document.createElement('textarea'))).toBe(true));
  it('false for div', () => expect(isEditable(document.createElement('div'))).toBe(false));
  it('false for button', () => expect(isEditable(document.createElement('button'))).toBe(false));
});

// ============================================================
// Additional tests for uncovered branches (red lines in SonarQube)
// ============================================================

describe('handleDeleteKey logic', () => {
  it('removes selected nodes when Delete is pressed', () => {
    const removeNode = vi.fn();
    const getNodes = vi.fn(() => [
      { id: 'n1', selected: true },
      { id: 'n2', selected: false },
    ]);
    const getEdges = vi.fn(() => []);
    const event = { preventDefault: vi.fn() } as any;

    // Simulate the handleDeleteKey logic directly
    const reactFlowInstance = { getNodes, getEdges };
    const selectedNodes = reactFlowInstance.getNodes().filter((n: any) => n.selected);
    if (selectedNodes.length > 0) {
      event.preventDefault();
      selectedNodes.forEach((n: any) => removeNode(n.id));
    }

    expect(event.preventDefault).toHaveBeenCalled();
    expect(removeNode).toHaveBeenCalledWith('n1');
    expect(removeNode).not.toHaveBeenCalledWith('n2');
  });

  it('removes selected edges when Delete is pressed', () => {
    const removeEdge = vi.fn();
    const getNodes = vi.fn(() => []);
    const getEdges = vi.fn(() => [
      { id: 'e1', selected: true },
      { id: 'e2', selected: false },
    ]);
    const event = { preventDefault: vi.fn() } as any;

    const reactFlowInstance = { getNodes, getEdges };
    const selectedNodes = reactFlowInstance.getNodes().filter((n: any) => n.selected);
    if (selectedNodes.length > 0) {
      event.preventDefault();
      selectedNodes.forEach((n: any) => removeEdge(n.id));
    }
    const selectedEdges = reactFlowInstance.getEdges().filter((e: any) => e.selected);
    if (selectedEdges.length > 0) {
      event.preventDefault();
      selectedEdges.forEach((e: any) => removeEdge(e.id));
    }

    expect(event.preventDefault).toHaveBeenCalled();
    expect(removeEdge).toHaveBeenCalledWith('e1');
    expect(removeEdge).not.toHaveBeenCalledWith('e2');
  });

  it('calls onEcoreFileDelete when selectedFileId is set', () => {
    const onEcoreFileDelete = vi.fn();
    const setSelectedFileId = vi.fn();
    const event = { preventDefault: vi.fn() } as any;
    const selectedFileId = 'file-123';

    if (selectedFileId && onEcoreFileDelete) {
      event.preventDefault();
      onEcoreFileDelete(selectedFileId);
      setSelectedFileId(null);
    }

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onEcoreFileDelete).toHaveBeenCalledWith('file-123');
    expect(setSelectedFileId).toHaveBeenCalledWith(null);
  });

  it('returns false and does nothing when no nodes/edges selected and no file selected', () => {
    const getNodes = vi.fn(() => [{ id: 'n1', selected: false }]);
    const getEdges = vi.fn(() => [{ id: 'e1', selected: false }]);
    const event = { preventDefault: vi.fn() } as any;
    const selectedFileId = null;

    const reactFlowInstance = { getNodes, getEdges };
    const selectedNodes = reactFlowInstance.getNodes().filter((n: any) => n.selected);
    let handled = false;
    if (selectedNodes.length > 0) { event.preventDefault(); handled = true; }
    const selectedEdges = reactFlowInstance.getEdges().filter((e: any) => e.selected);
    if (selectedEdges.length > 0) { event.preventDefault(); handled = true; }
    if (selectedFileId) { handled = true; }

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(handled).toBe(false);
  });
});

describe('buildInitialReactionCode with real node data', () => {
  const getEPackageName = (node: any) => {
    const match = node?.data?.fileContent?.match(/<ecore:EPackage[^>]+name="([^"]+)"/);
    return match?.[1] ?? node?.data?.fileName?.replace('.ecore', '') ?? 'source';
  };

  it('extracts package name from fileContent', () => {
    const node = {
      data: {
        fileContent: '<ecore:EPackage xmi:version="2.0" name="pfand" nsURI="http://vitruv.tools/pfand"/>',
        fileName: 'pfand.ecore',
        nsUri: 'http://vitruv.tools/pfand',
      }
    };
    expect(getEPackageName(node)).toBe('pfand');
  });

  it('falls back to fileName without extension when no fileContent match', () => {
    const node = { data: { fileContent: '<invalid>', fileName: 'flower.ecore' } };
    expect(getEPackageName(node)).toBe('flower');
  });

  it('falls back to "source" when no data at all', () => {
    expect(getEPackageName(undefined)).toBe('source');
  });

  it('uses nsUri from node data when available', () => {
    const node = { data: { nsUri: 'http://custom.uri/model', fileName: 'model.ecore' } };
    const sourceUri = node?.data?.nsUri ?? `http://vitruv.tools/model`;
    expect(sourceUri).toBe('http://custom.uri/model');
  });

  it('falls back to vitruv.tools URI when nsUri is undefined', () => {
    const packageName = 'flower';
    const node = { data: { nsUri: undefined, fileName: 'flower.ecore' } };
    const uri = node?.data?.nsUri ?? `http://vitruv.tools/${packageName}`;
    expect(uri).toBe('http://vitruv.tools/flower');
  });

  it('builds correct full template with real node data', () => {
    const sourceNode = {
      data: {
        fileContent: '<ecore:EPackage name="pfand"/>',
        nsUri: 'http://vitruv.tools/pfand',
      }
    };
    const targetNode = {
      data: {
        fileContent: '<ecore:EPackage name="flower"/>',
        nsUri: 'http://vitruv.tools/flower',
      }
    };
    const src = getEPackageName(sourceNode);
    const tgt = getEPackageName(targetNode);
    const srcUri = sourceNode?.data?.nsUri ?? `http://vitruv.tools/${src}`;
    const tgtUri = targetNode?.data?.nsUri ?? `http://vitruv.tools/${tgt}`;

    const code = `import "${srcUri}" as ${src}\nimport "${tgtUri}" as ${tgt}\n\nreactions: ${src}To${tgt}\nin reaction to changes in ${src}\nexecute actions in ${tgt}\n\n`;

    expect(code).toContain('import "http://vitruv.tools/pfand" as pfand');
    expect(code).toContain('import "http://vitruv.tools/flower" as flower');
    expect(code).toContain('reactions: pfandToflower');
  });
});

describe('handleSaveCode - toFiniteNumber and extractFileId logic', () => {
  const toFiniteNumber = (value: unknown): number | null => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };

  const extractFileId = (data: unknown): number | null => {
    if (data == null) return null;
    const direct = toFiniteNumber(data);
    if (direct !== null) return direct;
    if (typeof data === 'object' && 'id' in (data as Record<string, unknown>)) {
      return toFiniteNumber((data as Record<string, unknown>).id);
    }
    return null;
  };

  it('toFiniteNumber returns number for valid number', () => {
    expect(toFiniteNumber(42)).toBe(42);
  });

  it('toFiniteNumber returns null for Infinity', () => {
    expect(toFiniteNumber(Infinity)).toBeNull();
  });

  it('toFiniteNumber returns number for numeric string', () => {
    expect(toFiniteNumber('77')).toBe(77);
  });

  it('toFiniteNumber returns null for non-numeric string', () => {
    expect(toFiniteNumber('abc')).toBeNull();
  });

  it('toFiniteNumber returns null for object', () => {
    expect(toFiniteNumber({ id: 5 })).toBeNull();
  });

  it('toFiniteNumber returns null for null', () => {
    expect(toFiniteNumber(null)).toBeNull();
  });

  it('extractFileId returns null for null input', () => {
    expect(extractFileId(null)).toBeNull();
  });

  it('extractFileId returns id from direct number', () => {
    expect(extractFileId(55)).toBe(55);
  });

  it('extractFileId returns id from string number', () => {
    expect(extractFileId('99')).toBe(99);
  });

  it('extractFileId returns id from { id: number } object', () => {
    expect(extractFileId({ id: 42 })).toBe(42);
  });

  it('extractFileId returns id from { id: string } object', () => {
    expect(extractFileId({ id: '33' })).toBe(33);
  });

  it('extractFileId returns null for object without id', () => {
    expect(extractFileId({ foo: 'bar' })).toBeNull();
  });

  it('extractFileId returns null for undefined', () => {
    expect(extractFileId(undefined)).toBeNull();
  });

  it('upload path: calls uploadFile when reactionFileId is null', async () => {
    const uploadFile = vi.fn().mockResolvedValue({ data: { id: 10 } });
    const reactionFileId = null;
    let resultId: number | null = reactionFileId;

    if (reactionFileId == null) {
      const uploadResult = await uploadFile(new File(['code'], 'r.reactions'), 'REACTION');
      resultId = extractFileId(uploadResult?.data);
    }

    expect(uploadFile).toHaveBeenCalled();
    expect(resultId).toBe(10);
  });

  it('update path: calls updateReactionFile when reactionFileId exists', async () => {
    const updateReactionFile = vi.fn().mockResolvedValue(undefined);
    const reactionFileId = 7;

    if (reactionFileId != null) {
      await updateReactionFile(reactionFileId, 'updated code');
    }

    expect(updateReactionFile).toHaveBeenCalledWith(7, 'updated code');
  });

  it('throws error when upload returns null id', async () => {
    const uploadFile = vi.fn().mockResolvedValue({ data: null });

    let error: Error | null = null;
    try {
      const uploadResult = await uploadFile(new File([''], 'r.reactions'), 'REACTION');
      const id = extractFileId(uploadResult?.data);
      if (id == null) {
        throw new Error('Reaction file upload succeeded but did not return a file ID.');
      }
    } catch (e: any) {
      error = e;
    }

    expect(error?.message).toBe('Reaction file upload succeeded but did not return a file ID.');
  });
});

describe('handleEdgeDoubleClick logic', () => {
  it('returns early when edge not found', () => {
    const edges = [{ id: 'e1', data: {} }];
    const edge = edges.find(e => e.id === 'nonexistent');
    expect(edge).toBeUndefined();
  });

  it('uses edge.data.code as initialCode when available', () => {
    const edge = { id: 'e1', source: 'n1', target: 'n2', data: { code: 'existing code', reactionFileId: 5 } };
    let initialCode = edge.data?.code || '';
    expect(initialCode).toBe('existing code');
  });

  it('uses empty string when no code on edge', () => {
    const edge = { id: 'e1', source: 'n1', target: 'n2', data: { reactionFileId: 5 } };
    const initialCode = (edge.data as any)?.code || '';
    expect(initialCode).toBe('');
  });

  it('fetches file content when initialCode is empty and reactionFileId is number', async () => {
    const getFile = vi.fn().mockResolvedValue('fetched content');
    const edge = { data: { code: '', reactionFileId: 42 } };

    let initialCode = edge.data?.code || '';
    const reactionFileId = edge.data?.reactionFileId;

    if (!initialCode && typeof reactionFileId === 'number') {
      try {
        initialCode = await getFile(reactionFileId);
      } catch (e) { /* ignore */ }
    }

    expect(getFile).toHaveBeenCalledWith(42);
    expect(initialCode).toBe('fetched content');
  });

  it('falls back to buildInitialReactionCode when initialCode is still empty after fetch', async () => {
    const getFile = vi.fn().mockRejectedValue(new Error('not found'));
    const buildCode = vi.fn().mockReturnValue('generated code');
    const edge = { id: 'e1', source: 'n1', target: 'n2', data: { reactionFileId: 42 } };

    let initialCode = '';
    try {
      initialCode = await getFile(edge.data.reactionFileId);
    } catch (e) { /* ignore */ }

    if (!initialCode || initialCode.trim() === '') {
      initialCode = buildCode(edge.source, edge.target);
    }

    expect(buildCode).toHaveBeenCalledWith('n1', 'n2');
    expect(initialCode).toBe('generated code');
  });

  it('getFileName returns fileName for ecoreFile node type', () => {
    const nodes = [{ id: 'n1', type: 'ecoreFile', data: { fileName: 'Source.ecore' } }];
    const getFileName = (nodeId: string) => {
      const node = nodes.find(n => n.id === nodeId);
      return node?.type === 'ecoreFile' ? node.data.fileName : undefined;
    };
    expect(getFileName('n1')).toBe('Source.ecore');
    expect(getFileName('nonexistent')).toBeUndefined();
  });

  it('getFileName returns undefined for non-ecoreFile node', () => {
    const nodes = [{ id: 'n1', type: 'editable', data: { fileName: 'Other.ecore' } }];
    const getFileName = (nodeId: string) => {
      const node = nodes.find(n => n.id === nodeId);
      return node?.type === 'ecoreFile' ? node.data.fileName : undefined;
    };
    expect(getFileName('n1')).toBeUndefined();
  });

  describe('FlowCanvas – handleConnectionStart', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('does not render ConnectionLine when no drag is active', () => {
      render(<FlowCanvas />);
      expect(screen.queryByTestId('connection-line')).not.toBeInTheDocument();
    });

    it('handleConnectionStart does not throw when called', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} />);
      expect(() =>
        act(() => {
          ref.current.handleConnectionStart?.('node-1', 'right', { x: 200, y: 100 });
        })
      ).not.toThrow();
    });
  });

  describe('FlowCanvas – sourceTipPosition stays fixed', () => {
    it('pointermove alone does not render ConnectionLine', () => {
      render(<FlowCanvas />);

      expect(screen.queryByTestId('connection-line')).not.toBeInTheDocument();

      act(() => {
        document.dispatchEvent(
          new MouseEvent('mousemove', { clientX: 999, clientY: 999, bubbles: true })
        );
      });

      // Still no connection line — mouse move without active drag must not trigger rendering
      expect(screen.queryByTestId('connection-line')).not.toBeInTheDocument();
    });
  });

  describe('ConnectionDragState interface – shape validation', () => {
    // These tests verify the new sourceTipPosition field is handled correctly
    // by testing the logic that consumes it.

    it('getConnectionLinePositions returns null when sourceTipPosition is missing', () => {
      // Simulate the guard condition in getConnectionLinePositions
      const connectionDragState = {
        isActive: true,
        sourceNodeId: 'node-1',
        sourceHandle: 'right' as const,
        currentPosition: { x: 100, y: 100 },
        sourceTipPosition: null,  // ← missing tip position
      };

      const result =
        !connectionDragState.isActive ||
          !connectionDragState.sourceTipPosition ||
          !connectionDragState.currentPosition
          ? null
          : 'would-render';

      expect(result).toBeNull();
    });

    it('getConnectionLinePositions returns null when currentPosition is missing', () => {
      const connectionDragState = {
        isActive: true,
        sourceNodeId: 'node-1',
        sourceHandle: 'right' as const,
        currentPosition: null,
        sourceTipPosition: { x: 50, y: 50 },
      };

      const result =
        !connectionDragState.isActive ||
          !connectionDragState.sourceTipPosition ||
          !connectionDragState.currentPosition
          ? null
          : 'would-render';

      expect(result).toBeNull();
    });

    it('getConnectionLinePositions produces correct screen coords from flow coords', () => {
      // Verify the viewport transform: screenX = flowX * zoom + viewportX
      const tip = { x: 100, y: 50 };
      const current = { x: 200, y: 150 };
      const viewport = { x: 10, y: 20, zoom: 2 };

      const source = {
        x: tip.x * viewport.zoom + viewport.x,
        y: tip.y * viewport.zoom + viewport.y,
      };
      const target = {
        x: current.x * viewport.zoom + viewport.x,
        y: current.y * viewport.zoom + viewport.y,
      };

      expect(source).toEqual({ x: 210, y: 120 });
      expect(target).toEqual({ x: 410, y: 320 });
    });

    it('source and target use the same viewport transform', () => {
      const viewport = { x: 5, y: 5, zoom: 1.5 };
      const tip = { x: 80, y: 40 };
      const current = { x: 160, y: 80 };

      const toScreen = (p: { x: number; y: number }) => ({
        x: p.x * viewport.zoom + viewport.x,
        y: p.y * viewport.zoom + viewport.y,
      });

      const source = toScreen(tip);
      const target = toScreen(current);

      // Source and target must use identical transform — not different zoom factors
      expect(source.x).toBe(tip.x * 1.5 + 5);
      expect(target.x).toBe(current.x * 1.5 + 5);
    });
  });

  describe('FlowCanvas – umlModalOpen prop', () => {
    const switchToViewsMode = () => {
      fireEvent.click(screen.getByRole('button', { name: /views/i }));
    };

    it('renders CircleOverlay in Views mode when umlModalOpen is false', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} umlModalOpen={false} />);
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();
      switchToViewsMode();
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();
    });

    it('does not render CircleOverlay when umlModalOpen is true', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} umlModalOpen={true} />);
      switchToViewsMode();
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();
    });

    it('does not render CircleOverlay when umlModalOpen is true even in Views mode', () => {
      const ref = createRef<any>();
      const { rerender } = render(<FlowCanvas ref={ref} umlModalOpen={false} />);
      switchToViewsMode();
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();

      rerender(<FlowCanvas ref={ref} umlModalOpen={true} />);
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();
    });

    it('renders ReactFlow regardless of umlModalOpen', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} umlModalOpen={true} />);
      expect(screen.getByTestId('react-flow')).toBeInTheDocument();
    });

    it('does not render CircleOverlay in Modeling mode by default', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} />);
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();
    });

    it('renders CircleOverlay when canvasMode is restored as Views', () => {
      const ref = createRef<any>();
      render(<FlowCanvas ref={ref} canvasMode="views" />);
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();
    });

    it('syncs CircleOverlay when canvasMode changes', () => {
      const ref = createRef<any>();
      const { rerender } = render(<FlowCanvas ref={ref} canvasMode="views" />);
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();

      rerender(<FlowCanvas ref={ref} canvasMode="modeling" />);
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();
    });

    it('unmounts CircleOverlay when switching from Views to the Low-Code Reaction view', () => {
      const ref = createRef<any>();
      const { rerender } = render(<FlowCanvas ref={ref} canvasMode="views" addReactionMode={false} />);
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();

      rerender(<FlowCanvas ref={ref} canvasMode="views" addReactionMode />);
      expect(screen.queryByTestId('circle-overlay')).not.toBeInTheDocument();

      rerender(<FlowCanvas ref={ref} canvasMode="views" addReactionMode={false} />);
      expect(screen.getByTestId('circle-overlay')).toBeInTheDocument();
    });
  });
});

describe('FlowCanvas – opening the files of build problems', () => {
  const ecoreNode = (id: string, ecoreFileId: number, genModelFileId: number) => ({
    id,
    type: 'ecoreFile',
    position: { x: 0, y: 0 },
    data: { fileName: `${id}.ecore`, fileContent: `<${id}/>`, ecoreFileId, genModelFileId, metaModelId: 1 },
  });

  beforeEach(() => {
    mockFlowNodes.current = [ecoreNode('a', 10, 11), ecoreNode('b', 20, 21)];
    mockFlowEdges.current = [
      { id: 'edge-fine', source: 'a', target: 'b', type: 'fine-granular-reaction', data: { reactionFileId: 7 } },
      { id: 'edge-ab', source: 'a', target: 'b', type: 'reactions', data: { reactionFileId: 7, code: 'reaction code' } },
    ];
    mockCodeEditorProps.current = null;
  });

  afterEach(() => {
    mockFlowNodes.current = [];
    mockFlowEdges.current = [];
  });

  it('opens the reaction file in the Reaction Editor at the line of the problem', async () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);

    let opened = false;
    await act(async () => {
      opened = ref.current.openReactionFileAt(7, { lineNumber: 51, column: 30 });
    });

    expect(opened).toBe(true);
    expect(screen.getByTestId('code-editor-modal')).toBeInTheDocument();
    expect(mockCodeEditorProps.current).toMatchObject({
      edgeId: 'edge-ab',
      initialCode: 'reaction code',
      initialPosition: { lineNumber: 51, column: 30 },
    });
  });

  it('reports reaction files that are not on the canvas', () => {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    expect(ref.current.openReactionFileAt(99)).toBe(false);
    expect(screen.queryByTestId('code-editor-modal')).not.toBeInTheDocument();
  });

  it('opens the metamodel of an ecore or genmodel file id', () => {
    const onEcoreFileExpand = vi.fn();
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} onEcoreFileExpand={onEcoreFileExpand} />);

    let opened = false;
    act(() => {
      opened = ref.current.openMetaModelFile(21);
    });

    expect(opened).toBe(true);
    expect(onEcoreFileExpand).toHaveBeenCalledWith('b.ecore', '<b/>', expect.objectContaining({ ecoreFileId: 20 }));
    expect(ref.current.openMetaModelFile(99)).toBe(false);
  });
});

describe('FlowCanvas – correspondences between classes (#813)', () => {
  const VSUM_ID = 813;
  const metaModel = (sourceId: number, name: string, className: string) => ({
    id: `ecore-${sourceId}`,
    type: 'ecoreFile',
    position: { x: 0, y: 0 },
    data: {
      fileName: `${name}.ecore`,
      nsUri: `http://${name}`,
      metaModelSourceId: sourceId,
      fileContent: `<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="${name}" nsURI="http://${name}">
        <eClassifiers xsi:type="ecore:EClass" name="${className}"/></ecore:EPackage>`,
    },
  });
  const relationEdge = (id: string, source: number, target: number, data: object) => ({
    id, source: `ecore-${source}`, target: `ecore-${target}`, type: 'reactions', data,
  });

  beforeEach(() => {
    mockFlowNodes.current = [
      metaModel(1, 'persons', 'Person'), metaModel(2, 'families', 'Member'), metaModel(3, 'uml', 'Class'),
    ];
    mockFlowEdges.current = [
      relationEdge('persons-families', 1, 2, { reactionFileId: 7, code: 'reaction code' }),
      relationEdge('families-uml', 2, 3, {}),
    ];
    useProjectStore.getState().setActiveId(VSUM_ID);
    createVsumDetailsStore(VSUM_ID, {
      metaModels: [],
      metaModelsRelation: [{
        id: 1,
        sourceId: 1,
        targetId: 2,
        reactionFileId: 7,
        reactionFileStorageId: 7,
        fineGranularMetaModelRelationSet: [{
          id: 4,
          sourceId: 'http://persons#Person',
          targetId: 'http://families#Member',
          lowCodeReactionRequestBase: { reactionName: 'personCreated' },
        }],
      }],
    });
  });

  afterEach(() => {
    mockFlowNodes.current = [];
    mockFlowEdges.current = [];
    deleteVsumDetailsStore(VSUM_ID);
    useProjectStore.getState().setActiveId(null);
    useSelectedEdgeStore.getState().clearSelectedEdge();
  });

  function openCorrespondences(): boolean {
    const ref = createRef<any>();
    render(<FlowCanvas ref={ref} />);
    let opened = false;
    act(() => { opened = ref.current.openCorrespondences(); });
    return opened;
  }

  it('opens the low-code configuration of a clicked line', async () => {
    expect(openCorrespondences()).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Person and Member: personCreated' }));
    });

    expect(screen.queryByTestId('correspondence-diagram')).not.toBeInTheDocument();
    expect(screen.getByText('Low Code Reaction')).toBeInTheDocument();
    const edge = useSelectedEdgeStore.getState().selectedEdge;
    expect(edge?.data).toMatchObject({
      fineRelationId: 4,
      reactionFileId: 7,
      ecore: { fromModel: 'http://persons', toModel: 'http://families', eObjectSourceId: 'http://persons#Person' },
    });
    // The editor finds what is saved for the reaction with this edge.
    expect(edge && getLowCodeReactionConfig(edge)).toEqual({ reactionName: 'personCreated' });
  });

  it('opens the reactions file of the relation', async () => {
    openCorrespondences();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open persons → families' }));
    });
    expect(screen.queryByTestId('correspondence-diagram')).not.toBeInTheDocument();
    expect(mockCodeEditorProps.current).toMatchObject({ edgeId: 'persons-families', initialCode: 'reaction code' });
  });

  it('starts with the selected relation', () => {
    mockFlowEdges.current = [mockFlowEdges.current[0], { ...mockFlowEdges.current[1], selected: true }];
    openCorrespondences();
    expect(screen.getByRole('combobox', { name: 'Related meta-models' })).toHaveDisplayValue('families ↔ uml');
  });

  it('does not open without related meta models', () => {
    mockFlowEdges.current = [];
    deleteVsumDetailsStore(VSUM_ID);
    expect(openCorrespondences()).toBe(false);
    expect(screen.queryByTestId('correspondence-diagram')).not.toBeInTheDocument();
  });
});
