import React from 'react';
import { BaseEdge, EdgeLabelRenderer, EdgeProps, useStore, type ReactFlowState } from 'reactflow';
import { borderPoint } from './DeletedRelationEdge';

type Rect = { x: number; y: number; width: number; height: number };

const STROKE = '#9ca3af';
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 5;

function nodeRect(state: ReactFlowState, id: string): Rect | null {
  const node = state.nodeInternals.get(id);
  const position = node?.positionAbsolute ?? node?.position;
  if (!node || !position || !node.width || !node.height) return null;
  return { x: position.x, y: position.y, width: node.width, height: node.height };
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  return a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/** The two legs of an open arrowhead pointing at `end`, coming from `start`. */
export function openArrowPath(start: { x: number; y: number }, end: { x: number; y: number }): string {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const back = { x: end.x - ARROW_LENGTH * Math.cos(angle), y: end.y - ARROW_LENGTH * Math.sin(angle) };
  const nx = -Math.sin(angle) * ARROW_HALF_WIDTH;
  const ny = Math.cos(angle) * ARROW_HALF_WIDTH;
  return `M ${back.x + nx},${back.y + ny} L ${end.x},${end.y} L ${back.x - nx},${back.y - ny}`;
}

/**
 * Where a straight edge between two nodes leaves the source's border and meets the target's; the
 * handle positions until the nodes are measured.
 */
export function useBorderToBorder(
  { source, target, sourceX, sourceY, targetX, targetY }: Pick<EdgeProps, 'source' | 'target' | 'sourceX' | 'sourceY' | 'targetX' | 'targetY'>,
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const sourceRect = useStore(state => nodeRect(state, source), sameRect);
  const targetRect = useStore(state => nodeRect(state, target), sameRect);
  if (!sourceRect || !targetRect) return { start: { x: sourceX, y: sourceY }, end: { x: targetX, y: targetY } };
  const targetCentre = { x: targetRect.x + targetRect.width / 2, y: targetRect.y + targetRect.height / 2 };
  const sourceCentre = { x: sourceRect.x + sourceRect.width / 2, y: sourceRect.y + sourceRect.height / 2 };
  return { start: borderPoint(sourceRect, targetCentre), end: borderPoint(targetRect, sourceCentre) };
}

/**
 * A structural `<<depends on>>` dependency between two meta models, taken from the references of
 * the source's Ecore file: a thin grey straight line with an open arrowhead, so it is not mistaken
 * for a Vitruvius reaction. It can't be selected, edited or deleted.
 */
export const DependencyEdge: React.FC<EdgeProps> = (props) => {
  const { id } = props;
  const { start, end } = useBorderToBorder(props);
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const style = { stroke: STROKE, strokeWidth: 1.25, fill: 'none', pointerEvents: 'none' as const };

  return (
    <>
      <BaseEdge id={id} path={`M ${start.x},${start.y} L ${end.x},${end.y}`} style={style} interactionWidth={0} />
      <path d={openArrowPath(start, end)} style={style} data-testid="dependency-arrowhead" />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan"
          data-testid="dependency-label"
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)`,
            fontSize: 10,
            fontStyle: 'italic',
            color: '#6b7280',
            background: 'rgba(255, 255, 255, 0.85)',
            padding: '0 3px',
            borderRadius: 3,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {'<<depends on>>'}
        </div>
      </EdgeLabelRenderer>
    </>
  );
};
