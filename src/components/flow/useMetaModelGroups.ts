import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, Node } from 'reactflow';
import { loadMetaModelGroups, metaModelGroupsEqual, saveMetaModelGroups } from '../../utils/metaModelGroupStorage';
import {
  addMetaModelGroup,
  choosePrimaryMember,
  collapsedMemberMap,
  groupMemberKey,
  libraryGroupKey,
  type MetaModelGroup,
  type MetaModelGroupActions,
  removeMetaModelGroup,
  resolveMetaModelGroups,
  setMetaModelGroupCollapsed,
  withoutMembers,
} from '../../utils/metaModelGroups';

/** A new group id; `randomUUID` needs a secure context, `getRandomValues` does not. */
function newGroupId(): string {
  const uuid = globalThis.crypto.randomUUID?.();
  if (uuid) return uuid;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return `group-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

function sameEntries(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    if (b.get(key) !== value) return false;
  }
  return true;
}

/**
 * The meta model groups of a project (#793, #794), kept in the browser next to its layout.
 *
 * Boxes the user deletes leave their group ({@link forgetBoxes}), which is dissolved once fewer
 * than 2 members are left. Boxes that are only gone for a while, e.g. after an undo or while the
 * canvas loads, stay members; a group is just not drawn while fewer than 2 of its boxes are shown.
 *
 * @param projectId the project of the canvas, not the store's active one, which a cached tab
 *   doesn't update
 * @param onLocalChange called with the groups after the user changed them, e.g. to share them with
 *   the other users of the project; not for groups taken over with {@link replaceGroups}
 * @param onExpand called after the user expanded a group, e.g. to spread out boxes that overlap
 */
export function useMetaModelGroups(
  nodes: Node[],
  dependencyEdges: Edge[],
  projectId: string | number | null,
  {
    onLocalChange,
    onExpand,
  }: { onLocalChange?: (groups: MetaModelGroup[]) => void; onExpand?: (groupId: string) => void } = {},
) {
  const onLocalChangeRef = useRef(onLocalChange);
  onLocalChangeRef.current = onLocalChange;
  const onExpandRef = useRef(onExpand);
  onExpandRef.current = onExpand;
  const [groups, setGroups] = useState<MetaModelGroup[]>(() => loadMetaModelGroups(projectId));
  const groupsRef = useRef(groups);
  const projectRef = useRef(projectId);

  useEffect(() => {
    if (projectRef.current === projectId) return;
    projectRef.current = projectId;
    const loaded = loadMetaModelGroups(projectId);
    groupsRef.current = loaded;
    setGroups(loaded);
  }, [projectId]);

  const changeGroups = useCallback((update: (current: MetaModelGroup[]) => MetaModelGroup[], local = true) => {
    const next = update(groupsRef.current);
    if (next === groupsRef.current) return;
    groupsRef.current = next;
    setGroups(next);
    saveMetaModelGroups(projectRef.current, next);
    if (local) onLocalChangeRef.current?.(next);
  }, []);

  const resolved = useMemo(() => resolveMetaModelGroups(groups, nodes), [groups, nodes]);

  // Stays the same map while the same boxes are collapsed, so edges aren't rerouted for nothing.
  const collapsedRef = useRef<Map<string, string>>(new Map());
  const nextCollapsed = collapsedMemberMap(resolved);
  if (!sameEntries(nextCollapsed, collapsedRef.current)) collapsedRef.current = nextCollapsed;
  const collapsedMembers = collapsedRef.current;

  const setCollapsed = useCallback((groupId: string, collapsed: boolean) => {
    changeGroups(current => setMetaModelGroupCollapsed(current, groupId, collapsed));
    if (!collapsed) onExpandRef.current?.(groupId);
  }, [changeGroups]);

  const actions = useMemo<MetaModelGroupActions>(() => ({
    onToggleCollapsed: setCollapsed,
    onUngroup: groupId => changeGroups(current => removeMetaModelGroup(current, groupId)),
  }), [setCollapsed, changeGroups]);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const dependencyEdgesRef = useRef(dependencyEdges);
  dependencyEdgesRef.current = dependencyEdges;

  /** Groups and collapses boxes of the canvas, named after the one the others are dependencies of. */
  const groupBoxes = useCallback((nodeIds: string[]): string | undefined => {
    const boxes = nodesRef.current.filter(node => node.type === 'ecoreFile' && nodeIds.includes(node.id));
    if (boxes.length < 2) return undefined;
    const primaryId = choosePrimaryMember(boxes.map(box => box.id), dependencyEdgesRef.current);
    const primary = boxes.find(box => box.id === primaryId) ?? boxes[0];
    const id = newGroupId();
    changeGroups(current => addMetaModelGroup(current, {
      id,
      primaryKey: groupMemberKey(primary),
      memberKeys: boxes.map(groupMemberKey),
      collapsed: true,
    }));
    return id;
  }, [changeGroups]);

  /** Groups and collapses library meta models, also before their boxes are on the canvas. */
  const groupLibraryMetaModels = useCallback((
    primaryLibraryId: number,
    memberLibraryIds: number[],
  ): string | undefined => {
    const memberKeys = [...new Set([primaryLibraryId, ...memberLibraryIds])].map(libraryGroupKey);
    if (memberKeys.length < 2) return undefined;
    const id = newGroupId();
    changeGroups(current => addMetaModelGroup(current, {
      id,
      primaryKey: libraryGroupKey(primaryLibraryId),
      memberKeys,
      collapsed: true,
    }));
    return id;
  }, [changeGroups]);

  /** The user deleted these boxes: they leave their groups. */
  const forgetBoxes = useCallback((nodeIds: string[]) => {
    const keys = nodesRef.current.filter(node => nodeIds.includes(node.id) && node.type === 'ecoreFile').map(groupMemberKey);
    if (keys.length > 0) changeGroups(current => withoutMembers(current, keys));
  }, [changeGroups]);

  /** Takes over the groups saved with the project, e.g. once its V-SUM layout is loaded. */
  const replaceGroups = useCallback((next: MetaModelGroup[]) => {
    changeGroups(current => (metaModelGroupsEqual(current, next) ? current : next), false);
  }, [changeGroups]);

  return {
    resolved,
    collapsedMembers,
    actions,
    setCollapsed,
    groupBoxes,
    groupLibraryMetaModels,
    forgetBoxes,
    replaceGroups,
  };
}
