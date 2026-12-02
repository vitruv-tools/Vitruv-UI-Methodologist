import type { Edge, Node } from 'reactflow';
import { canonicalJson } from '../../collaboration/projectState';
import type { Position } from '../../collaboration/document';
import type { EditableVsumMetaModelRelation } from '../../types/EditableVsumDetails';
import { parseFineGranularRelationSet } from '../../utils/workspaceSnapshotUtils';

/*
 * How changes of other users in the shared project are shown on the canvas. These are the pure
 * parts: each takes the nodes and edges (or the Low Code store's relations) and returns the new
 * ones, or the same array if nothing changes, so that nothing re-renders for no reason.
 *
 * Metamodels are identified like the shared document does: by the library ID in `metaModelSourceId`,
 * or by `metaModelId` for a box that has none.
 */

/** The library ID a box is keyed by in the shared document. */
export function metaModelDocumentId(node: Node): number | undefined {
  const id = node.data?.metaModelSourceId ?? node.data?.metaModelId;
  return typeof id === 'number' ? id : undefined;
}

function findBox(nodes: Node[], sourceId: number): Node | undefined {
  return nodes.find((node) => node.type === 'ecoreFile' && metaModelDocumentId(node) === sourceId);
}

/** The namespace a bounding box of the reaction view was made for. */
function boundingBoxNsUri(node: Node): string | undefined {
  const nsUri = node.data?.nsUri;
  if (typeof nsUri === 'string' && nsUri !== '') {
    return nsUri;
  }
  return node.id.startsWith('bbox-') ? node.id.slice('bbox-'.length) : undefined;
}

/**
 * Removes the box of a metamodel with the edges that end at it. A metamodel that is expanded in the
 * reaction view is removed completely: its bounding box and the nodes inside it.
 */
export function removeMetaModelFromCanvas(
  nodes: Node[],
  edges: Edge[],
  sourceId: number,
): { nodes: Node[]; edges: Edge[] } {
  const boxes = nodes.filter((node) => node.type === 'ecoreFile' && metaModelDocumentId(node) === sourceId);
  if (boxes.length === 0) {
    return { nodes, edges };
  }
  const removed = new Set(boxes.map((box) => box.id));
  const nsUris = new Set(boxes.map((box) => box.data?.nsUri).filter((nsUri): nsUri is string => typeof nsUri === 'string'));
  const boundingBoxes = nodes.filter((node) => node.type === 'boundingBox' && nsUris.has(boundingBoxNsUri(node) ?? ''));
  for (const boundingBox of boundingBoxes) {
    removed.add(boundingBox.id);
  }
  for (const node of nodes) {
    if (boundingBoxes.some((boundingBox) => boundingBox.id === node.data?.group)) {
      removed.add(node.id);
    }
  }
  return {
    nodes: nodes.filter((node) => !removed.has(node.id)),
    edges: edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)),
  };
}

/** Moves the boxes of metamodels. A box the user is dragging stays where the user has it. */
export function moveMetaModelBoxes(nodes: Node[], positions: ReadonlyMap<number, Position>): Node[] {
  let changed = false;
  const moved = nodes.map((node) => {
    const id = node.type === 'ecoreFile' ? metaModelDocumentId(node) : undefined;
    const position = id === undefined ? undefined : positions.get(id);
    if (position === undefined || node.dragging || (node.position.x === position.x && node.position.y === position.y)) {
      return node;
    }
    changed = true;
    return { ...node, position: { x: position.x, y: position.y } };
  });
  return changed ? moved : nodes;
}

/**
 * Shows a relation as the reaction edge between the boxes of its two metamodels: changes the
 * reaction file of the edge the pair has, or adds an edge made by `createEdge`. Nothing happens
 * while a box is missing, e.g. because it is still being added.
 */
export function upsertReactionEdge(
  nodes: Node[],
  edges: Edge[],
  relation: { sourceId: number; targetId: number; reactionFileId: number | null },
  createEdge: (source: Node, target: Node, data: { reactionFileId: number | null }) => Edge,
): Edge[] {
  const source = findBox(nodes, relation.sourceId);
  const target = findBox(nodes, relation.targetId);
  if (source === undefined || target === undefined) {
    return edges;
  }
  const existing = edges.find((edge) => edge.type === 'reactions' && edge.source === source.id && edge.target === target.id);
  if (existing === undefined) {
    return [...edges, createEdge(source, target, { reactionFileId: relation.reactionFileId })];
  }
  if ((existing.data?.reactionFileId ?? null) === relation.reactionFileId) {
    return edges;
  }
  return edges.map((edge) =>
    edge === existing ? { ...edge, data: { ...edge.data, reactionFileId: relation.reactionFileId } } : edge,
  );
}

/** Removes the reaction edge from one metamodel to another. */
export function removeReactionEdge(nodes: Node[], edges: Edge[], sourceId: number, targetId: number): Edge[] {
  const source = findBox(nodes, sourceId);
  const target = findBox(nodes, targetId);
  if (source === undefined || target === undefined) {
    return edges;
  }
  const remaining = edges.filter((edge) => !(edge.type === 'reactions' && edge.source === source.id && edge.target === target.id));
  return remaining.length === edges.length ? edges : remaining;
}

