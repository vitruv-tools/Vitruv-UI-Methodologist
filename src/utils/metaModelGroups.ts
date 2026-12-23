import type { Edge, Node } from 'reactflow';
import { ECORE_FILE_BOX_SIZE } from '../components/flow/flowCanvasConstants';
import { DEPENDENCY_EDGE_ID_PREFIX, DEPENDENCY_EDGE_TYPE } from './ecoreDependencies';

/**
 * Meta model boxes the user grouped (#793), e.g. a meta model and the dependencies it brought along
 * (#794). A collapsed group is drawn as one stack of cards instead of its boxes.
 *
 * Members are remembered by a key that survives a reload: the library meta model of the box, or
 * the box's node id while it has none.
 */
export interface MetaModelGroup {
  id: string;
  /** Key of the member whose name the group shows and where the stack is drawn. */
  primaryKey: string;
  memberKeys: string[];
  collapsed: boolean;
}

/** A group with the boxes of its members that the canvas shows; only groups of 2 or more. */
export interface ResolvedMetaModelGroup {
  group: MetaModelGroup;
  primaryId: string;
  memberIds: string[];
}

export const META_MODEL_GROUP_NODE_TYPE = 'metaModelGroup';
export const META_MODEL_GROUP_FRAME_NODE_TYPE = 'metaModelGroupFrame';
export const GROUPED_RELATION_EDGE_TYPE = 'groupedRelation';
const GROUP_NODE_ID_PREFIX = 'metamodel-group:';
const GROUP_FRAME_ID_PREFIX = 'metamodel-group-frame:';
const GROUPED_RELATION_ID_PREFIX = 'grouped-relation:';

/** Cards drawn behind the front card of a collapsed group, and how far each one is offset. */
export const GROUP_STACK_DEPTH = 2;
export const GROUP_STACK_OFFSET = 6;
export const GROUP_NODE_SIZE = {
  width: ECORE_FILE_BOX_SIZE.width + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
  height: ECORE_FILE_BOX_SIZE.height + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
};
/** Space between a group's frame and its members' boxes, and the frame's header above them. */
export const FRAME_PADDING = 18;
export const FRAME_HEADER_HEIGHT = 30;

export const groupNodeId = (groupId: string): string => `${GROUP_NODE_ID_PREFIX}${groupId}`;
const groupFrameId = (groupId: string): string => `${GROUP_FRAME_ID_PREFIX}${groupId}`;

/** The group whose stack or frame a node id belongs to. */
export function groupIdOfNodeId(id: string): string | undefined {
  if (id.startsWith(GROUP_NODE_ID_PREFIX)) return id.slice(GROUP_NODE_ID_PREFIX.length);
  if (id.startsWith(GROUP_FRAME_ID_PREFIX)) return id.slice(GROUP_FRAME_ID_PREFIX.length);
  return undefined;
}

/** Whether a node id belongs to a group's stack of cards, as opposed to its frame. */
export const isGroupStackNodeId = (id: string): boolean => id.startsWith(GROUP_NODE_ID_PREFIX);

export const isGroupedRelationEdgeId = (id: string): boolean => id.startsWith(GROUPED_RELATION_ID_PREFIX);

function libraryIdOf(node: Node): number | undefined {
  const { metaModelSourceId, metaModelId } = node.data ?? {};
  if (typeof metaModelSourceId === 'number') return metaModelSourceId;
  return typeof metaModelId === 'number' ? metaModelId : undefined;
}

export const libraryGroupKey = (libraryId: number): string => `mm:${libraryId}`;

/** The key a box is remembered by in a group. */
export function groupMemberKey(node: Node): string {
  const libraryId = libraryIdOf(node);
  return libraryId === undefined ? `id:${node.id}` : libraryGroupKey(libraryId);
}

