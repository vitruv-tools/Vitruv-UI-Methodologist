import type { UMLRelationship } from '../utils/ecoreToUml';
import { useCallback, useMemo, useState } from 'react';
import {
  optimizeMultiplicityBadges,
  resolveMultiplicityBadgeCollisions,
  type MultiplicityBadge,
  type Point,
} from '../utils/umlDiagramGeometry';
import {
  computePolylineBridges,
  insetPolylineEnds,
  type PolylineBridge,
} from '../utils/umlPolylineGeometry';
import {
  resolveUmlEdgeRoute,
  umlRelationshipRouteKeys,
  type UmlBoxRect,
  type UmlEdgeRouteMap,
} from '../utils/umlEdgeRoutes';
import {
  getUmlRelationDirectionMarkerSide,
  getUmlRelationMarkerLength,
} from '../components/canvas/UMLRelationVisuals';
import {
  buildUmlClassObstacleRects,
  getUmlClassBoxHeight,
  getUmlMultiplicityPosition,
  getUmlRelationshipEndpoints,
  UML_MULTIPLICITY_ALONG_OFFSET,
  UML_MULTIPLICITY_BADGE_HALF_HEIGHT,
  UML_MULTIPLICITY_BADGE_HALF_WIDTH,
  UML_MULTIPLICITY_PERPENDICULAR_OFFSET,
  type UmlDiagramRelationshipLayout,
} from '../components/canvas/umlDiagramLayoutGeometry';
import { UML_CLASS_BOX_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type {
  UmlDiagramClass,
} from '../components/canvas/umlDiagramTypes';

export type UmlEdgeSegment = readonly [Point, Point];

export interface UmlRelationshipEdgeLayout {
  rel: UmlDiagramRelationshipLayout;
  /** Where the line meets the source box. */
  p1: Point;
  /** Where the line meets the target box. */
  p2: Point;
  drawP1: Point;
  drawP2: Point;
  /** Drawn line from `drawP1` to `drawP2`, including bend points of routed edges. */
  points: Point[];
  /** First segment from the source box; markers and multiplicities at the start use it. */
  startSegment: UmlEdgeSegment;
  /** Last segment into the target box; markers and multiplicities at the end use it. */
  endSegment: UmlEdgeSegment;
  /** True when the line follows an orthogonal route from the automatic layout. */
  routed: boolean;
  bridges: PolylineBridge[];
}

type UmlRelationshipEdgeGeometry = Omit<UmlRelationshipEdgeLayout, 'bridges'>;

export interface UseUmlRelationshipLayersOptions {
  parallelRelationships: UmlDiagramRelationshipLayout[];
  classes: UmlDiagramClass[];
  offsetX: number;
  offsetY: number;
  /** Orthogonal routes from the automatic layout; edges without a valid route are straight. */
  edgeRoutes?: UmlEdgeRouteMap;
  /**
   * All relationships of the model. Route keys are numbered over this list, as when the routes
   * were stored, so filtering relationships does not shift them. Defaults to the drawn ones.
   */
  allRelationships?: readonly UMLRelationship[];
  /** Height of a class box as shown; defaults to the full box with all members. */
  getBoxHeight?: (classItem: UmlDiagramClass) => number;
}

/** The line runs this far under its arrowhead or diamond, so no gap shows at the marker base. */
const MARKER_LINE_OVERLAP = 2;

/**
 * Only the end with an arrowhead or diamond is shortened: the marker's tip touches the box border
 * and the line ends under the marker. The other end runs right up to its box.
 */
function insetEdgeEnds(rel: UmlDiagramRelationshipLayout, points: Point[]): Point[] {
  const markerSide = getUmlRelationDirectionMarkerSide(rel.type);
  const markerInset = getUmlRelationMarkerLength(rel.type) - MARKER_LINE_OVERLAP;
  return insetPolylineEnds(
    points,
    markerSide === 'start' ? markerInset : 0,
    markerSide === 'end' ? markerInset : 0,
  );
}
const NO_ROUTES: UmlEdgeRouteMap = {};

function routedGeometry(
  rel: UmlDiagramRelationshipLayout,
  route: Point[],
  offsetX: number,
  offsetY: number,
): UmlRelationshipEdgeGeometry {
  const shifted = route.map(point => ({ x: point.x + offsetX, y: point.y + offsetY }));
  const points = insetEdgeEnds(rel, shifted);
  return {
    rel,
    p1: shifted[0],
    p2: shifted.at(-1)!,
    drawP1: points[0],
    drawP2: points.at(-1)!,
    points,
    startSegment: [shifted[0], shifted[1]],
    endSegment: [shifted.at(-2)!, shifted.at(-1)!],
    routed: true,
  };
}

function straightGeometry(
  rel: UmlDiagramRelationshipLayout,
  p1: Point,
  p2: Point,
): UmlRelationshipEdgeGeometry {
  const points = insetEdgeEnds(rel, [p1, p2]);
  return {
    rel,
    p1,
    p2,
    drawP1: points[0],
    drawP2: points[1],
    points,
    startSegment: [p1, p2],
    endSegment: [p1, p2],
    routed: false,
  };
}

export interface UseUmlRelationshipLayersResult {
  edgeLayouts: UmlRelationshipEdgeLayout[];
  /** The same lines for the minimap: from box border to box border, with their bend points. */
  minimapEdges: { id: string; points: Point[] }[];
  multiplicityBadges: MultiplicityBadge[];
  hoveredRelationshipId: string | null;
  handleRelationshipMouseEnter: (relationshipId: string) => void;
  handleRelationshipMouseLeave: () => void;
}

export function useUmlRelationshipLayers({
  parallelRelationships,
  classes,
  offsetX,
  offsetY,
  edgeRoutes = NO_ROUTES,
  allRelationships,
  getBoxHeight,
}: UseUmlRelationshipLayersOptions): UseUmlRelationshipLayersResult {
  const [hoveredRelationshipId, setHoveredRelationshipId] = useState<
    string | null
  >(null);

  const edgeLayouts = useMemo(() => {
    const heightOf = getBoxHeight ?? getUmlClassBoxHeight;
    const byId = new Map(classes.map(classItem => [classItem.id, classItem]));
    const rectOf = (classId: string): UmlBoxRect | undefined => {
      const classItem = byId.get(classId);
      if (!classItem) return undefined;
      return {
        x: classItem.x,
        y: classItem.y,
        width: UML_CLASS_BOX_WIDTH,
        height: heightOf(classItem),
      };
    };
    const routeKeys = umlRelationshipRouteKeys(allRelationships ?? parallelRelationships);
    const raw = parallelRelationships.flatMap<UmlRelationshipEdgeGeometry>(
      relationship => {
        const route = resolveUmlEdgeRoute(
          relationship,
          routeKeys.get(relationship.id),
          edgeRoutes,
          rectOf,
        );
        if (route) return [routedGeometry(relationship, route, offsetX, offsetY)];
        const endpoints = getUmlRelationshipEndpoints(
          relationship,
          classes,
          offsetX,
          offsetY,
          heightOf,
        );
        if (!endpoints) return [];
        return [straightGeometry(relationship, endpoints.p1, endpoints.p2)];
      },
    );

    const bridges = computePolylineBridges(raw.map(layout => ({
      id: layout.rel.id,
      points: layout.points,
    })));

    return raw.map(layout => ({
      ...layout,
      bridges: bridges.get(layout.rel.id) ?? [],
    }));
  }, [parallelRelationships, allRelationships, classes, offsetX, offsetY, edgeRoutes, getBoxHeight]);

  const multiplicityBadges = useMemo(() => {
    const raw: MultiplicityBadge[] = [];
    for (const layout of edgeLayouts) {
      const { rel, startSegment, endSegment } = layout;

      const markerSide = getUmlRelationDirectionMarkerSide(rel.type);

      if (rel.sourceMultiplicity) {
        const [p1, p2] = startSegment;
        const position = getUmlMultiplicityPosition(
          p1.x,
          p1.y,
          p2.x,
          p2.y,
          'start',
          markerSide === 'start',
        );
        raw.push({
          key: `${rel.id}-src`,
          relId: rel.id,
          end: 'start',
          anchorClassId: rel.sourceId,
          text: rel.sourceMultiplicity,
          ...position,
        });
      }
      if (rel.targetMultiplicity) {
        const [p1, p2] = endSegment;
        const position = getUmlMultiplicityPosition(
          p1.x,
          p1.y,
          p2.x,
          p2.y,
          'end',
          markerSide === 'end',
        );
        raw.push({
          key: `${rel.id}-tgt`,
          relId: rel.id,
          end: 'end',
          anchorClassId: rel.targetId,
          text: rel.targetMultiplicity,
          ...position,
        });
      }
    }
    const obstacles = buildUmlClassObstacleRects(
      classes,
      offsetX,
      offsetY,
      getBoxHeight,
    );
    return resolveMultiplicityBadgeCollisions(
      optimizeMultiplicityBadges(
        raw,
        UML_MULTIPLICITY_ALONG_OFFSET,
        UML_MULTIPLICITY_PERPENDICULAR_OFFSET,
      ),
      obstacles,
      UML_MULTIPLICITY_BADGE_HALF_WIDTH,
      UML_MULTIPLICITY_BADGE_HALF_HEIGHT,
    );
  }, [edgeLayouts, classes, offsetX, offsetY, getBoxHeight]);

  const handleRelationshipMouseEnter = useCallback(
    (relationshipId: string) => {
      setHoveredRelationshipId(relationshipId);
    },
    [],
  );

  const handleRelationshipMouseLeave = useCallback(() => {
    setHoveredRelationshipId(null);
  }, []);

  const minimapEdges = useMemo(() => edgeLayouts.map(layout => ({
    id: layout.rel.id,
    // The drawn line is shortened under its arrowhead; the minimap has no arrowheads.
    points: [layout.p1, ...layout.points.slice(1, -1), layout.p2],
  })), [edgeLayouts]);

  return {
    edgeLayouts,
    minimapEdges,
    multiplicityBadges,
    hoveredRelationshipId,
    handleRelationshipMouseEnter,
    handleRelationshipMouseLeave,
  };
}
