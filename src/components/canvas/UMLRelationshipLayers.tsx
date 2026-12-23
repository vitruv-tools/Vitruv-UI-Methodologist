import { memo, type MouseEvent as ReactMouseEvent } from 'react';

/** Opacity of relationships outside the highlighted neighborhood. */
const DIMMED_OPACITY = 0.15;

function isDimmed(
  relationshipId: string,
  highlightedRelationshipIds: ReadonlySet<string> | null | undefined,
): boolean {
  return highlightedRelationshipIds ? !highlightedRelationshipIds.has(relationshipId) : false;
}
import type { MultiplicityBadge } from '../../utils/umlDiagramGeometry';
import type {
  UmlRelationshipEdgeLayout,
} from '../../hooks/useUmlRelationshipLayers';
import {
  getUmlRelationDirectionMarkerSide,
  getUmlRelationEdgeState,
  UMLMultiplicityBadge,
  UMLRelationDirectionMarker,
  UMLRelationHitTarget,
  UMLRelationLine,
  UML_RELATION_EDGE_COLORS,
} from './UMLRelationVisuals';

export interface UMLRelationshipBaseLayerProps {
  totalWidth: number;
  totalHeight: number;
  edgeLayouts: UmlRelationshipEdgeLayout[];
  selectedRelationshipId: string | null;
  hoveredRelationshipId: string | null;
  onBackgroundClick: () => void;
  /** Relationship names are hidden when zoomed out. Defaults to true. */
  showLabels?: boolean;
  /** When set, all other relationships are dimmed. */
  highlightedRelationshipIds?: ReadonlySet<string> | null;
  /** Classes that are deleted, so arrows to them are shown as a problem. */
  deletedClassIds?: ReadonlySet<string>;
}

/** Memoized: panning the diagram does not redraw it. */
export const UMLRelationshipBaseLayer = memo(({
  totalWidth,
  totalHeight,
  edgeLayouts,
  selectedRelationshipId,
  hoveredRelationshipId,
  onBackgroundClick,
  showLabels = true,
  highlightedRelationshipIds,
  deletedClassIds,
}: UMLRelationshipBaseLayerProps) => (
  <svg
    aria-hidden="true"
    data-testid="uml-relationship-base-layer"
    style={{
      position: 'absolute',
      top: 0,
      left: 0,
      width: totalWidth,
      height: totalHeight,
      overflow: 'visible',
    }}
    onClick={onBackgroundClick}
  >
    {edgeLayouts.map(layout => {
      const { rel, points, bridges } = layout;
      const state = getUmlRelationEdgeState(
        selectedRelationshipId === rel.id,
        hoveredRelationshipId === rel.id,
      );

      return (
        <UMLRelationLine
          key={rel.id}
          rel={rel}
          points={points}
          bridges={bridges}
          state={state}
          showLabel={showLabels}
          dimmed={isDimmed(rel.id, highlightedRelationshipIds)}
          faded={rel.deleted === true}
          problem={rel.deleted !== true && Boolean(deletedClassIds?.has(rel.targetId) || deletedClassIds?.has(rel.sourceId))}
        />
      );
    })}
  </svg>
));
UMLRelationshipBaseLayer.displayName = 'UMLRelationshipBaseLayer';

export interface UMLRelationshipOverlayLayersProps {
  totalWidth: number;
  totalHeight: number;
  edgeLayouts: UmlRelationshipEdgeLayout[];
  multiplicityBadges: MultiplicityBadge[];
  selectedRelationshipId: string | null;
  hoveredRelationshipId: string | null;
  onRelationshipClick: (
    relationshipId: string,
    event: ReactMouseEvent,
  ) => void;
  onRelationshipMouseEnter: (relationshipId: string) => void;
  onRelationshipMouseLeave: () => void;
  /** Multiplicities are hidden when zoomed out. Defaults to true. */
  showMultiplicities?: boolean;
  /** When set, all other relationships are dimmed. */
  highlightedRelationshipIds?: ReadonlySet<string> | null;
  /** Classes that are deleted, so arrows to them are shown as a problem. */
  deletedClassIds?: ReadonlySet<string>;
}

/** Memoized: panning the diagram does not redraw it. */
export const UMLRelationshipOverlayLayers = memo(({
  totalWidth,
  totalHeight,
  edgeLayouts,
  multiplicityBadges,
  selectedRelationshipId,
  hoveredRelationshipId,
  onRelationshipClick,
  onRelationshipMouseEnter,
  onRelationshipMouseLeave,
  showMultiplicities = true,
  highlightedRelationshipIds,
  deletedClassIds,
}: UMLRelationshipOverlayLayersProps) => (
  <>
    <svg
      aria-hidden="true"
      data-rel-hit-layer
      data-testid="uml-relationship-hit-layer"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: totalWidth,
        height: totalHeight,
        overflow: 'visible',
        zIndex: 6,
        pointerEvents: 'none',
      }}
    >
      {edgeLayouts.map(layout => {
        const { rel, points, bridges } = layout;
        return (
          <UMLRelationHitTarget
            key={`hit-${rel.id}`}
            relId={rel.id}
            points={points}
            bridges={bridges}
            onRelClick={event => onRelationshipClick(rel.id, event)}
            onMouseEnter={() => onRelationshipMouseEnter(rel.id)}
            onMouseLeave={onRelationshipMouseLeave}
          />
        );
      })}
    </svg>

    <svg
      aria-hidden="true"
      data-mult-badge-layer
      data-testid="uml-relationship-multiplicity-layer"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: totalWidth,
        height: totalHeight,
        overflow: 'visible',
        zIndex: 22,
        pointerEvents: 'none',
      }}
    >
      {showMultiplicities && multiplicityBadges.map(badge => {
        const state = getUmlRelationEdgeState(
          selectedRelationshipId === badge.relId,
          hoveredRelationshipId === badge.relId,
        );
        return (
          <UMLMultiplicityBadge
            key={badge.key}
            badge={badge}
            strokeColor={UML_RELATION_EDGE_COLORS[state]}
            opacity={isDimmed(badge.relId, highlightedRelationshipIds) ? DIMMED_OPACITY : 1}
          />
        );
      })}
    </svg>

    {edgeLayouts.map(layout => {
      const { rel, startSegment, endSegment } = layout;
      const state = getUmlRelationEdgeState(
        selectedRelationshipId === rel.id,
        hoveredRelationshipId === rel.id,
      );
      const color = UML_RELATION_EDGE_COLORS[state];
      // The marker sits on the segment that touches its class box.
      const [lineStart, lineEnd] = getUmlRelationDirectionMarkerSide(rel.type) === 'start'
        ? startSegment
        : endSegment;

      return (
        <UMLRelationDirectionMarker
          key={`${rel.id}-direction`}
          rel={rel}
          lineStart={lineStart}
          lineEnd={lineEnd}
          opacity={isDimmed(rel.id, highlightedRelationshipIds) ? DIMMED_OPACITY : 1}
          color={color}
          onRelClick={event => onRelationshipClick(rel.id, event)}
          onMouseEnter={() => onRelationshipMouseEnter(rel.id)}
          onMouseLeave={onRelationshipMouseLeave}
        />
      );
    })}
  </>
));
UMLRelationshipOverlayLayers.displayName = 'UMLRelationshipOverlayLayers';
