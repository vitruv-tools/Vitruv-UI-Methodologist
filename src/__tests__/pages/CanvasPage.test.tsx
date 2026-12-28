import type { Mock, MockInstance } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CanvasPage } from '../../pages/CanvasPage';
import { apiService } from '../../services/api';
import { useModalBodyLock } from '../../components/ui/modalUtils';
import { canvasModeStorageKey } from '../../utils/canvasModeStorage';

const mockNavigate = vi.fn();
/** Whether the mocked canvas has related meta models. */
const mockHasRelations = { current: false };
const mockOpenReactionFileAt = vi.fn();
const mockOpenMetaModelFile = vi.fn();
let mockRouteId = '10';

vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<any>('react-router-dom')),
  useNavigate: () => mockNavigate,
  useParams: () => ({ id: mockRouteId }),
  useLocation: () => ({ state: null }),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: '1',
      username: 'tester',
      email: 'tester@example.com',
      givenName: 'Test',
      familyName: 'User',
      emailVerified: true,
    },
  }),
}));

// The page is rendered without the app's ToastProvider.
vi.mock('../../components/ui/ToastProvider', async () => ({
  ...(await vi.importActual<any>('../../components/ui/ToastProvider')),
  useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showInfo: vi.fn() }),
}));

const mockReplacedGroups: unknown[] = [];
let mockCanvasProps: any;

vi.mock('../../components/flow/FlowCanvas', async () => {
  const React = (await import('react'));
  return {
    // Holds its own models like the real canvas, so a replaced canvas starts empty.
    FlowCanvas: React.forwardRef((props: any, ref: any) => {
      mockCanvasProps = props;
      const [nodes, setNodes] = React.useState([]);
      const [viewport, setViewport] = React.useState(props.initialViewport ?? { x: 0, y: 0, zoom: 1 });
      const [locked, setLocked] = React.useState(props.initialLocked ?? false);
      React.useImperativeHandle(ref, () => ({
        isLocked: () => locked,
        loadDiagramData: (nextNodes: any[]) => setNodes(nextNodes),
        getNodes: () => nodes,
        getViewport: () => viewport,
        getEdges: vi.fn(() => []),
        addEcoreFile: vi.fn(),
        updateEcoreFileData: vi.fn(),
        resetExpandedFile: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
        canUndo: false,
        canRedo: false,
        getReactionEdges: vi.fn(() => []),
        getViewTypes: vi.fn(() => []),
        getWorkspaceSnapshot: vi.fn(() => ({
          metaModelIds: [],
          metaModelRelationRequests: [],
        })),
        replaceMetaModelGroups: (groups: unknown) => mockReplacedGroups.push(groups),
        fitUmlView: vi.fn(),
        openSelectedReactionEditor: vi.fn(() => false),
        openCorrespondences: () => mockHasRelations.current,
        openReactionFileAt: mockOpenReactionFileAt,
        openMetaModelFile: mockOpenMetaModelFile,
      }), [nodes, viewport, locked]);
      return (
        <div data-testid="flow-canvas">
          {props.projectTabsBelowModeToggle}
          {nodes.map((node: any) => <span key={node.id}>{node.id}</span>)}
          <span data-testid="canvas-viewport">{`${viewport.x},${viewport.y},${viewport.zoom}`}</span>
          <span data-testid="canvas-locked">{String(locked)}</span>
          {/* Like a model card, which stops every key event while it has the focus. */}
          <div role="button" tabIndex={0} onKeyDown={(e: any) => e.stopPropagation()}>
            Test model card
          </div>
          <button type="button" onClick={() => setViewport({ x: 120, y: 80, zoom: 1.5 })}>
            Pan test canvas
          </button>
          <button type="button" onClick={() => setLocked(true)}>
            Lock test canvas
          </button>
          <button
            type="button"
            onClick={() => setNodes((previous: any[]) => [...previous, { id: `model-${previous.length + 1}` }])}
          >
            Add test model
          </button>
        </div>
      );
    }),
  };
});

vi.mock('../../components/constraints/ConstraintsView', () => ({
  ConstraintsView: () => <div data-testid="constraints-view" />,
}));