function boxesByKey(nodes: Node[]): Map<string, Node> {
  const byKey = new Map<string, Node>();
  for (const node of nodes) {
    if (node.type !== 'ecoreFile') continue;
    const { metaModelSourceId, metaModelId } = node.data ?? {};
    for (const id of [metaModelSourceId, metaModelId]) {
      if (typeof id === 'number' && !byKey.has(libraryGroupKey(id))) byKey.set(libraryGroupKey(id), node);
    }
    byKey.set(`id:${node.id}`, node);
  }
  return byKey;
}

/** The groups with at least 2 of their members on the canvas, with those members' boxes. */
export function resolveMetaModelGroups(groups: MetaModelGroup[], nodes: Node[]): ResolvedMetaModelGroup[] {
  if (groups.length === 0) return [];
  const byKey = boxesByKey(nodes);
  return groups.flatMap(group => {
    const memberIds = [...new Set(group.memberKeys.flatMap(key => {
      const node = byKey.get(key);
      return node ? [node.id] : [];
    }))];
    if (memberIds.length < 2) return [];
    const primaryId = byKey.get(group.primaryKey)?.id ?? memberIds[0];
    return [{ group, primaryId: memberIds.includes(primaryId) ? primaryId : memberIds[0], memberIds }];
  });
}

/**
 * Adds a group of the given members; members leave the groups they were in before, and groups left
 * with fewer than 2 members are dissolved. Returns the groups unchanged for fewer than 2 members.
 */
export function addMetaModelGroup(
  groups: MetaModelGroup[],
  group: MetaModelGroup,
): MetaModelGroup[] {
  const memberKeys = [...new Set(group.memberKeys)];
  if (memberKeys.length < 2) return groups;
  const primaryKey = memberKeys.includes(group.primaryKey) ? group.primaryKey : memberKeys[0];
  return [...withoutMembers(groups.filter(other => other.id !== group.id), memberKeys), { ...group, primaryKey, memberKeys }];
}

/** Takes members out of their groups and dissolves the groups left with fewer than 2 members. */
export function withoutMembers(groups: MetaModelGroup[], keys: Iterable<string>): MetaModelGroup[] {
  const removed = new Set(keys);
  let changed = false;
  const next = groups.flatMap(group => {
    if (!group.memberKeys.some(key => removed.has(key))) return [group];
    changed = true;
    const memberKeys = group.memberKeys.filter(key => !removed.has(key));
    if (memberKeys.length < 2) return [];
    const primaryKey = memberKeys.includes(group.primaryKey) ? group.primaryKey : memberKeys[0];
    return [{ ...group, memberKeys, primaryKey }];
  });
  return changed ? next : groups;
}

export function setMetaModelGroupCollapsed(groups: MetaModelGroup[], groupId: string, collapsed: boolean): MetaModelGroup[] {
  return groups.map(group => (group.id === groupId && group.collapsed !== collapsed ? { ...group, collapsed } : group));
}

export function removeMetaModelGroup(groups: MetaModelGroup[], groupId: string): MetaModelGroup[] {
  return groups.filter(group => group.id !== groupId);
}

/**
 * The member a group is named after: the one no other member depends on, preferring the one with
 * the most dependencies; else the first one.
 */
export function choosePrimaryMember(memberIds: string[], dependencyEdges: Edge[]): string {
  const members = new Set(memberIds);
  const inner = dependencyEdges.filter(edge => members.has(edge.source) && members.has(edge.target));
  const dependedOn = new Set(inner.map(edge => edge.target));
  const outgoing = (id: string) => inner.filter(edge => edge.source === id).length;
  const roots = memberIds.filter(id => !dependedOn.has(id));
  const candidates = roots.length > 0 ? roots : memberIds;
  return candidates.reduce((best, id) => (outgoing(id) > outgoing(best) ? id : best), candidates[0]);
}

/** The members of collapsed groups, by the node id of their group's stack. */
export function collapsedMemberMap(resolved: ResolvedMetaModelGroup[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const { group, memberIds } of resolved) {
    if (!group.collapsed) continue;
    for (const id of memberIds) map.set(id, groupNodeId(group.id));
  }
  return map;
}

export interface MetaModelGroupActions {
  onToggleCollapsed: (groupId: string, collapsed: boolean) => void;
  onUngroup: (groupId: string) => void;
}

