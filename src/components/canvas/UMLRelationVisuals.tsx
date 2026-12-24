import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { UMLRelationship } from '../../utils/ecoreToUml';
import type { MultiplicityBadge, Point } from '../../utils/umlDiagramGeometry';
import {
  bridgedPolylinePathD,
  polylineMidpoint,
  type PolylineBridge,
} from '../../utils/umlPolylineGeometry';
import { UML } from './umlDiagramTheme';

export type UmlRelationEdgeState = 'default' | 'hovered' | 'selected';

export function getUmlRelationEdgeState(
  isSelected: boolean,
  isHovered: boolean,
): UmlRelationEdgeState {
  if (isSelected) return 'selected';
  if (isHovered) return 'hovered';
  return 'default';
}

export const UML_RELATION_EDGE_COLORS: Record<UmlRelationEdgeState, string> = {
  default: UML.edge,
  hovered: '#f87171',
  selected: '#ef4444',
};

export const UML_RELATION_EDGE_WIDTHS: Record<UmlRelationEdgeState, number> = {
  default: 1.5,
  hovered: 2.5,
  selected: 3,
};

export type UmlRelationDirectionMarkerSide = 'start' | 'end';

export function getUmlRelationDirectionMarkerSide(
  type: UMLRelationship['type'],
): UmlRelationDirectionMarkerSide | null {
  if (type === 'composition') return 'start';
  if (type === 'inheritance' || type === 'association') return 'end';
  return null;
}

function getDirectionMarkerSvg(
  type: UMLRelationship['type'],
  color: string,
): ReactNode {
  if (type === 'association') {
    return <path d="M 0 0 L 12 6 L 0 12 z" fill={color} />;
  }
  if (type === 'inheritance') {
    return (
      <path
        d="M 0 0 L 12 6 L 0 12 z"
        fill={UML.boxBg}
        stroke={color}
        strokeWidth="1.5"
      />
    );
  }
  if (type === 'composition') {
    return <path d="M 7 1 L 13 7 L 7 13 L 1 7 Z" fill={color} />;
  }
  return null;
}

function getDirectionMarkerViewBox(type: UMLRelationship['type']): string {
  return type === 'composition' ? '0 0 14 14' : '0 0 12 12';
}

function getDirectionMarkerSize(type: UMLRelationship['type']): number {
  return type === 'composition' ? 20 : 18;
}

/** Distance from the marker's center to its tip: the diamond spans 12 of its 14 viewBox units. */
function getDirectionMarkerTipOffset(type: UMLRelationship['type']): number {
  const size = getDirectionMarkerSize(type);
  return type === 'composition' ? (size * 6) / 14 : size / 2;
}

/** Length of the arrowhead or diamond along its line; the line ends under the marker. */
export function getUmlRelationMarkerLength(type: UMLRelationship['type']): number {
  return 2 * getDirectionMarkerTipOffset(type);
}

/**
 * Center of the marker: half a marker away from the box border, so its tip touches the border
 * instead of reaching into the box.
 */
function getDirectionMarkerAnchor(
  side: UmlRelationDirectionMarkerSide,
  lineStart: Point,
  lineEnd: Point,
  tipOffset: number,
): Point {
  const length = Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y);
  const anchor = side === 'start' ? lineStart : lineEnd;
  if (length < 0.0001) return anchor;
  const toward = side === 'start' ? 1 : -1;
  const shift = Math.min(tipOffset, length / 2) * toward;
  return {
    x: anchor.x + ((lineEnd.x - lineStart.x) / length) * shift,
    y: anchor.y + ((lineEnd.y - lineStart.y) / length) * shift,
  };
}

export interface UMLRelationLineProps {
  rel: UMLRelationship;
  /** Drawn line, including bend points of routed edges. */
  points: Point[];
  bridges: PolylineBridge[];
  state: UmlRelationEdgeState;
  /** Draw the relationship name next to the line. Defaults to true. */
  showLabel?: boolean;
  /** Fade the line out, e.g. when it is outside the highlighted neighborhood. */
  dimmed?: boolean;
  /** The arrow is deleted, or points to a deleted class. */
  faded?: boolean;
  problem?: boolean;
}

function relationStrokeColor(problem: boolean, faded: boolean, state: UmlRelationEdgeState): string {
  if (problem) return '#dc2626';
  if (faded) return '#9ca3af';
  return UML_RELATION_EDGE_COLORS[state];
}

function relationOpacity(dimmed: boolean, faded: boolean): number {
  if (dimmed) return 0.15;
  if (faded) return 0.55;
  return 1;
}

