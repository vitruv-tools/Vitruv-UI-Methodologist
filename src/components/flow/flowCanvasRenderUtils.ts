import React from 'react';
import { Edge, Node, ReactFlowInstance } from 'reactflow';
import { ConnectionDragState, HandlePosition, PendingDeleteState } from './flowCanvasTypes';
import { FINE_REACTION_SEPARATION } from '../../utils/reactionEdgeGeometry';
import type { ExpandedUmlEdgeLayout } from '../../utils/expandedUmlLayout';

/**
 * Cursor communicating add-reaction mode: `cell` while waiting for the source
 * box, `crosshair` once a source is picked and a target is expected.
 */
export function getReactionModeCursor(
  addReactionMode: boolean | undefined,
  reactionSourceId: string | null,
): React.CSSProperties['cursor'] {
  if (!addReactionMode) return undefined;
  if (reactionSourceId) return 'crosshair';
  return 'cell';
}

/** Wording for the delete confirmation, matched to what is actually selected. */
export function getPendingDeleteConfirmMessage(pendingDelete: PendingDeleteState | null): string {
  if (!pendingDelete) {
    return 'Do you really want to remove this element from the canvas?';
  }

  const files = pendingDelete.fileIds.length;
  const hasEdges = pendingDelete.edgeIds.length > 0;
  const hasOtherNodes = pendingDelete.nodeIds.length > 0;

  if (files > 0 && (hasEdges || hasOtherNodes)) {
    return files === 1
      ? 'Remove the selected connection(s) and the meta model from the canvas?'
      : `Remove the selected connection(s) and the ${files} meta models from the canvas?`;
  }
  if (files > 1) {
    return `Remove the ${files} selected meta models from the canvas?`;
  }
  if (hasEdges) {
    return 'Remove the selected connection from the canvas?';
  }
  return 'Do you really want to remove this element from the canvas?';
}

export interface EdgeDistributionSlot {
  edgeId: string;
  index: number;
  total: number;
}

export interface UmlMergeInfo {
  mergePoint?: { x: number; y: number; mergeGroupId: string };
  hasMerge: boolean;
  isFirstInMergeGroup: boolean;
  mergeGroupSourceNodes: string[];
}

export interface MapFlowEdgeContext {
  readOnly: boolean;
  routingStyle: 'curved' | 'orthogonal';
  hoveredMergeGroup: string | null;
  getDistribution: (edge: Edge) => {
    sourceData?: EdgeDistributionSlot;
    targetData?: EdgeDistributionSlot;
  };
  getUmlMerge: (edge: Edge) => UmlMergeInfo;
  handleMergeGroupHover: (groupId: string | null) => void;
  handleEdgeDoubleClick: (edgeId: string) => void;
  handleEdgeDragStart: (edgeId: string) => void;
  handleEdgeDrag: (edgeId: string, point: { x: number; y: number }) => void;
  handleEdgeDragEnd: (edgeId: string, point: { x: number; y: number }) => void;
  handleEdgeHandleChange: (edgeId: string, newSourceHandle: string, newTargetHandle: string) => void;
  handleEdgeReorderRequest: (edgeId: string, controlPoint: { x: number; y: number }) => void;
  handleEdgeRouteChange?: (edgeId: string, points: Array<{ x: number; y: number }>) => void;
  getFineParallel?: (edge: Edge) => { index: number; total: number } | undefined;
  getReactionRoute?: (edge: Edge) => { points: Array<{ x: number; y: number }> } | undefined;
  getExpandedUmlLayout?: (edge: Edge) => ExpandedUmlEdgeLayout | undefined;
}

function reactionEdgeInteractionHandlers(
  edgeId: string,
  editable: boolean,
  ctx: MapFlowEdgeContext,
) {
  if (!editable) {
    return {
      onEdgeDragStart: undefined,
      onEdgeDrag: undefined,
      onEdgeDragEnd: undefined,
      onHandleChange: undefined,
      onReorderRequest: undefined,
      onRouteChange: undefined,
    };
  }

  return {
    onEdgeDragStart: ctx.handleEdgeDragStart,
    onEdgeDrag: ctx.handleEdgeDrag,
    onEdgeDragEnd: ctx.handleEdgeDragEnd,
    onHandleChange: ctx.handleEdgeHandleChange,
    onReorderRequest: ctx.handleEdgeReorderRequest,
    onRouteChange: ctx.handleEdgeRouteChange,
  };
}

function mappedEdgeDoubleClick(
  edge: Edge,
  ctx: MapFlowEdgeContext,
  isReaction: boolean,
  isFineReaction: boolean,
) {
  if (!isReaction && !isFineReaction) return undefined;
  return () => ctx.handleEdgeDoubleClick(edge.id);
}

function mappedCustomControlPoint(edge: Edge, isFineReaction: boolean) {
  if (isFineReaction) return undefined;
  if (edge.data?.expandedIntraModel) return undefined;
  return edge.data?.customControlPoint;
}