export interface MetaModelGroupNodeData {
  groupId: string;
  name: string;
  memberCount: number;
  domain?: string;
  fileName?: string;
  actions: MetaModelGroupActions;
}

function displayNameOf(node: Node): string {
  const { displayName, fileName } = node.data ?? {};
  if (typeof displayName === 'string' && displayName) return displayName;
  return typeof fileName === 'string' ? fileName.replace(/\.ecore$/i, '') : node.id;
}

/** Where a box is on the canvas and how big. */
export function memberRect(node: Node) {
  return {
    x: node.position.x,
    y: node.position.y,
    width: typeof node.width === 'number' ? node.width : ECORE_FILE_BOX_SIZE.width,
    height: typeof node.height === 'number' ? node.height : ECORE_FILE_BOX_SIZE.height,
  };
}

/**
 * The nodes that draw the groups: a stack of cards where the primary member is for a collapsed
 * group, a frame around the members of an expanded one. They are hidden while all members are,
 * e.g. in the reaction view. A stack can be dragged when the canvas lets boxes be dragged.
 */
export function buildMetaModelGroupNodes(
  resolved: ResolvedMetaModelGroup[],
  nodes: Node[],
  { actions }: { actions: MetaModelGroupActions },
): Node[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  return resolved.flatMap<Node>(({ group, primaryId, memberIds }) => {
    const primary = byId.get(primaryId);
    if (!primary) return [];
    const hidden = memberIds.every(id => byId.get(id)?.hidden === true);
    const data: MetaModelGroupNodeData = {
      groupId: group.id,
      name: displayNameOf(primary),
      memberCount: memberIds.length,
      domain: primary.data?.domain,
      fileName: primary.data?.fileName,
      actions,
    };
    if (group.collapsed) {
      return [{
        id: groupNodeId(group.id),
        type: META_MODEL_GROUP_NODE_TYPE,
        // The front card covers the primary member's box; the cards behind stick out above it.
        position: { x: primary.position.x, y: primary.position.y - GROUP_STACK_DEPTH * GROUP_STACK_OFFSET },
        data,
        width: GROUP_NODE_SIZE.width,
        height: GROUP_NODE_SIZE.height,
        ...(hidden ? { draggable: false } : {}),
        // Its buttons stay usable on a locked canvas, where React Flow would let the pointer through.
        style: { pointerEvents: 'all' },
        selectable: false,
        connectable: false,
        deletable: false,
        focusable: false,
        hidden,
      }];
    }
    const rects = memberIds.flatMap(id => (byId.has(id) ? [memberRect(byId.get(id)!)] : []));
    const left = Math.min(...rects.map(rect => rect.x)) - FRAME_PADDING;
    const top = Math.min(...rects.map(rect => rect.y)) - FRAME_PADDING - FRAME_HEADER_HEIGHT;
    const right = Math.max(...rects.map(rect => rect.x + rect.width)) + FRAME_PADDING;
    const bottom = Math.max(...rects.map(rect => rect.y + rect.height)) + FRAME_PADDING;
    return [{
      id: groupFrameId(group.id),
      type: META_MODEL_GROUP_FRAME_NODE_TYPE,
      position: { x: left, y: top },
      data,
      width: right - left,
      height: bottom - top,
      style: { width: right - left, height: bottom - top },
      zIndex: -1,
      draggable: false,
      selectable: false,
      connectable: false,
      deletable: false,
      focusable: false,
      hidden,
    }];
  });
}

/** Hides the boxes of collapsed groups' members; returns the same array if there are none. */
export function hideCollapsedMembers(nodes: Node[], collapsedMembers: Map<string, string>): Node[] {
  if (collapsedMembers.size === 0) return nodes;
  return nodes.map(node => (collapsedMembers.has(node.id) && !node.hidden ? { ...node, hidden: true } : node));
}