vi.mock('../../services/api', () => ({
  apiService: {
    getVsumDetails: vi.fn(),
    getVsum: vi.fn(),
    getVsumMembers: vi.fn(),
    getVsumsPaginated: vi.fn(),
    findMetaModels: vi.fn(),
    getRuleSets: vi.fn().mockResolvedValue([]),
    getScenarios: vi.fn(),
    getFile: vi.fn(),
    removeVsumMember: vi.fn(),
    requestVsumBuild: vi.fn(),
    downloadVsumProject: vi.fn(),
    downloadVsumJar: vi.fn(),
    downloadVsumBundle: vi.fn(),
    getLatestVsumVersion: vi.fn(),
    publishVsum: vi.fn(),
    getVsumBuild: vi.fn(),
    renameVsum: vi.fn(),
    deleteMetaModel: vi.fn(),
    syncVsumChanges: vi.fn(),
    updateVsumMetaModelGroups: vi.fn(),
  },
}));

const apiError = (status: number, message: string) =>
  Object.assign(new Error(message), {
    status,
    response: {
      status,
      data: { message },
    },
  });

describe('CanvasPage invalid project routes', () => {
  let consoleErrorSpy: MockInstance | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    consoleErrorSpy?.mockRestore();
  });

  it('shows access denied and removes the canvas when details returns 403', async () => {
    (apiService.getVsumDetails as Mock).mockRejectedValueOnce(
      apiError(403, 'Forbidden'),
    );

    render(<CanvasPage />);

    expect(await screen.findByRole('heading', { name: /access denied/i })).toBeInTheDocument();
    expect(screen.getByText(/do not have access/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByTestId('flow-canvas')).not.toBeInTheDocument();
    });
  });

  it('shows not found and removes the canvas when details returns 404', async () => {
    mockRouteId = '100';
    (apiService.getVsumDetails as Mock).mockRejectedValueOnce(
      apiError(404, 'Not found'),
    );

    render(<CanvasPage />);

    expect(await screen.findByRole('heading', { name: /project not found/i })).toBeInTheDocument();
    expect(screen.getByText(/does not exist/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByTestId('flow-canvas')).not.toBeInTheDocument();
    });
  });
});

const vsumDetails = (id: number, name: string) => ({
  data: { id, name, metaModels: [], metaModelsRelation: [], createdAt: '', updatedAt: '' },
});

/** Waits until the project's tab is there and its loading overlay is gone. */
async function waitForProject(name: string) {
  await screen.findByRole('tab', { name: new RegExp(name) });
  await waitFor(() => {
    expect(screen.queryByText(/Loading project…|Opening workspace…/)).not.toBeInTheDocument();
  });
}

describe('CanvasPage project tabs', () => {
  const addModel = () => fireEvent.click(screen.getByRole('button', { name: 'Add test model' }));
  const canvasModels = () => within(screen.getByTestId('flow-canvas'))
    .queryAllByText(/^model-\d+$/)
    .map(model => model.textContent);

  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockImplementation((vsumId: number) => Promise.resolve(
      vsumId === 10 ? vsumDetails(10, 'Project A') : vsumDetails(20, 'Project B'),
    ));
  });

  it('keeps the models of every tab when switching between project tabs', async () => {
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    addModel();

    // Open project B: the URL changes to its id.
    mockRouteId = '20';
    rerender(<CanvasPage />);
    await waitForProject('Project B');
    expect(canvasModels()).toEqual([]);
    addModel();
    addModel();

    fireEvent.click(screen.getByRole('tab', { name: /Project A/ }));
    await waitFor(() => expect(canvasModels()).toEqual(['model-1']));

    fireEvent.click(screen.getByRole('tab', { name: /Project B/ }));
    await waitFor(() => expect(canvasModels()).toEqual(['model-1', 'model-2']));
  });

  it('keeps the canvas position of every tab when switching between project tabs', async () => {
    const viewport = () => screen.getByTestId('canvas-viewport').textContent;
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    fireEvent.click(screen.getByRole('button', { name: 'Pan test canvas' }));

    mockRouteId = '20';
    rerender(<CanvasPage />);
    await waitForProject('Project B');
    expect(viewport()).toBe('0,0,1');

    fireEvent.click(screen.getByRole('tab', { name: /Project A/ }));
    await waitFor(() => expect(viewport()).toBe('120,80,1.5'));

    fireEvent.click(screen.getByRole('tab', { name: /Project B/ }));
    await waitFor(() => expect(viewport()).toBe('0,0,1'));
  });

  it('keeps the lock of every tab when switching between project tabs', async () => {
    const locked = () => screen.getByTestId('canvas-locked').textContent;
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    fireEvent.click(screen.getByRole('button', { name: 'Lock test canvas' }));

    mockRouteId = '20';
    rerender(<CanvasPage />);
    await waitForProject('Project B');
    expect(locked()).toBe('false');

    fireEvent.click(screen.getByRole('tab', { name: /Project A/ }));
    await waitFor(() => expect(locked()).toBe('true'));

    fireEvent.click(screen.getByRole('tab', { name: /Project B/ }));
    await waitFor(() => expect(locked()).toBe('false'));
  });
});