export const UMLRelationLine = ({
  rel,
  points,
  bridges,
  state,
  showLabel = true,
  dimmed = false,
  faded = false,
  problem = false,
}: UMLRelationLineProps) => {
  const strokeColor = relationStrokeColor(problem, faded, state);
  const strokeWidth = UML_RELATION_EDGE_WIDTHS[state];
  const haloPath = bridgedPolylinePathD(points, bridges);
  const { x: midpointX, y: midpointY } = polylineMidpoint(points);

  return (
    <g
      data-rel-line
      data-testid="uml-relation-line"
      data-rel-dimmed={dimmed || undefined}
      opacity={relationOpacity(dimmed, faded)}
      style={{ pointerEvents: 'none' }}
    >
      <path
        d={haloPath}
        fill="none"
        stroke={UML.edgeHalo}
        strokeWidth={strokeWidth + 4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={haloPath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={faded || problem ? '6 4' : undefined}
      />
      {showLabel && rel.label && (
        <text
          x={midpointX}
          y={midpointY - 5}
          textAnchor="middle"
          fontSize="10"
          fill={strokeColor}
          stroke={UML.edgeHalo}
          strokeWidth={3}
          paintOrder="stroke fill"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          pointerEvents="none"
        >
          {rel.label}
        </text>
      )}
    </g>
  );
};

export interface UMLRelationHitTargetProps {
  relId: string;
  points: Point[];
  bridges: PolylineBridge[];
  onRelClick: (event: ReactMouseEvent) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

/** Wide invisible stroke above class boxes — fixes clicks blocked by class z-order. */
export const UMLRelationHitTarget = ({
  relId,
  points,
  bridges,
  onRelClick,
  onMouseEnter,
  onMouseLeave,
}: UMLRelationHitTargetProps) => {
  const path = bridgedPolylinePathD(points, bridges);

  return (
    <path
      data-rel-hit-line
      data-rel-id={relId}
      data-testid="uml-relation-hit-target"
      d={path}
      fill="none"
      stroke="transparent"
      strokeWidth={28}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
      onClick={onRelClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    />
  );
};

export interface UMLMultiplicityBadgeProps {
  badge: MultiplicityBadge;
  strokeColor: string;
  opacity?: number;
}

export const UMLMultiplicityBadge = ({
  badge,
  strokeColor,
  opacity = 1,
}: UMLMultiplicityBadgeProps) => (
  <g data-mult-badge data-testid="uml-multiplicity-badge" pointerEvents="none" opacity={opacity}>
    <rect
      x={badge.x - 18}
      y={badge.y - 12}
      width={36}
      height={24}
      rx={4}
      fill={UML.boxBg}
      stroke={strokeColor}
      strokeWidth={1.5}
    />
    <text
      x={badge.x}
      y={badge.y + 4}
      textAnchor="middle"
      fontSize="13"
      fontWeight={700}
      fill={UML.boxText}
      fontFamily="ui-monospace, Consolas, monospace"
    >
      {badge.text}
    </text>
  </g>
);

export interface UMLRelationDirectionMarkerProps {
  rel: UMLRelationship;
  lineStart: Point;
  lineEnd: Point;
  color: string;
  onRelClick: (event: ReactMouseEvent) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  opacity?: number;
}

export const UMLRelationDirectionMarker = ({
  rel,
  lineStart,
  lineEnd,
  color,
  opacity = 1,
  onRelClick,
  onMouseEnter,
  onMouseLeave,
}: UMLRelationDirectionMarkerProps) => {
  const deltaX = lineEnd.x - lineStart.x;
  const deltaY = lineEnd.y - lineStart.y;
  const baseRotation = Math.atan2(deltaY, deltaX) * (180 / Math.PI);

  const renderMarker = (
    side: UmlRelationDirectionMarkerSide,
    graphic: ReactNode,
    rotation: number,
    markerKey: string,
  ) => {
    const markerSize = getDirectionMarkerSize(rel.type);
    const { x, y } = getDirectionMarkerAnchor(side, lineStart, lineEnd, getDirectionMarkerTipOffset(rel.type));
    const viewBox = getDirectionMarkerViewBox(rel.type);

    return (
      <button
        key={markerKey}
        type="button"
        data-rel-direction-marker
        data-rel-id={rel.id}
        aria-label={rel.label ? `Select relationship: ${rel.label}` : `Select ${rel.type} relationship`}
        onClick={onRelClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        style={{
          position: 'absolute',
          transform: `translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${rotation}deg)`,
          transition: 'none',
          pointerEvents: 'auto',
          cursor: 'pointer',
          zIndex: 5,
          opacity,
          lineHeight: 0,
          border: 'none',
          background: 'transparent',
          padding: 0,
        }}
      >
        <svg
          width={markerSize}
          height={markerSize}
          viewBox={viewBox}
          overflow="visible"
          aria-hidden="true"
        >
          {graphic}
        </svg>
      </button>
    );
  };

  const side = getUmlRelationDirectionMarkerSide(rel.type);
  const graphic = getDirectionMarkerSvg(rel.type, color);
  if (!side || !graphic) return null;

  return renderMarker(side, graphic, baseRotation, rel.id);
};