/**
 * Edges as drawn with collapsed groups: edges between members of the same collapsed group are left
 * out, and edges to members of a collapsed group end at its stack instead (#793). Dependencies stay
 * dependencies. A relation that is the only one between its ends stays as it is, with its handles,
 * only ending at the stack; several are drawn as one stacked relation, which expands the groups at
 * its ends when clicked (`onExpand`).
 */
export function rerouteEdgesForGroups(
  edges: Edge[],
  collapsedMembers: Map<string, string>,
  onExpand?: (groupIds: string[]) => void,
): Edge[] {
  if (collapsedMembers.size === 0) return edges;
  const kept: Edge[] = [];
  const dependencies = new Map<string, Edge>();
  const relations = new Map<string, { source: string; target: string; edges: Edge[] }>();
  for (const edge of edges) {
    const source = collapsedMembers.get(edge.source) ?? edge.source;
    const target = collapsedMembers.get(edge.target) ?? edge.target;
    if (source === edge.source && target === edge.target) {
      kept.push(edge);
      continue;
    }
    if (source === target) continue;
    if (edge.type === DEPENDENCY_EDGE_TYPE) {
      const id = `${DEPENDENCY_EDGE_ID_PREFIX}${source}->${target}`;
      if (!dependencies.has(id)) {
        dependencies.set(id, {
          id,
          type: DEPENDENCY_EDGE_TYPE,
          source,
          target,
          deletable: false,
          focusable: false,
          updatable: false,
          interactionWidth: 0,
          zIndex: -1,
        });
      }
      continue;
    }
    const key = `${source}->${target}`;
    const pair = relations.get(key) ?? { source, target, edges: [] };
    pair.edges.push(edge);
    relations.set(key, pair);
  }
  const groupedRelations = [...relations.entries()].map(([key, { source, target, edges: pairEdges }]) => {
    if (pairEdges.length === 1) return { ...pairEdges[0], source, target };
    const groupIds = [source, target].flatMap(id => {
      const groupId = isGroupStackNodeId(id) ? groupIdOfNodeId(id) : undefined;
      return groupId === undefined ? [] : [groupId];
    });
    const first = pairEdges[0];
    return {
      id: `${GROUPED_RELATION_ID_PREFIX}${key}`,
      type: GROUPED_RELATION_EDGE_TYPE,
      source,
      target,
      data: {
        count: pairEdges.length,
        color: typeof first.style?.stroke === 'string' ? first.style.stroke : undefined,
        ...(onExpand ? { onExpand: () => onExpand(groupIds) } : {}),
      },
      deletable: false,
      focusable: false,
      updatable: false,
      // The edge draws its own wide line to click; React Flow's would select it instead.
      interactionWidth: 0,
    } satisfies Edge;
  });
  // A dependency that is kept as it is wins over the same dependency coming out of a group.
  const keptIds = new Set(kept.map(edge => edge.id));
  return [...kept, ...[...dependencies.values()].filter(edge => !keptIds.has(edge.id)), ...groupedRelations];
}

/**
 * Turns moves of a collapsed group's stack into moves of its members, by how far the stack moved,
 * so the members land where the stack is when the group is expanded again.
 */
export function memberMovesForStackMoves(
  changes: any[],
  resolved: ResolvedMetaModelGroup[],
  nodes: Node[],
): any[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  return changes.flatMap(change => {
    if (change.type !== 'position' || typeof change.id !== 'string' || !isGroupStackNodeId(change.id)) return [];
    const entry = resolved.find(({ group }) => groupNodeId(group.id) === change.id && group.collapsed);
    const primary = entry ? byId.get(entry.primaryId) : undefined;
    if (!entry || !primary) return [];
    const position = change.position as { x: number; y: number } | undefined;
    const dx = position ? position.x - primary.position.x : 0;
    const dy = position ? position.y + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET - primary.position.y : 0;
    return entry.memberIds.flatMap(id => {
      const member = byId.get(id);
      if (!member) return [];
      const moved = { x: member.position.x + dx, y: member.position.y + dy };
      return [{
        id,
        type: 'position',
        dragging: change.dragging,
        ...(position ? { position: moved, positionAbsolute: moved } : {}),
      }];
    });
  });
}