describe('CanvasPage save shortcut', () => {
  const OpenModal = () => {
    useModalBodyLock(true);
    return null;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockResolvedValue(vsumDetails(10, 'Project A'));
    (apiService.syncVsumChanges as Mock).mockResolvedValue({ data: { message: 'Saved' } });
  });

  it('saves the project with Cmd+S instead of opening the browser dialog', async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');

    const notPrevented = fireEvent.keyDown(document, { key: 's', metaKey: true });

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(apiService.syncVsumChanges).toHaveBeenCalledTimes(1));
    expect((apiService.syncVsumChanges as Mock).mock.calls[0][0]).toBe(10);
  });

  it('saves the project with Cmd+S while a model on the canvas has the focus', async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');
    const modelCard = screen.getByRole('button', { name: 'Test model card' });
    modelCard.focus();

    const notPrevented = fireEvent.keyDown(modelCard, { key: 's', metaKey: true });

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(apiService.syncVsumChanges).toHaveBeenCalledTimes(1));
  });

  it('takes the groups of the V-SUM layout (#794)', async () => {
    const saved = { id: 'g1', primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true };
    (apiService.getVsumDetails as Mock).mockResolvedValue({
      data: { ...vsumDetails(10, 'Project A').data, layout: { metaModelGroups: [saved], other: 'kept' } },
    });
    try {
      render(<CanvasPage />);
      await waitForProject('Project A');

      expect(JSON.parse(localStorage.getItem('vitruv.vsum.layout.v1.10.groups') ?? '[]')).toEqual([saved]);
      expect(mockReplacedGroups.at(-1)).toEqual([saved]);
    } finally {
      localStorage.clear();
    }
  });

  it('saves the meta model groups as soon as the user changes them, without Save (#794)', async () => {
    const group = { id: 'g1', primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true };
    (apiService.getVsumDetails as Mock).mockResolvedValue({
      data: { ...vsumDetails(10, 'Project A').data, layout: { other: 'kept' } },
    });
    (apiService.updateVsumMetaModelGroups as Mock).mockResolvedValue({});
    try {
      render(<CanvasPage />);
      await waitForProject('Project A');

      act(() => mockCanvasProps.onMetaModelGroupsChange([group]));

      await waitFor(() => expect(apiService.updateVsumMetaModelGroups).toHaveBeenCalledWith(10, [group]));
      expect(apiService.syncVsumChanges).not.toHaveBeenCalled();
    } finally {
      localStorage.clear();
    }
  });

  it('says what to do when there are no related meta-models to show correspondences of (#813)', async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');
    const button = screen.getByRole('button', { name: /^Correspondences\./ });

    mockHasRelations.current = true;
    fireEvent.click(button);
    expect(screen.queryByTestId('canvas-popup-notification')).not.toBeInTheDocument();

    mockHasRelations.current = false;
    fireEvent.click(button);
    expect(await screen.findByTestId('canvas-popup-notification')).toHaveTextContent('Connect two meta-models');
  });

  it('leaves Cmd+S to an open editor or dialog', async () => {
    render(
      <>
        <CanvasPage />
        <OpenModal />
      </>,
    );
    await waitForProject('Project A');

    const notPrevented = fireEvent.keyDown(document, { key: 's', ctrlKey: true });

    expect(notPrevented).toBe(false);
    expect(apiService.syncVsumChanges).not.toHaveBeenCalled();
  });
});