function fineReactionVisuals(
  edge: Edge,
  isFineReaction: boolean,
  routingStyle: MapFlowEdgeContext['routingStyle'],
  fineParallel: { index: number; total: number } | undefined,
) {
  if (!isFineReaction) {
    return {
      routingStyle,
      fineGranular: false,
      sourceHandleId: undefined,
      targetHandleId: undefined,
      parallelIndex: edge.data?.parallelIndex,
      parallelCount: edge.data?.parallelCount,
      separation: 36,
    };
  }
  return {
    routingStyle: 'curved' as const,
    fineGranular: true,
    sourceHandleId: edge.sourceHandle,
    targetHandleId: edge.targetHandle,
    parallelIndex: fineParallel?.index,
    parallelCount: fineParallel?.total,
    separation: FINE_REACTION_SEPARATION,
  };
}

export function mapFlowCanvasEdge(edge: Edge, ctx: MapFlowEdgeContext): Edge {
  const { sourceData, targetData } = ctx.getDistribution(edge);
  const {
    mergePoint,
    hasMerge,
    isFirstInMergeGroup,
    mergeGroupSourceNodes,
  } = ctx.getUmlMerge(edge);
  const isReaction = edge.type === 'reactions';
  const isFineReaction = edge.type === 'fine-granular-reaction';
  const isUml = edge.type === 'uml';
  const expandedLayout = isUml && edge.data?.expandedIntraModel ? ctx.getExpandedUmlLayout?.(edge) : undefined;

  return {
    ...edge,
    data: {
      ...edge.data,
      mergePoint,
      hasMerge,
      isFirstInMergeGroup,
      mergeGroupSourceNodes,
      hoveredMergeGroup: ctx.hoveredMergeGroup,
      onMergeGroupHover: isUml ? ctx.handleMergeGroupHover : undefined,
      onDoubleClick: mappedEdgeDoubleClick(edge, ctx, isReaction, isFineReaction),
      readOnly: isReaction ? ctx.readOnly : undefined,
      ...fineReactionVisuals(edge, isFineReaction, ctx.routingStyle, ctx.getFineParallel?.(edge)),
      sourceParallelIndex: sourceData?.index,
      sourceParallelCount: sourceData?.total,
      targetParallelIndex: targetData?.index,
      targetParallelCount: targetData?.total,
      customControlPoint: mappedCustomControlPoint(edge, isFineReaction),
      routeWaypoints: expandedLayout?.points ?? ((isReaction || isFineReaction) ? ctx.getReactionRoute?.(edge)?.points : undefined),
      expandedLayout,
      ...reactionEdgeInteractionHandlers(edge.id, isReaction && !ctx.readOnly, ctx),
    },
    style: {
      ...edge.style,
      pointerEvents: (isUml ? 'none' : 'all') as React.CSSProperties['pointerEvents'],
    },
  };
}

export function getEdgeDistributionData(
  edge: Edge,
  edgeDistributionMap: Map<string, Map<HandlePosition, EdgeDistributionSlot[]>>,
): { sourceData?: EdgeDistributionSlot; targetData?: EdgeDistributionSlot } {
  const sourceDistribution = edgeDistributionMap.get(edge.source);
  const targetDistribution = edgeDistributionMap.get(edge.target);
  return {
    sourceData: sourceDistribution?.get(edge.sourceHandle as HandlePosition)?.find(d => d.edgeId === edge.id),
    targetData: targetDistribution?.get(edge.targetHandle as HandlePosition)?.find(d => d.edgeId === edge.id),
  };
}

export function getUmlMergeInfo(
  edge: Edge,
  umlMergeData: {
    mergePointsMap: Map<string, { x: number; y: number; mergeGroupId: string }>;
    firstInGroupMap: Map<string, string>;
    mergeGroupSourceNodesMap: Map<string, string[]>;
  },
): UmlMergeInfo {
  if (edge.type !== 'uml') {
    return {
      mergePoint: undefined,
      hasMerge: false,
      isFirstInMergeGroup: false,
      mergeGroupSourceNodes: [],
    };
  }

  const mergePoint = umlMergeData.mergePointsMap.get(edge.id);
  const hasMerge = Boolean(mergePoint);
  if (!mergePoint?.mergeGroupId) {
    return { mergePoint, hasMerge, isFirstInMergeGroup: false, mergeGroupSourceNodes: [] };
  }

  const firstEdgeId = umlMergeData.firstInGroupMap.get(mergePoint.mergeGroupId);
  return {
    mergePoint,
    hasMerge,
    isFirstInMergeGroup: firstEdgeId === edge.id,
    mergeGroupSourceNodes: umlMergeData.mergeGroupSourceNodesMap.get(mergePoint.mergeGroupId) ?? [],
  };
}

