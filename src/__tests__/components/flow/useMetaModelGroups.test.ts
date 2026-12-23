import { act, renderHook } from '@testing-library/react';
import type { Node } from 'reactflow';
import { useMetaModelGroups } from '../../../components/flow/useMetaModelGroups';
import { loadMetaModelGroups } from '../../../utils/metaModelGroupStorage';

const box = (id: string, libraryId: number): Node => ({
  id,
  type: 'ecoreFile',
  position: { x: 0, y: 0 },
  data: { fileName: `${id}.ecore`, metaModelId: libraryId, metaModelSourceId: libraryId },
});

const a = box('a', 1);
const b = box('b', 2);
const c = box('c', 3);

function renderGroups(nodes: Node[], projectId: string | null = '7') {
  return renderHook(
    ({ current, project }) => useMetaModelGroups(current, [], project),
    { initialProps: { current: nodes, project: projectId } },
  );
}

describe('useMetaModelGroups', () => {
  beforeEach(() => localStorage.clear());

  it('groups and collapses boxes and stores the group for the project', () => {
    const { result } = renderGroups([a, b, c]);

    let groupId: string | undefined;
    act(() => { groupId = result.current.groupBoxes(['a', 'b']); });

    expect(groupId).toBeDefined();
    expect(result.current.resolved).toHaveLength(1);
    expect([...result.current.collapsedMembers.keys()]).toEqual(['a', 'b']);
    expect(loadMetaModelGroups(7)).toEqual([{ id: groupId, primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true }]);
  });

  it('makes group ids from secure random values where randomUUID is missing, as over plain HTTP', () => {
    const randomUUID = vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(undefined as never);
    try {
      const { result } = renderGroups([a, b, c]);
      let first: string | undefined;
      let second: string | undefined;
      act(() => { first = result.current.groupBoxes(['a', 'b']); });
      act(() => { second = result.current.groupBoxes(['b', 'c']); });

      expect(first).toMatch(/^group-[0-9a-f]{32}$/);
      expect(second).toMatch(/^group-[0-9a-f]{32}$/);
      expect(second).not.toBe(first);
    } finally {
      randomUUID.mockRestore();
    }
  });

  it('groups library meta models before their boxes are on the canvas', () => {
    const { result, rerender } = renderGroups([]);

    act(() => { result.current.groupLibraryMetaModels(1, [2, 3]); });
    expect(result.current.resolved).toEqual([]);

    rerender({ current: [a, b, c], project: '7' });
    expect(result.current.resolved[0].memberIds).toEqual(['a', 'b', 'c']);
  });

  it('expands a group and dissolves it', () => {
    const { result } = renderGroups([a, b]);
    let groupId = '';
    act(() => { groupId = result.current.groupBoxes(['a', 'b']) ?? ''; });

    act(() => result.current.setCollapsed(groupId, false));
    expect(result.current.collapsedMembers.size).toBe(0);

    act(() => result.current.actions.onUngroup(groupId));
    expect(result.current.resolved).toEqual([]);
    expect(loadMetaModelGroups(7)).toEqual([]);
  });

  it('dissolves a group once fewer than 2 of its boxes are left after deleting', () => {
    const { result } = renderGroups([a, b, c]);
    act(() => { result.current.groupBoxes(['a', 'b', 'c']); });

    act(() => result.current.forgetBoxes(['c']));
    expect(loadMetaModelGroups(7)[0].memberKeys).toEqual(['mm:1', 'mm:2']);

    act(() => result.current.forgetBoxes(['b']));
    expect(loadMetaModelGroups(7)).toEqual([]);
  });

  it('keeps the members of boxes that are only gone for a while, e.g. after an undo', () => {
    const { result, rerender } = renderGroups([a, b, c]);
    act(() => { result.current.groupBoxes(['a', 'b']); });

    rerender({ current: [c], project: '7' });
    expect(result.current.resolved).toEqual([]);

    rerender({ current: [box('a2', 1), box('b2', 2), c], project: '7' });
    expect(result.current.resolved[0].memberIds).toEqual(['a2', 'b2']);
  });

  it('loads the groups of the project of the canvas', () => {
    const { result, rerender } = renderGroups([a, b]);
    act(() => { result.current.groupBoxes(['a', 'b']); });

    rerender({ current: [a, b], project: '8' });
    expect(result.current.resolved).toEqual([]);

    rerender({ current: [a, b], project: '7' });
    expect(result.current.resolved).toHaveLength(1);
  });

  it('takes over the groups saved with the project', () => {
    const { result } = renderGroups([a, b, c]);
    const saved = [{ id: 'saved', primaryKey: 'mm:3', memberKeys: ['mm:2', 'mm:3'], collapsed: false }];

    act(() => result.current.replaceGroups(saved));

    expect(result.current.resolved[0].primaryId).toBe('c');
    expect(loadMetaModelGroups(7)).toEqual(saved);
  });

  it('reports the changes of the user, not the groups taken over from others', () => {
    const onLocalChange = vi.fn();
    const { result } = renderHook(() => useMetaModelGroups([a, b, c], [], '7', { onLocalChange }));

    act(() => { result.current.groupBoxes(['a', 'b']); });
    expect(onLocalChange).toHaveBeenCalledTimes(1);
    expect(onLocalChange.mock.calls[0][0]).toHaveLength(1);

    act(() => result.current.replaceGroups([]));
    expect(onLocalChange).toHaveBeenCalledTimes(1);
  });
});

