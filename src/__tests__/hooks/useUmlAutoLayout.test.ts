import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import type { UmlDiagramClass } from '../../components/canvas/umlDiagramTypes';
import type { UMLRelationship } from '../../utils/ecoreToUml';
import { useUmlAutoLayout } from '../../hooks/useUmlAutoLayout';
import { computeUmlElkLayout } from '../../utils/umlElkLayout';
import { loadUmlEdgeRoutes, saveUmlEdgeRoutes } from '../../utils/umlEdgeRoutes';

vi.mock('../../utils/umlElkLayout', () => ({
  computeUmlElkLayout: vi.fn(),
}));

const mockedLayout = vi.mocked(computeUmlElkLayout);

const cls = (id: string, x: number, y: number): UmlDiagramClass => ({
  id,
  name: id,
  isAbstract: false,
  isInterface: false,
  attributes: [],
  operations: [],
  x,
  y,
});

const relationships: UMLRelationship[] = [
  { id: 'rel-0', sourceId: 'Child', targetId: 'Parent', type: 'inheritance' },
];

function setup(options: { fileName?: string; groupPath?: string[] } = {}) {
  const recordChange = vi.fn();
  const onLayoutApplied = vi.fn();
  const hook = renderHook(() => {
    const [classes, setClasses] = useState([cls('Parent', 10, 20), cls('Child', 300, 20)]);
    const classesRef = useRef(classes);
    classesRef.current = classes;
    const relationshipsRef = useRef(relationships);
    const layout = useUmlAutoLayout({
      classesRef,
      relationshipsRef,
      setClasses,
      recordChange,
      getBoxHeight: () => 80,
      getGroupPath: options.groupPath ? () => options.groupPath : undefined,
      fileName: options.fileName,
      layoutScopeId: 'scope',
      onLayoutApplied,
    });
    return { classes, setClasses, ...layout };
  });
  return { ...hook, recordChange, onLayoutApplied };
}

const layoutResult = {
  positions: new Map([['Parent', { x: 10, y: 20 }], ['Child', { x: 10, y: 200 }]]),
  routes: new Map([['rel-0', [{ x: 105, y: 200 }, { x: 105, y: 100 }]]]),
  groups: [],
};

describe('useUmlAutoLayout', () => {
  beforeEach(() => {
    localStorage.clear();
    mockedLayout.mockReset();
  });

  it('applies positions and routes and records an undo step for a user layout', async () => {
    mockedLayout.mockResolvedValue(layoutResult);
    const { result, recordChange, onLayoutApplied } = setup();

    let applied = false;
    await act(async () => {
      applied = await result.current.arrange('user');
    });

    expect(applied).toBe(true);
    expect(recordChange).toHaveBeenCalledTimes(1);
    expect(result.current.classes.find(c => c.id === 'Child')).toMatchObject({ x: 10, y: 200 });
    expect(Object.values(result.current.edgeRoutes)[0].points).toEqual(layoutResult.routes.get('rel-0'));
    expect(onLayoutApplied).toHaveBeenCalledWith(result.current.classes, 'user');
    expect(result.current.arranging).toBe(false);
  });

  it('passes box sizes, group paths and the current top-left corner to the layout', async () => {
    mockedLayout.mockResolvedValue(layoutResult);
    const { result } = setup({ groupPath: ['core'] });

    await act(async () => {
      await result.current.arrange('initial');
    });

    expect(mockedLayout).toHaveBeenCalledWith(
      [
        { id: 'Parent', width: 190, height: 80, groupPath: ['core'] },
        { id: 'Child', width: 190, height: 80, groupPath: ['core'] },
      ],
      relationships,
      { origin: { x: 10, y: 20 } },
    );
  });

  it('does not record an undo step for the initial layout', async () => {
    mockedLayout.mockResolvedValue(layoutResult);
    const { result, recordChange } = setup();

    await act(async () => {
      await result.current.arrange('initial');
    });

    expect(recordChange).not.toHaveBeenCalled();
  });

  it('drops the result when a class moved while the layout ran', async () => {
    let resolveLayout: (value: typeof layoutResult) => void = () => {};
    mockedLayout.mockReturnValue(new Promise(resolve => {
      resolveLayout = resolve;
    }));
    const { result } = setup();

    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => {
      pending = result.current.arrange('user');
    });
    act(() => {
      result.current.setClasses(previous => previous.map(c => (
        c.id === 'Child' ? { ...c, x: 999 } : c
      )));
    });
    await act(async () => {
      resolveLayout(layoutResult);
      expect(await pending).toBe(false);
    });

    expect(result.current.classes.find(c => c.id === 'Child')?.x).toBe(999);
    expect(result.current.edgeRoutes).toEqual({});
  });

  it('reports layout errors', async () => {
    mockedLayout.mockRejectedValue(new Error('boom'));
    const { result } = setup();

    await act(async () => {
      await result.current.arrange('user');
    });

    expect(result.current.layoutError).toBe('Could not arrange the diagram. boom');
    expect(result.current.arranging).toBe(false);
  });

  it('saves, reloads and clears routes for the diagram file', async () => {
    mockedLayout.mockResolvedValue(layoutResult);
    const { result } = setup({ fileName: 'model.ecore' });

    await act(async () => {
      await result.current.arrange('user');
    });
    act(() => result.current.persistEdgeRoutes());
    expect(loadUmlEdgeRoutes('scope', 'model.ecore')).toEqual(result.current.edgeRoutes);

    act(() => result.current.clearEdgeRoutes());
    expect(result.current.edgeRoutes).toEqual({});

    act(() => result.current.reloadEdgeRoutes());
    expect(Object.keys(result.current.edgeRoutes)).toHaveLength(1);
  });

  it('does not store routes without a file name', () => {
    const { result } = setup();
    saveUmlEdgeRoutes('scope', 'model.ecore', {});
    act(() => result.current.persistEdgeRoutes());
    act(() => result.current.reloadEdgeRoutes());
    expect(result.current.edgeRoutes).toEqual({});
  });
});