/** A relation as the shared document has it. */
export interface SharedRelation {
  sourceId: number;
  targetId: number;
  reactionFileId: number | null;
  /** The mappings as plain JSON, in the form the backend uses. */
  fineGranular: Record<string, unknown>[];
}

/**
 * Brings a relation of the shared document into the relations of the Low Code store, which the
 * reaction editor and the reaction view read the mappings from.
 */
export function applyRelationToStore(
  relations: EditableVsumMetaModelRelation[],
  relation: SharedRelation,
): EditableVsumMetaModelRelation[] {
  const mappings = parseFineGranularRelationSet(relation.fineGranular);
  const existing = relations.find((r) => r.sourceId === relation.sourceId && r.targetId === relation.targetId);
  if (existing === undefined) {
    return [
      ...relations,
      {
        id: 0,
        sourceId: relation.sourceId,
        targetId: relation.targetId,
        reactionFileId: relation.reactionFileId,
        reactionFileStorageId: relation.reactionFileId,
        fineGranularMetaModelRelationSet: mappings,
      },
    ];
  }
  if (
    existing.reactionFileId === relation.reactionFileId &&
    canonicalJson(existing.fineGranularMetaModelRelationSet) === canonicalJson(mappings)
  ) {
    return relations;
  }
  return relations.map((r) =>
    r === existing
      ? {
          ...r,
          reactionFileId: relation.reactionFileId,
          reactionFileStorageId: relation.reactionFileId,
          fineGranularMetaModelRelationSet: mappings,
        }
      : r,
  );
}

/** Removes a relation from the relations of the Low Code store. */
export function removeRelationFromStore(
  relations: EditableVsumMetaModelRelation[],
  sourceId: number,
  targetId: number,
): EditableVsumMetaModelRelation[] {
  const remaining = relations.filter((r) => !(r.sourceId === sourceId && r.targetId === targetId));
  return remaining.length === relations.length ? relations : remaining;
}

/*
 * Deleted metamodels. A metamodel that is deleted in the shared project stays on the canvas, greyed
 * out, until it is restored or deleted for good. It is a node of its own type, which the rest of the
 * canvas (saving, relations, views, metrics) doesn't know, kept apart from the canvas's nodes and
 * edges and only added to what React Flow draws.
 */

/** Node type of a deleted metamodel. */
export const DELETED_META_MODEL_NODE_TYPE = 'deletedMetaModel';
/** Edge type of a relation to a deleted metamodel. */
export const DELETED_RELATION_EDGE_TYPE = 'deletedRelation';

/**
 * Size of the box of a deleted metamodel, the same as a live box. It is given to React Flow with the
 * node: its measurements arrive as changes, which aren't kept, since the node isn't in the canvas's state.
 */
export const DELETED_META_MODEL_SIZE = { width: 118, height: 126 } as const;

const DELETED_META_MODEL_ID_PREFIX = 'deleted-metamodel-';
const DELETED_RELATION_ID_PREFIX = 'deleted-relation-';

/** What the shared project has deleted, as the canvas shows it. */
export interface DeletedMetaModels {
  metaModels: { sourceId: number; name: string; position: Position | null }[];
  /** Relations to at least one deleted metamodel, by library IDs. */
  relations: { sourceId: number; targetId: number }[];
}

/** A deleted metamodel with the place the canvas shows it at. */
export interface PlacedDeletedMetaModel {
  sourceId: number;
  name: string;
  position: Position;
}

/** What a user can do with a deleted metamodel; nothing for a user who may only look. */
export interface DeletedMetaModelActions {
  onRestore: (sourceId: number) => void;
  onRequestDeletePermanently: (sourceId: number, name: string) => void;
}

/** What the node of a deleted metamodel shows. */
export interface DeletedMetaModelNodeData {
  sourceId: number;
  name: string;
  /** Without them, there is no menu. */
  actions?: DeletedMetaModelActions;
}

export function deletedMetaModelNodeId(sourceId: number): string {
  return `${DELETED_META_MODEL_ID_PREFIX}${sourceId}`;
}

/** The library ID of the deleted metamodel a node ID belongs to, if it is one. */
export function deletedMetaModelSourceId(id: string): number | undefined {
  if (!id.startsWith(DELETED_META_MODEL_ID_PREFIX)) return undefined;
  const sourceId = Number(id.slice(DELETED_META_MODEL_ID_PREFIX.length));
  return Number.isSafeInteger(sourceId) && sourceId > 0 ? sourceId : undefined;
}

/** A deleted metamodel the user drags: where it is now (if the change says), and whether the drag goes on. */
export interface DeletedMetaModelMove {
  sourceId: number;
  position?: Position;
  dragging: boolean;
}

