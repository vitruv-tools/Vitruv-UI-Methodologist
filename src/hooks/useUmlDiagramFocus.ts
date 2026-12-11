import { useCallback, useMemo, useState } from 'react';
import type { UMLRelationship, UMLRelType } from '../utils/ecoreToUml';
import {
  buildUmlAdjacency,
  collectUmlNeighborhood,
  computeUmlNeighborhoodHighlight,
  filterUmlRelationshipsByType,
  UML_RELATIONSHIP_TYPES,
  type UmlNeighborhoodHighlight,
} from '../utils/umlDiagramFocus';

type FocusRelationship = Pick<UMLRelationship, 'id' | 'sourceId' | 'targetId' | 'type'>;

export interface UmlFocusView {
  rootIds: string[];
  /** Classes that existed when the focus started; classes added later stay visible. */
  knownIds: ReadonlySet<string>;
}

export interface UseUmlDiagramFocusOptions<C extends { id: string }, R extends FocusRelationship> {
  classes: readonly C[];
  relationships: readonly R[];
  selectedClassIds: readonly string[];
}

export interface UseUmlDiagramFocusResult<C, R> {
  visibleTypes: ReadonlySet<UMLRelType>;
  /** Some relationship types are hidden. */
  typeFilterActive: boolean;
  toggleRelationshipType: (type: UMLRelType) => void;
  showOnlyRelationshipType: (type: UMLRelType) => void;
  showAllRelationshipTypes: () => void;
  focus: UmlFocusView | null;
  /** How many relationships away from the focused classes neighbors are still shown. */
  focusHops: number;
  setFocusHops: (hops: number) => void;
  /** Show only these classes and their neighbors up to `focusHops` relationships away. */
  focusOnClasses: (classIds: readonly string[]) => void;
  exitFocus: () => void;
  /** Classes drawn in the diagram (all classes unless a focus view is active). */
  visibleClasses: C[];
  /** Relationships of visible types between visible classes. */
  visibleRelationships: R[];
  hoveredClassId: string | null;
  setHoveredClassId: (classId: string | null) => void;
  /** Hovered or selected classes with their neighbors; null when nothing is in focus. */
  highlight: UmlNeighborhoodHighlight | null;
}

const ALL_TYPES: ReadonlySet<UMLRelType> = new Set(UML_RELATIONSHIP_TYPES);

/** Edge type filter, focus view and neighborhood highlight of a UML class diagram. */
export function useUmlDiagramFocus<C extends { id: string }, R extends FocusRelationship>({
  classes,
  relationships,
  selectedClassIds,
}: UseUmlDiagramFocusOptions<C, R>): UseUmlDiagramFocusResult<C, R> {
  const [visibleTypes, setVisibleTypes] = useState<ReadonlySet<UMLRelType>>(ALL_TYPES);
  const [focus, setFocus] = useState<UmlFocusView | null>(null);
  const [focusHops, setFocusHops] = useState(1);
  const [hoveredClassId, setHoveredClassId] = useState<string | null>(null);

  const toggleRelationshipType = useCallback((type: UMLRelType) => {
    setVisibleTypes(previous => {
      const next = new Set(previous);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);
  const showOnlyRelationshipType = useCallback((type: UMLRelType) => {
    setVisibleTypes(new Set([type]));
  }, []);
  const showAllRelationshipTypes = useCallback(() => setVisibleTypes(ALL_TYPES), []);

  const focusOnClasses = useCallback((classIds: readonly string[]) => {
    if (classIds.length === 0) return;
    setFocus({ rootIds: [...classIds], knownIds: new Set(classes.map(c => c.id)) });
  }, [classes]);
  const exitFocus = useCallback(() => setFocus(null), []);

  const typedRelationships = useMemo(
    () => filterUmlRelationshipsByType(relationships, visibleTypes),
    [relationships, visibleTypes],
  );

  const visibleClasses = useMemo(() => {
    if (!focus) return [...classes];
    const existingRoots = focus.rootIds.filter(id => classes.some(c => c.id === id));
    if (existingRoots.length === 0) return [...classes];
    const reached = collectUmlNeighborhood(
      existingRoots,
      buildUmlAdjacency(typedRelationships),
      focusHops,
    );
    return classes.filter(c => reached.has(c.id) || !focus.knownIds.has(c.id));
  }, [classes, focus, focusHops, typedRelationships]);

  const visibleRelationships = useMemo(() => {
    if (visibleClasses.length === classes.length) return typedRelationships;
    const visibleIds = new Set(visibleClasses.map(c => c.id));
    return typedRelationships.filter(rel => visibleIds.has(rel.sourceId) && visibleIds.has(rel.targetId));
  }, [classes.length, typedRelationships, visibleClasses]);

  const highlight = useMemo(() => {
    // A hovered class can disappear without a mouse leave (deleted, filtered out, collapsed);
    // ids that are not shown must not dim the whole diagram.
    const shownIds = new Set(visibleClasses.map(classItem => classItem.id));
    const hovered = hoveredClassId && shownIds.has(hoveredClassId) ? hoveredClassId : null;
    const focused = hovered ? [hovered] : selectedClassIds.filter(id => shownIds.has(id));
    return computeUmlNeighborhoodHighlight(focused, visibleRelationships);
  }, [hoveredClassId, selectedClassIds, visibleClasses, visibleRelationships]);

  return {
    visibleTypes,
    typeFilterActive: UML_RELATIONSHIP_TYPES.some(type => !visibleTypes.has(type)),
    toggleRelationshipType,
    showOnlyRelationshipType,
    showAllRelationshipTypes,
    focus,
    focusHops,
    setFocusHops,
    focusOnClasses,
    exitFocus,
    visibleClasses,
    visibleRelationships,
    hoveredClassId,
    setHoveredClassId,
    highlight,
  };
}
