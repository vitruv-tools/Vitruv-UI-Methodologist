import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeUmlElkLayout } from '../utils/umlElkLayout';
import { buildUmlEdgeRoutes, type UmlBoxRect, type UmlEdgeRouteMap } from '../utils/umlEdgeRoutes';
import type { UMLRelationship } from '../utils/ecoreToUml';
import type { Point } from '../utils/umlDiagramGeometry';
import { UML_CLASS_BOX_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

export interface UseUmlFocusLayoutOptions {
  /** A focus view is shown. */
  focusActive: boolean;
  /**
   * Some relationship types are hidden. The shown classes are then always arranged by the shown
   * relationships only, so the layout fits what is visible.
   */
  typeFilterActive?: boolean;
  /** Classes and relationships of the focus view, at their positions in the diagram. */
  visibleClasses: UmlDiagramClass[];
  visibleRelationships: UMLRelationship[];
  /** All relationships; route keys are numbered over them (see `umlRelationshipRouteKeys`). */
  allRelationships: UMLRelationship[];
  heightOf: (classItem: UmlDiagramClass) => number;
  getSelectedClassIds: () => string[];
}

export interface UseUmlFocusLayoutResult {
  /** The focus view currently shows its own layout. */
  active: boolean;
  arranging: boolean;
  /** Visible classes, at their focus layout positions while that layout is shown. */
  classes: UmlDiagramClass[];
  /** Edge routes of the focus layout; null when the diagram's own routes apply. */
  edgeRoutes: UmlEdgeRouteMap | null;
  /** Increases each time a new focus layout is shown, e.g. to zoom to it. */
  revision: number;
  /** Moves classes within the focus layout; the diagram's own positions stay unchanged. */
  moveClass: (classId: string, x: number, y: number) => void;
  beginDrag: () => void;
}

interface FocusLayoutState {
  key: string;
  positions: ReadonlyMap<string, Point>;
  edgeRoutes: UmlEdgeRouteMap;
}

function topLeft(classes: readonly UmlDiagramClass[]): Point {
  return {
    x: Math.min(...classes.map(classItem => classItem.x)),
    y: Math.min(...classes.map(classItem => classItem.y)),
  };
}

/** What the focus layout depends on: which classes and relationships, and their box heights. */
function focusLayoutKey(
  classes: readonly UmlDiagramClass[],
  relationships: readonly UMLRelationship[],
  heightOf: (classItem: UmlDiagramClass) => number,
): string {
  return [
    classes.map(classItem => `${classItem.id}:${heightOf(classItem)}`).join('|'),
    relationships.map(rel => rel.id).join('|'),
  ].join('#');
}

/**
 * Layout of its own for a focus view or a relationship type filter: the classes shown are
 * arranged by the shown relationships with the layered layout as a temporary view. The
 * diagram's saved positions are not changed, and leaving the focus view or showing all types
 * again shows them again.
 */
export function useUmlFocusLayout({
  focusActive,
  typeFilterActive = false,
  visibleClasses,
  visibleRelationships,
  allRelationships,
  heightOf,
  getSelectedClassIds,
}: UseUmlFocusLayoutOptions): UseUmlFocusLayoutResult {
  const [layout, setLayout] = useState<FocusLayoutState | null>(null);
  const [revision, setRevision] = useState(0);
  const wanted = visibleClasses.length > 0 && (focusActive || typeFilterActive);
  const key = wanted ? focusLayoutKey(visibleClasses, visibleRelationships, heightOf) : '';

  const inputRef = useRef({ visibleClasses, visibleRelationships, allRelationships, heightOf });
  inputRef.current = { visibleClasses, visibleRelationships, allRelationships, heightOf };

  useEffect(() => {
    if (!key) {
      setLayout(null);
      return undefined;
    }
    let cancelled = false;
    const { visibleClasses: classes, visibleRelationships: rels, allRelationships: all, heightOf: height } = inputRef.current;
    computeUmlElkLayout(
      classes.map(classItem => ({ id: classItem.id, width: UML_CLASS_BOX_WIDTH, height: height(classItem) })),
      rels,
      { origin: topLeft(classes) },
    ).then(result => {
      if (cancelled) return;
      const byId = new Map(classes.map(classItem => [classItem.id, classItem]));
      const rectOf = (classId: string): UmlBoxRect | undefined => {
        const classItem = byId.get(classId);
        const position = result.positions.get(classId);
        if (!classItem || !position) return undefined;
        return { ...position, width: UML_CLASS_BOX_WIDTH, height: height(classItem) };
      };
      setLayout({
        key,
        positions: result.positions,
        // Keyed over all relationships, like the routes the diagram resolves; hidden ones have
        // no route and are skipped.
        edgeRoutes: buildUmlEdgeRoutes(all, result.routes, rectOf),
      });
      setRevision(previous => previous + 1);
    }).catch(() => {
      // Without a focus layout the classes simply stay at their diagram positions.
      if (!cancelled) setLayout(null);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const active = Boolean(layout && layout.key === key);
  const classes = useMemo(() => {
    if (!active || !layout) return visibleClasses;
    return visibleClasses.map(classItem => {
      const position = layout.positions.get(classItem.id);
      return position ? { ...classItem, x: position.x, y: position.y } : classItem;
    });
  }, [active, layout, visibleClasses]);

  const classesRef = useRef(classes);
  classesRef.current = classes;
  const dragGroupRef = useRef<Map<string, Point> | null>(null);
  const beginDrag = useCallback(() => {
    dragGroupRef.current = null;
  }, []);
  const moveClass = useCallback((classId: string, x: number, y: number) => {
    if (!dragGroupRef.current) {
      const selected = getSelectedClassIds();
      const movedIds = new Set(selected.includes(classId) ? selected : [classId]);
      dragGroupRef.current = new Map(classesRef.current
        .filter(classItem => movedIds.has(classItem.id))
        .map(classItem => [classItem.id, { x: classItem.x, y: classItem.y }]));
    }
    const group = dragGroupRef.current;
    const anchor = group.get(classId);
    if (!anchor) return;
    setLayout(previous => {
      if (!previous) return previous;
      const positions = new Map(previous.positions);
      group.forEach((start, id) => positions.set(id, { x: start.x + x - anchor.x, y: start.y + y - anchor.y }));
      // Moved boxes no longer match their routes, so their edges fall back to straight lines.
      return { ...previous, positions };
    });
  }, [getSelectedClassIds]);

  return {
    active,
    arranging: wanted && !active,
    classes,
    edgeRoutes: active && layout ? layout.edgeRoutes : null,
    revision,
    moveClass,
    beginDrag,
  };
}