describe('CanvasPage build check', () => {
  const POLL_INTERVAL_MS = 2000;
  const checkBuild = () =>
    fireEvent.click(screen.getByRole('button', { name: /Check build/ }));
  const asyncBuild = (status: string, extra: Record<string, unknown> = {}) =>
    ({ data: { id: 5, vsumId: 10, status, ...extra }, message: '' });
  const popup = () => screen.queryByTestId('canvas-popup-notification');
  const advancePolling = (ms = POLL_INTERVAL_MS) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

  /** Lets the build queue on start and fail with the given details at the first poll. */
  const failBuild = (details: Record<string, unknown>) => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('FAILED', details));
  };

  /** Opens project A with real timers, then fakes them so polling runs only when advanced. */
  const openProject = async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');
    vi.useFakeTimers();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockResolvedValue(vsumDetails(10, 'Project A'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts an async build and polls it until it succeeds', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock)
      .mockResolvedValueOnce(asyncBuild('RUNNING'))
      .mockResolvedValueOnce(asyncBuild('SUCCEEDED', { constraintRuleSets: ['Komponenten', 'Preise'] }));
    await openProject();

    checkBuild();
    await advancePolling(0);

    expect(apiService.requestVsumBuild).toHaveBeenCalledTimes(1);
    expect(apiService.requestVsumBuild).toHaveBeenCalledWith(10);
    expect(popup()).toHaveTextContent('Checking whether this VSUM can be built…');

    await advancePolling();
    expect(apiService.getVsumBuild).toHaveBeenCalledTimes(1);
    expect(popup()).toHaveTextContent('Checking whether this VSUM can be built…');

    await advancePolling();
    expect(apiService.getVsumBuild).toHaveBeenCalledTimes(2);
    expect(apiService.getVsumBuild).toHaveBeenLastCalledWith(10, 5);
    expect(popup()).toHaveTextContent(
      'This VSUM can be built. It includes 2 constraint rule sets: Komponenten, Preise.',
    );
  });

  it('reports a reused successful build without polling', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(
      asyncBuild('SUCCEEDED', { constraintRuleSets: [] }),
    );
    await openProject();

    checkBuild();
    await advancePolling(0);

    expect(popup()).toHaveTextContent('This VSUM can be built. It has no constraint rule sets.');
    expect(apiService.getVsumBuild).not.toHaveBeenCalled();
  });

  it('reports a successful build whose rule sets are unknown', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('SUCCEEDED'));
    await openProject();

    checkBuild();
    await advancePolling(0);

    expect(screen.getByText('This VSUM can be built.')).toBeInTheDocument();
  });

  it('does not start a second build while a check is running', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('SUCCEEDED'));
    await openProject();

    act(() => {
      checkBuild();
      checkBuild();
    });
    await advancePolling(0);
    checkBuild();
    await advancePolling(0);

    expect(apiService.requestVsumBuild).toHaveBeenCalledTimes(1);

    await advancePolling();
    expect(screen.getByText('This VSUM can be built.')).toBeInTheDocument();
  });

  it('explains build failures caused by constraints', async () => {
    failBuild({ errorMessage: 'Constraint file Preise.ocl refers to unknown metamodel(s) [shop]' });
    await openProject();

    checkBuild();
    await advancePolling();

    expect(popup()).toHaveTextContent(/The constraints could not be built/);
    expect(popup()).toHaveTextContent(/Rule set "Preise" refers to unknown metamodel/);
  });

  it('opens Constraints mode from a build failure caused by constraints', async () => {
    failBuild({ errorMessage: 'Constraint file Preise.ocl refers to unknown metamodel(s) [shop]' });
    await openProject();
    checkBuild();
    await advancePolling();

    fireEvent.click(screen.getByRole('button', { name: 'Open Constraints mode' }));
    await advancePolling(0);

    expect(screen.getByTestId('constraints-view')).toBeInTheDocument();
    expect(popup()).not.toBeInTheDocument();
    // the mode is remembered per project, so later tests would start in Constraints mode
    localStorage.removeItem(canvasModeStorageKey(10));
  });

  it('shows other build failures unchanged and offers no jump to Constraints mode', async () => {
    failBuild({ errorMessage: 'Maven build failed with exit code 1' });
    await openProject();

    checkBuild();
    await advancePolling();

    expect(screen.getByText('Maven build failed with exit code 1')).toBeInTheDocument();
    expect(screen.queryByText(/The constraints could not be built/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Constraints mode' })).not.toBeInTheDocument();
  });

  it('shows structured build problems in the problems dialog instead of the popup', async () => {
    failBuild({
      errorMessage: 'Reactions do not match',
      errorCode: 'VSUM_REACTIONS_ERROR',
      problems: [{ source: 'REACTIONS', file: 'my.reactions', fileId: 7, line: 3, message: 'Unknown EClass' }],
    });
    await openProject();

    checkBuild();
    await advancePolling();

    const dialog = screen.getByRole('dialog', { name: 'Build check failed' });
    expect(within(dialog).getByText('my.reactions')).toBeInTheDocument();
    expect(popup()).not.toBeInTheDocument();
  });

  it('explains a missing reaction file the build cannot start without', async () => {
    (apiService.requestVsumBuild as Mock).mockRejectedValueOnce(
      apiError(404, 'Reaction file not found for VSUM 10'),
    );
    await openProject();

    checkBuild();
    await advancePolling(0);

    expect(popup()).toHaveTextContent(
      'Check build needs a reaction file between two models. This project has none, so the build stops. Use Save to store the canvas.',
    );
    expect(apiService.getVsumBuild).not.toHaveBeenCalled();
  });

  it('reports an error while polling the build', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock).mockRejectedValueOnce(apiError(503, 'Service unavailable'));
    await openProject();

    checkBuild();
    await advancePolling();

    expect(popup()).toHaveTextContent('Service unavailable');

    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('SUCCEEDED'));
    checkBuild();
    await advancePolling(0);
    expect(apiService.requestVsumBuild).toHaveBeenCalledTimes(2);
  });

  it('stops polling when the page unmounts', async () => {
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock).mockResolvedValue(asyncBuild('RUNNING'));
    const { unmount } = render(<CanvasPage />);
    await waitForProject('Project A');
    vi.useFakeTimers();
    checkBuild();
    await advancePolling();
    expect(apiService.getVsumBuild).toHaveBeenCalledTimes(1);

    unmount();
    await advancePolling(POLL_INTERVAL_MS * 5);

    expect(apiService.getVsumBuild).toHaveBeenCalledTimes(1);
  });

  it('stops polling and shows no result when another project is opened', async () => {
    (apiService.getVsumDetails as Mock).mockImplementation((vsumId: number) => Promise.resolve(
      vsumId === 10 ? vsumDetails(10, 'Project A') : vsumDetails(20, 'Project B'),
    ));
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(asyncBuild('QUEUED'));
    (apiService.getVsumBuild as Mock).mockResolvedValue(asyncBuild('SUCCEEDED'));
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    vi.useFakeTimers();
    checkBuild();
    await advancePolling(0);

    mockRouteId = '20';
    rerender(<CanvasPage />);
    await advancePolling(POLL_INTERVAL_MS * 5);
    vi.useRealTimers();
    await waitForProject('Project B');

    expect(apiService.getVsumBuild).not.toHaveBeenCalled();
    expect(popup()).not.toBeInTheDocument();
  });

  it('lets the next project check its build while the previous request is still pending', async () => {
    (apiService.getVsumDetails as Mock).mockImplementation((vsumId: number) => Promise.resolve(
      vsumId === 10 ? vsumDetails(10, 'Project A') : vsumDetails(20, 'Project B'),
    ));
    let finishProjectA: (value: unknown) => void = () => undefined;
    let finishProjectB: (value: unknown) => void = () => undefined;
    (apiService.requestVsumBuild as Mock)
      .mockReturnValueOnce(new Promise(resolve => { finishProjectA = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { finishProjectB = resolve; }));
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    checkBuild();

    mockRouteId = '20';
    rerender(<CanvasPage />);
    await waitForProject('Project B');
    checkBuild();
    expect(apiService.requestVsumBuild).toHaveBeenLastCalledWith(20);

    await act(async () => {
      finishProjectA(asyncBuild('SUCCEEDED', { constraintRuleSets: ['Rules A'] }));
    });
    checkBuild();
    expect(apiService.requestVsumBuild).toHaveBeenCalledTimes(2);

    await act(async () => {
      finishProjectB(asyncBuild('SUCCEEDED', { vsumId: 20, constraintRuleSets: ['Rules B'] }));
    });
    expect(
      await screen.findByText('This VSUM can be built. It includes 1 constraint rule set: Rules B.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Rules A/)).not.toBeInTheDocument();
  });

  it('shows no result when the build finishes after another project was opened', async () => {
    let finishViewCount: (value: unknown) => void = () => undefined;
    let holdProjectA = false;
    (apiService.getVsumDetails as Mock).mockImplementation((vsumId: number) => {
      if (vsumId !== 10) return Promise.resolve(vsumDetails(20, 'Project B'));
      if (!holdProjectA) return Promise.resolve(vsumDetails(10, 'Project A'));
      return new Promise(resolve => { finishViewCount = resolve; });
    });
    (apiService.requestVsumBuild as Mock).mockResolvedValueOnce(
      asyncBuild('SUCCEEDED', { constraintRuleSets: ['Rules A'] }),
    );
    const { rerender } = render(<CanvasPage />);
    await waitForProject('Project A');
    holdProjectA = true;
    checkBuild();
    await waitFor(() => expect(apiService.getVsumDetails).toHaveBeenLastCalledWith(10));

    mockRouteId = '20';
    rerender(<CanvasPage />);
    await waitForProject('Project B');
    await act(async () => {
      finishViewCount(vsumDetails(10, 'Project A'));
    });

    expect(screen.queryByText(/This VSUM can be built/)).not.toBeInTheDocument();
  });
});

describe('CanvasPage build problems', () => {
  const reactionProblem = {
    source: 'REACTIONS',
    file: 'my.reactions',
    fileId: 7,
    line: 51,
    column: 30,
    message: "Couldn't resolve reference to EClass 'Foo'.",
  };

  const exportJar = async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);
    fireEvent.click(screen.getByRole('button', { name: /^Download\./ }));
    fireEvent.click(screen.getByRole('button', { name: /Runnable JAR/ }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockResolvedValue(vsumDetails(10, 'Project A'));
    (apiService.getLatestVsumVersion as Mock).mockResolvedValue({ number: 3, buildId: 99 });
    mockOpenReactionFileAt.mockReturnValue(true);
    mockOpenMetaModelFile.mockReturnValue(true);
  });

  it('downloads the JAR of the latest published version without building', async () => {
    (apiService.downloadVsumJar as Mock).mockResolvedValueOnce(new Blob(['PK']));
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();

    await exportJar();

    await waitFor(() => expect(apiService.downloadVsumJar).toHaveBeenCalledWith(10, 99));
  });

  it('opens the latest published version read-only in a new browser tab', async () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    render(<CanvasPage />);
    await waitForProject('Project A');

    fireEvent.click(await screen.findByRole('button', { name: 'v3' }));

    expect(open).toHaveBeenCalledWith('/canvas/10/published', '_blank', 'noopener');
    open.mockRestore();
  });

  it('publishes and shows the new version number', async () => {
    (apiService.publishVsum as Mock).mockResolvedValueOnce({ data: { id: 5, vsumId: 10, status: 'SUCCEEDED' } });
    (apiService.getLatestVsumVersion as Mock)
      .mockResolvedValueOnce({ number: 3, buildId: 99 })
      .mockResolvedValueOnce({ number: 4, buildId: 100 });
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByTestId('canvas-popup-notification')).toHaveTextContent('Published v4');
    expect(await screen.findByText(/^v4/)).toBeInTheDocument();
  });

  it('shows the problems of a failed publish and keeps the latest version', async () => {
    (apiService.publishVsum as Mock).mockResolvedValueOnce({
      data: {
        id: 5, vsumId: 10, status: 'FAILED', errorCode: 'VSUM_REACTIONS_ERROR', problems: [reactionProblem],
      },
    });
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    const dialog = await screen.findByRole('dialog', { name: 'Publish failed' });
    expect(within(dialog).getByText('my.reactions')).toBeInTheDocument();
    expect(screen.getByText(/^v3/)).toBeInTheDocument();
  });

  it('shows a plain error when the publish build fails without problems', async () => {
    (apiService.publishVsum as Mock).mockResolvedValueOnce({
      data: { id: 5, vsumId: 10, status: 'FAILED', errorMessage: 'Build service unavailable' },
    });
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByTestId('canvas-popup-notification')).toHaveTextContent('Build service unavailable');
    expect(screen.queryByRole('dialog', { name: 'Publish failed' })).not.toBeInTheDocument();
  });

  it('shows the problems when starting the publish is rejected with problems', async () => {
    (apiService.publishVsum as Mock).mockRejectedValueOnce(Object.assign(new Error('Invalid'), {
      status: 422,
      response: { status: 422, data: { message: 'Invalid', problems: [reactionProblem] } },
    }));
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByRole('dialog', { name: 'Publish failed' })).toBeInTheDocument();
  });

  it('says so when a publish is already running (409)', async () => {
    (apiService.publishVsum as Mock).mockRejectedValueOnce(apiError(409, 'Conflict'));
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText(/^v3/);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByTestId('canvas-popup-notification')).toHaveTextContent('A publish is already running');
  });

  it('disables the downloads without a published version', async () => {
    (apiService.getLatestVsumVersion as Mock).mockResolvedValue(null);
    render(<CanvasPage />);
    await waitForProject('Project A');
    await screen.findByText('Not published yet');

    fireEvent.click(screen.getByRole('button', { name: /^Download\./ }));
    fireEvent.click(screen.getByRole('button', { name: /Runnable JAR/ }));

    expect(screen.getAllByText('Publish first')).toHaveLength(2);
    expect(apiService.downloadVsumJar).not.toHaveBeenCalled();
  });

  it('shows the problems of a failed JAR export and opens a reaction file at the line', async () => {
    (apiService.downloadVsumJar as Mock).mockRejectedValueOnce(Object.assign(new Error('Reactions do not match'), {
      response: {
        status: 422,
        data: { message: 'Reactions do not match', errorCode: 'VSUM_REACTIONS_ERROR', problems: [reactionProblem] },
      },
    }));

    await exportJar();

    const dialog = await screen.findByRole('dialog', { name: 'Runnable JAR export failed' });
    expect(within(dialog).getByText('my.reactions')).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-popup-notification')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Open at line 51/ }));

    expect(mockOpenReactionFileAt).toHaveBeenCalledWith(7, { lineNumber: 51, column: 30 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens the metamodel of a metamodel problem and keeps the dialog if it is not on the canvas', async () => {
    mockOpenMetaModelFile.mockImplementation(() => false);
    (apiService.downloadVsumProject as Mock).mockRejectedValueOnce(Object.assign(new Error('Bad metamodel'), {
      response: {
        data: {
          message: 'Bad metamodel',
          errorCode: 'VSUM_METAMODEL_ERROR',
          problems: [{ source: 'METAMODEL', file: 'families.ecore', fileId: 11, message: 'No nsURI' }],
        },
      },
    }));

    render(<CanvasPage />);
    await waitForProject('Project A');
    fireEvent.click(screen.getByRole('button', { name: /^Download\./ }));
    fireEvent.click(screen.getByRole('button', { name: /Project export/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Project export failed' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Open file/ }));

    expect(mockOpenMetaModelFile).toHaveBeenCalledWith(11);
    expect(await within(dialog).findByRole('status')).toHaveTextContent('families.ecore is not on the canvas');
  });

  it('keeps the error popup for failures without problems', async () => {
    (apiService.downloadVsumJar as Mock).mockRejectedValueOnce(Object.assign(new Error('Build failed'), {
      response: { data: { message: 'Build failed' } },
    }));

    await exportJar();

    expect(await screen.findByTestId('canvas-popup-notification')).toHaveTextContent('Build failed');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('CanvasPage leaving while a project loads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockImplementation((vsumId: number) => {
      if (vsumId !== 10) return Promise.resolve(vsumDetails(vsumId, 'Project B'));
      const details = vsumDetails(10, 'Project A');
      return Promise.resolve({
        data: {
          ...details.data,
          metaModels: [
            { id: 1, sourceId: 1, name: 'Persons', ecoreFileId: 101 },
            { id: 2, sourceId: 2, name: 'Families', ecoreFileId: 102 },
          ],
        },
      });
    });
  });

  /** Holds back the Ecore files of project A until `release` and records the boxes added. */
  function holdFiles() {
    let release: () => void = () => undefined;
    const filesRead = new Promise<void>(resolve => { release = resolve; });
    (apiService.getFile as Mock).mockImplementation(async (id: number) => {
      await filesRead;
      return `<ecore ${id}/>`;
    });
    const added: unknown[] = [];
    const onAdd = (event: Event) => added.push((event as CustomEvent).detail);
    globalThis.addEventListener('vitruv.addFileToWorkspace', onAdd);
    return {
      release: () => release(),
      added,
      stop: () => globalThis.removeEventListener('vitruv.addFileToWorkspace', onAdd),
    };
  }

  it('adds no boxes of the previous project once another project tab is open', async () => {
    const files = holdFiles();
    try {
      const { rerender } = render(<CanvasPage />);
      await waitFor(() => expect(apiService.getFile).toHaveBeenCalledTimes(2));

      mockRouteId = '20';
      rerender(<CanvasPage />);
      await screen.findByRole('tab', { name: /Project B/ });
      files.release();
      await new Promise(resolve => setTimeout(resolve, 300));

      expect(files.added).toEqual([]);
    } finally {
      files.stop();
    }
  });

  it('adds no model boxes after the page was left', async () => {
    let releaseFiles: () => void = () => undefined;
    const filesRead = new Promise<void>(resolve => { releaseFiles = resolve; });
    (apiService.getFile as Mock).mockImplementation(async (id: number) => {
      await filesRead;
      return `<ecore ${id}/>`;
    });
    const added: unknown[] = [];
    const onAdd = (event: Event) => added.push((event as CustomEvent).detail);
    globalThis.addEventListener('vitruv.addFileToWorkspace', onAdd);
    try {
      const { unmount } = render(<CanvasPage />);
      await waitFor(() => expect(apiService.getFile).toHaveBeenCalledTimes(2));

      unmount();
      releaseFiles();
      await new Promise(resolve => setTimeout(resolve, 300));

      expect(added).toEqual([]);
    } finally {
      globalThis.removeEventListener('vitruv.addFileToWorkspace', onAdd);
    }
  });
});

describe('CanvasPage change scenarios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRouteId = '10';
    (apiService.findMetaModels as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumMembers as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsum as Mock).mockResolvedValue({ data: {} });
    (apiService.getVsumsPaginated as Mock).mockResolvedValue({ data: [] });
    (apiService.getVsumDetails as Mock).mockResolvedValue(vsumDetails(10, 'Project A'));
    (apiService.getScenarios as Mock).mockResolvedValue([]);
  });

  it('opens the change scenarios of the project from the toolbar and closes them', async () => {
    render(<CanvasPage />);
    await waitForProject('Project A');

    fireEvent.click(screen.getByRole('button', { name: /^Change scenarios\./ }));
    expect(await screen.findByRole('heading', { name: 'Change scenarios' })).toBeInTheDocument();
    expect(apiService.getScenarios).toHaveBeenCalledWith(10);
    expect(await screen.findByText('No change scenarios yet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close change scenarios' }));
    expect(screen.queryByRole('heading', { name: 'Change scenarios' })).not.toBeInTheDocument();
  });
});
