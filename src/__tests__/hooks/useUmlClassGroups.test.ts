import { act, renderHook } from '@testing-library/react';
import { useUmlClassGroups } from '../../hooks/useUmlClassGroups';
import { UML_PACKAGE_NODE_HEIGHT, umlPackageNodeId } from '../../utils/umlClassGroups';

interface TestClass {
  id: string;
  name: string;
  x: number;
  y: number;
  packagePath?: string[];
}

const classes: TestClass[] = [
  { id: 'a', name: 'A', x: 0, y: 0, packagePath: ['core'] },
  { id: 'b', name: 'B', x: 200, y: 0, packagePath: ['core'] },
  { id: 'c', name: 'C', x: 400, y: 0 },
];
const relationships = [
  { id: 'r1', sourceId: 'c', targetId: 'a', type: 'association' as const },
  { id: 'r2', sourceId: 'c', targetId: 'b', type: 'association' as const },
  { id: 'r3', sourceId: 'a', targetId: 'b', type: 'inheritance' as const },
];

function renderGroups(items: TestClass[] = classes) {
  return renderHook(({ list }) => useUmlClassGroups({
    classes: list,
    relationships,
    visibleClasses: list,
    visibleRelationships: relationships,
    boxWidth: 100,
    heightOf: () => 50,
  }), { initialProps: { list: items } });
}

describe('useUmlClassGroups', () => {
  it('groups by package when the model has packages', () => {
    const { result } = renderGroups();
    expect(result.current.groupingMode).toBe('package');
    expect(result.current.packagesAvailable).toBe(true);
    expect(result.current.frames.map(frame => frame.path)).toEqual([['core']]);
    expect(result.current.getGroupPath(classes[0])).toEqual(['core']);
    expect(result.current.getGroupPath(classes[2])).toBeUndefined();
  });

  it('starts without groups when the model has no packages', () => {
    const { result } = renderGroups(classes.map(({ packagePath: _ignored, ...rest }) => rest));
    expect(result.current.groupingMode).toBe('none');
    expect(result.current.frames).toEqual([]);
  });

  it('collapses a package into one node with bundled relationships and expands it again', () => {
    const { result } = renderGroups();
    act(() => result.current.toggleGroupCollapsed(['core']));

    const nodeId = umlPackageNodeId(['core']);
    expect(result.current.shownClasses.map(c => c.id)).toEqual(['c']);
    expect(result.current.packageNodes.map(node => node.id)).toEqual([nodeId]);
    expect(result.current.frames).toEqual([]);
    expect(result.current.shownRelationships).toEqual([
      expect.objectContaining({ sourceId: 'c', targetId: nodeId, label: '2 relationships' }),
    ]);
    expect(result.current.displayHeightOf(result.current.packageNodes[0])).toBe(UML_PACKAGE_NODE_HEIGHT);
    expect(result.current.displayHeightOf(classes[2])).toBe(50);

    act(() => result.current.toggleGroupCollapsed(['core']));
    expect(result.current.shownClasses).toHaveLength(3);
  });

  it('reveals a class hidden in a collapsed package', () => {
    const { result } = renderGroups();
    act(() => result.current.toggleGroupCollapsed(['core']));
    act(() => result.current.revealClass('a'));
    expect(result.current.packageNodes).toEqual([]);
  });

  it('suggests arranging again after the grouping changed and keeps getGroupPath stable', () => {
    const { result, rerender } = renderGroups();
    const initialGetGroupPath = result.current.getGroupPath;
    expect(result.current.groupingChanged).toBe(false);

    act(() => result.current.setGroupingMode('cluster'));
    expect(result.current.groupingChanged).toBe(true);
    expect(result.current.getGroupPath).toBe(initialGetGroupPath);
    expect(result.current.getGroupPath(classes[2])).toEqual(['A cluster']);

    act(() => result.current.clearGroupingChanged());
    expect(result.current.groupingChanged).toBe(false);

    rerender({ list: [...classes, { id: 'd', name: 'D', x: 0, y: 300 }] });
    expect(result.current.getGroupPath).toBe(initialGetGroupPath);
  });

  it('removes the frames when grouping is turned off', () => {
    const { result } = renderGroups();
    act(() => result.current.setGroupingMode('none'));
    expect(result.current.frames).toEqual([]);
    expect(result.current.groupingChanged).toBe(false);
    expect(result.current.getGroupPath(classes[0])).toBeUndefined();
  });
});
