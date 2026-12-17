import React from 'react';
import { BaseEdge, EdgeProps, useStore, type ReactFlowState } from 'reactflow';

type Rect = { x: number; y: number; width: number; height: number };

/** The rectangle of a node in flow coordinates, once React Flow measured it. */
function nodeRect(state: ReactFlowState, id: string): Rect | null {
  const node = state.nodeInternals.get(id);
  const position = node?.positionAbsolute ?? node?.position;
  if (!node || !position || !node.width || !node.height) return null;
  return { x: position.x, y: position.y, width: node.width, height: node.height };
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  return a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/** Where the line from the centre of `rect` towards `to` leaves the rectangle. */
export function borderPoint(rect: Rect, to: { x: number; y: number }): { x: number; y: number } {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scale = Math.min(
    dx === 0 ? Infinity : rect.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : rect.height / 2 / Math.abs(dy),
  );
  return { x: cx + dx * scale, y: cy + dy * scale };
}

/**
 * A relation to a deleted metamodel: a grey dashed straight line between the borders of the two
 * boxes. It can't be selected or edited.
 */
export const DeletedRelationEdge: React.FC<EdgeProps> = ({ id, source, target, sourceX, sourceY, targetX, targetY }) => {
  const sourceRect = useStore(state => nodeRect(state, source), sameRect);
  const targetRect = useStore(state => nodeRect(state, target), sameRect);

  let start = { x: sourceX, y: sourceY };
  let end = { x: targetX, y: targetY };
  if (sourceRect && targetRect) {
    const targetCentre = { x: targetRect.x + targetRect.width / 2, y: targetRect.y + targetRect.height / 2 };
    const sourceCentre = { x: sourceRect.x + sourceRect.width / 2, y: sourceRect.y + sourceRect.height / 2 };
    start = borderPoint(sourceRect, targetCentre);
    end = borderPoint(targetRect, sourceCentre);
  }

  return (
    <BaseEdge
      id={id}
      path={`M ${start.x},${start.y} L ${end.x},${end.y}`}
      style={{ stroke: '#9ca3af', strokeWidth: 2, strokeDasharray: '6 5', opacity: 0.8, pointerEvents: 'none' }}
      interactionWidth={0}
    />
  );
};
