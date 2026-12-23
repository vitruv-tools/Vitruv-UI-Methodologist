import React from 'react';
import { EdgeProps } from 'reactflow';
import { useBorderToBorder } from './DependencyEdge';

/** Colour of the relations when their edges have none. */
const DEFAULT_STROKE = '#f97316';
/** Layers drawn behind the front arrow, how far apart and how faint, like the cards of a stack. */
const BACK_LAYERS = [
  { offset: 10, opacity: 0.25 },
  { offset: 5, opacity: 0.5 },
];
const ARROW_LENGTH = 11;
const ARROW_HALF_WIDTH = 5.5;

interface GroupedRelationData {
  count?: number;
  color?: string;
  /** Expands the collapsed groups at the ends, so that the relations can be edited. */
  onExpand?: () => void;
}

type Point = { x: number; y: number };
type Line = { start: Point; end: Point };

function shifted({ start, end }: Line, by: number): Line {
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const nx = (-(end.y - start.y) / length) * by;
  const ny = ((end.x - start.x) / length) * by;
  return { start: { x: start.x + nx, y: start.y + ny }, end: { x: end.x + nx, y: end.y + ny } };
}

function filledArrowPath(start: Point, end: Point): string {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const back = { x: end.x - ARROW_LENGTH * Math.cos(angle), y: end.y - ARROW_LENGTH * Math.sin(angle) };
  const nx = -Math.sin(angle) * ARROW_HALF_WIDTH;
  const ny = Math.cos(angle) * ARROW_HALF_WIDTH;
  return `M ${back.x + nx},${back.y + ny} L ${end.x},${end.y} L ${back.x - nx},${back.y - ny} Z`;
}

const linePath = ({ start, end }: Line) => `M ${start.x},${start.y} L ${end.x},${end.y}`;

/**
 * Several relations between the same ends, at least one of them a collapsed meta model group
 * (#793): drawn like the group's stack, as reaction arrows layered behind each other and fading.
 * Clicking it expands the groups, where the relations can be edited.
 */
export const GroupedRelationEdge: React.FC<EdgeProps<GroupedRelationData>> = (props) => {
  const { id, data } = props;
  const line = useBorderToBorder(props);
  const count = data?.count ?? 1;
  const color = data?.color ?? DEFAULT_STROKE;
  const layers = [
    ...BACK_LAYERS.map(layer => ({ ...layer, line: shifted(line, layer.offset) })),
    { offset: 0, opacity: 1, line },
  ];

  return (
    <g data-testid="grouped-relation" className="nodrag nopan">
      {layers.map(layer => (
        <g key={layer.offset} opacity={layer.opacity} data-testid="grouped-relation-layer" style={{ pointerEvents: 'none' }}>
          <path
            id={layer.offset === 0 ? id : undefined}
            data-testid={layer.offset === 0 ? 'grouped-relation-line' : undefined}
            d={linePath(layer.line)}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeDasharray="6 4"
          />
          <path d={filledArrowPath(layer.line.start, layer.line.end)} fill={color} stroke="none" />
        </g>
      ))}
      <path
        d={linePath(line)}
        data-testid="grouped-relation-hit"
        role="button"
        aria-label={`${count} relations, expand the group`}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        style={{ pointerEvents: 'stroke', cursor: data?.onExpand ? 'pointer' : 'default' }}
        onClick={event => {
          event.stopPropagation();
          data?.onExpand?.();
        }}
      >
        <title>{`${count} relations – click to expand the group`}</title>
      </path>
    </g>
  );
};