export function computeConnectionLinePositions(
  connectionDragState: ConnectionDragState | null,
  reactFlowInstance: ReactFlowInstance | null,
): { source: { x: number; y: number }; target: { x: number; y: number } } | null {
  if (
    !connectionDragState?.isActive
    || !connectionDragState.sourceTipPosition
    || !connectionDragState.currentPosition
    || !reactFlowInstance
  ) {
    return null;
  }

  const viewport = reactFlowInstance.getViewport();
  const tip = connectionDragState.sourceTipPosition;

  return {
    source: {
      x: tip.x * viewport.zoom + viewport.x,
      y: tip.y * viewport.zoom + viewport.y,
    },
    target: {
      x: connectionDragState.currentPosition.x * viewport.zoom + viewport.x,
      y: connectionDragState.currentPosition.y * viewport.zoom + viewport.y,
    },
  };
}

export function applyPendingCanvasDelete(
  pendingDelete: PendingDeleteState,
  removeEdge: (id: string) => void,
  removeNode: (id: string) => void,
  onEcoreFileDelete: ((id: string) => void) | undefined,
  clearSelection: () => void,
): void {
  pendingDelete.edgeIds.forEach(removeEdge);
  pendingDelete.nodeIds.forEach(removeNode);
  pendingDelete.fileIds.forEach(removeNode);
  if (pendingDelete.fileIds.length > 0) {
    clearSelection();
    pendingDelete.fileIds.forEach(id => onEcoreFileDelete?.(id));
  }
}

export function mapEditableFlowNode(
  node: Node,
  readOnly: boolean,
  handleLabelChange: (id: string, label: string) => void,
  removeNode: (id: string) => void,
  locked = false,
): Node {
  return {
    ...node,
    // Draggable for viewers too, matching the ecore boxes — the label and
    // delete affordances below stay gated on readOnly. A locked canvas moves
    // nothing; the per-node flag would otherwise override nodesDraggable.
    draggable: !locked,
    data: {
      ...node.data,
      onLabelChange: readOnly ? undefined : handleLabelChange,
      onDelete: readOnly ? undefined : removeNode,
    },
  };
}

export function mapEcoreFlowNode(
  node: Node,
  options: {
    readOnly: boolean;
    /** Locked with the lock button; nothing may be moved, unlike for read-only viewers. */
    locked?: boolean;
    expandedFileId: string | null;
    selectedFileIds: string[];
    connectionDragState: ConnectionDragState | null;
    addReactionMode?: boolean;
    reactionSourceId: string | null;
    constraintHighlightNodeId?: string | null;
    constraintFilterNodeId?: string | null;
    edgeDistribution: unknown;
    handleEcoreFileExpand: (fileName: string, fileContent: string) => void;
    handleEcoreFileSelect: (fileName: string, options?: { additive?: boolean }) => void;
    onEcoreFileDelete?: (id: string) => void;
    handleRequestDelete: (id: string) => void;
    onEcoreFileRename?: (id: string, newFileName: string) => void;
    handleShowDetails: (model: unknown, fileContent: string) => void;
    handleConnectionStart?: (
      nodeId: string,
      handle: 'top' | 'bottom' | 'left' | 'right',
      tipScreenPos: { x: number; y: number },
    ) => void;
    /** Set on the boxes of a selection that can be grouped, for the Group item of their menu. */
    groupSelection?: { count: number; onGroup: () => void };
  },
): Node {
  const {
    readOnly,
    locked = false,
    expandedFileId,
    selectedFileIds,
    connectionDragState,
    addReactionMode,
    reactionSourceId,
    constraintHighlightNodeId,
    constraintFilterNodeId,
    edgeDistribution,
    handleEcoreFileExpand,
    handleEcoreFileSelect,
    onEcoreFileDelete,
    handleRequestDelete,
    onEcoreFileRename,
    handleShowDetails,
    handleConnectionStart,
    groupSelection,
  } = options;

  return {
    ...node,
    data: {
      ...node.data,
      readOnly,
      locked,
      onExpand: handleEcoreFileExpand,
      onSelect: handleEcoreFileSelect,
      onDelete: readOnly ? undefined : onEcoreFileDelete,
      onRequestDelete: readOnly ? undefined : handleRequestDelete,
      onRename: readOnly ? undefined : onEcoreFileRename,
      onShowDetails: handleShowDetails,
      isExpanded: expandedFileId === node.id,
      onConnectionStart: readOnly ? undefined : handleConnectionStart,
      isConnectionActive: connectionDragState?.isActive || false,
      edgeDistribution,
      isReactionSource: reactionSourceId === node.id,
      isConstraintContext: constraintHighlightNodeId === node.id,
      isConstraintFilter: constraintFilterNodeId === node.id,
      groupSelection,
    },
    selected: selectedFileIds.includes(node.id),
    // React Flow turns pointer events off for a node that is neither draggable nor
    // selectable, which a locked canvas makes it. Keep the card clickable so its UML can
    // still be opened; the card's read-only checks block every change.
    style: locked ? { ...node.style, pointerEvents: 'all' } : node.style,
    // Draggable for viewers too — repositioning is local-only (see
    // isReadOnlyBlockedNodeChange). Still frozen on a locked canvas, mid-connection
    // and in add-reaction mode, where a drag would fight the click-to-target gesture.
    draggable: !locked && !connectionDragState?.isActive && !addReactionMode,
  };
}