/** The moves of deleted metamodels among React Flow's node changes. */
export function deletedMetaModelMoves(changes: unknown[]): DeletedMetaModelMove[] {
  return changes.flatMap((change) => {
    const { id, type, position, dragging } = change as { id?: unknown; type?: unknown; position?: Position; dragging?: unknown };
    const sourceId = typeof id === 'string' && type === 'position' ? deletedMetaModelSourceId(id) : undefined;
    if (sourceId === undefined) return [];
    return [{ sourceId, dragging: dragging === true, ...(position ? { position: { x: position.x, y: position.y } } : {}) }];
  });
}

/** Moves deleted metamodels; returns the same array if none moves. */
export function moveDeletedMetaModels(
  placed: PlacedDeletedMetaModel[],
  positions: ReadonlyMap<number, Position>,
): PlacedDeletedMetaModel[] {
  let changed = false;
  const moved = placed.map((model) => {
    const position = positions.get(model.sourceId);
    if (position === undefined || (position.x === model.position.x && position.y === model.position.y)) return model;
    changed = true;
    return { ...model, position: { x: position.x, y: position.y } };
  });
  return changed ? moved : placed;
}

/** Whether a node or edge ID is one of a deleted metamodel or of a relation to one. */
export function isDeletedElementId(id: string): boolean {
  return id.startsWith(DELETED_META_MODEL_ID_PREFIX) || id.startsWith(DELETED_RELATION_ID_PREFIX);
}

/** Leaves out the React Flow changes of deleted metamodels and their relations, which aren't in the canvas's state. */
export function withoutDeletedElementChanges<T>(changes: T[]): T[] {
  const kept = changes.filter((change) => {
    const id = (change as { id?: unknown }).id;
    return typeof id !== 'string' || !isDeletedElementId(id);
  });
  return kept.length === changes.length ? changes : kept;
}

/**
 * Gives each deleted metamodel a place: its position in the project, else where it was shown
 * before, else a free place found by `findPlace` next to what is already placed.
 */
export function placeDeletedMetaModels(
  deleted: DeletedMetaModels['metaModels'],
  previous: readonly PlacedDeletedMetaModel[],
  occupied: { position: Position }[],
  findPlace: (occupied: { position: Position }[]) => Position,
): PlacedDeletedMetaModel[] {
  const before = new Map(previous.map((model) => [model.sourceId, model.position]));
  const taken = [...occupied, ...deleted.flatMap((model) => (model.position === null ? [] : [{ position: model.position }]))];
  return deleted.map(({ sourceId, name, position }) => {
    let place = position ?? before.get(sourceId);
    if (place === undefined) {
      place = findPlace(taken);
      taken.push({ position: place });
    }
    return { sourceId, name, position: { x: place.x, y: place.y } };
  });
}

/**
 * The nodes of deleted metamodels. A metamodel that also has a live box on the canvas (e.g. one the
 * user just added again) isn't shown as deleted. They can't be selected, connected or deleted by
 * React Flow; a user who may change the project (who gets `actions`) can drag them.
 */
export function buildDeletedMetaModelNodes(
  deleted: readonly PlacedDeletedMetaModel[],
  nodes: Node[],
  { actions, hidden = false }: { actions?: DeletedMetaModelActions; hidden?: boolean } = {},
): Node<DeletedMetaModelNodeData>[] {
  return deleted
    .filter(({ sourceId }) => findBox(nodes, sourceId) === undefined)
    .map(({ sourceId, name, position }) => ({
      id: deletedMetaModelNodeId(sourceId),
      type: DELETED_META_MODEL_NODE_TYPE,
      position,
      data: { sourceId, name, ...(actions === undefined ? {} : { actions }) },
      width: DELETED_META_MODEL_SIZE.width,
      height: DELETED_META_MODEL_SIZE.height,
      draggable: actions !== undefined && !hidden,
      selectable: false,
      connectable: false,
      deletable: false,
      focusable: false,
      hidden,
    }));
}

/**
 * The greyed edges of relations to deleted metamodels. An end at a live metamodel is its box, an end
 * at a deleted one the node of the deleted metamodel; a relation with an end that isn't shown is
 * left out.
 */
export function buildDeletedRelationEdges(
  relations: DeletedMetaModels['relations'],
  nodes: Node[],
  deletedNodes: Node<DeletedMetaModelNodeData>[],
): Edge[] {
  const deletedIds = new Map(deletedNodes.map((node) => [node.data.sourceId, node.id]));
  const nodeIdOf = (sourceId: number): string | undefined => findBox(nodes, sourceId)?.id ?? deletedIds.get(sourceId);
  return relations.flatMap(({ sourceId, targetId }) => {
    const source = nodeIdOf(sourceId);
    const target = nodeIdOf(targetId);
    if (source === undefined || target === undefined) {
      return [];
    }
    // Edges have no `selectable` in React Flow 11: a click selects nothing, since the line takes no
    // pointer events, and select changes are left out (see withoutDeletedElementChanges).
    const edge: Edge = {
      id: `${DELETED_RELATION_ID_PREFIX}${sourceId}-${targetId}`,
      type: DELETED_RELATION_EDGE_TYPE,
      source,
      target,
      deletable: false,
      focusable: false,
      updatable: false,
      interactionWidth: 0,
    };
    return [edge];
  });
}
