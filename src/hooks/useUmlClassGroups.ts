import { useCallback, useMemo, useRef, useState } from 'react';
import {
  bundleUmlRelationships,
  computeUmlGroupedView,
  computeUmlGroupPaths,
  findCollapsedAncestor,
  hasUmlPackages,
  isUmlPackageNodeId,
  umlGroupKey,
  umlPackageNodeId,
  UML_PACKAGE_NODE_HEIGHT,
  type UmlGroupableClass,
  type UmlGroupableRelationship,
  type UmlGroupFrame,
  type UmlGroupingMode,
  type UmlPackageNode,
} from '../utils/umlClassGroups';

export interface UseUmlClassGroupsOptions<C extends UmlGroupableClass, R extends UmlGroupableRelationship> {
  /** All classes; groups and clusters are computed from these. */
  classes: readonly C[];
  relationships: readonly R[];
  /** Classes and relationships currently shown (after filters and focus). */
  visibleClasses: readonly C[];
  visibleRelationships: readonly R[];
  boxWidth: number;
  heightOf: (classItem: C) => number;
}

export interface UseUmlClassGroupsResult<C, R> {
  groupingMode: UmlGroupingMode;
  setGroupingMode: (mode: UmlGroupingMode) => void;
  /** The model has EPackages to group by. */
  packagesAvailable: boolean;
  /** Group path of a class for the layered layout; undefined when grouping is off. */
  getGroupPath: (classItem: C) => readonly string[] | undefined;
  frames: UmlGroupFrame[];
  packageNodes: UmlPackageNode[];
  /** Visible classes that are not hidden in a collapsed group. */
  shownClasses: C[];
  /** Relationships to draw, with those of hidden classes pointing to their package node. */
  shownRelationships: Array<R & { parallelIndex: number; parallelCount: number }>;
  toggleGroupCollapsed: (path: readonly string[]) => void;
  /** Expand all collapsed groups that hide this class. */
  revealClass: (classId: string) => void;
  /** Box height of classes and package nodes. */
  displayHeightOf: (item: C | UmlPackageNode) => number;
  /** The grouping changed since the last layout; the user may want to arrange again. */
  groupingChanged: boolean;
  clearGroupingChanged: () => void;
}

/** Only the structure (not positions) decides about clusters, so dragging does not recompute them. */
function structureKey(
  classes: readonly UmlGroupableClass[],
  relationships: readonly UmlGroupableRelationship[],
): string {
  return [
    classes.map(c => `${c.id}:${c.name}:${(c.packagePath ?? []).join('/')}`).join('|'),
    relationships.map(r => `${r.sourceId}>${r.targetId}`).join('|'),
  ].join('#');
}

/** Grouping of classes by EPackage or cluster, with collapsible groups. */
export function useUmlClassGroups<C extends UmlGroupableClass, R extends UmlGroupableRelationship>({
  classes,
  relationships,
  visibleClasses,
  visibleRelationships,
  boxWidth,
  heightOf,
}: UseUmlClassGroupsOptions<C, R>): UseUmlClassGroupsResult<C, R> {
  const packagesAvailable = hasUmlPackages(classes);
  const [chosenMode, setChosenMode] = useState<UmlGroupingMode | null>(null);
  const groupingMode = chosenMode ?? (packagesAvailable ? 'package' : 'none');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [groupingChanged, setGroupingChanged] = useState(false);

  const classesRef = useRef(classes);
  classesRef.current = classes;
  const relationshipsRef = useRef(relationships);
  relationshipsRef.current = relationships;
  const key = structureKey(classes, relationships);
  const groupPaths = useMemo(
    () => computeUmlGroupPaths(groupingMode, classesRef.current, relationshipsRef.current),
    // `key` stands for the structure of classes and relationships.
    [groupingMode, key],
  );

  const setGroupingMode = useCallback((mode: UmlGroupingMode) => {
    setChosenMode(mode);
    setCollapsed(new Set());
    setGroupingChanged(mode !== 'none');
  }, []);

  // Stable, so callers that start a layout do not re-run when the structure changes. In package
  // mode the path is read from the class itself, so a layout of freshly loaded classes (before
  // the next render) is grouped correctly.
  const groupingRef = useRef({ groupingMode, groupPaths });
  groupingRef.current = { groupingMode, groupPaths };
  const getGroupPath = useCallback((classItem: C) => {
    const { groupingMode: mode, groupPaths: paths } = groupingRef.current;
    if (mode === 'package') return classItem.packagePath?.length ? classItem.packagePath : undefined;
    return paths.get(classItem.id);
  }, []);

  const classById = useMemo(
    () => new Map(visibleClasses.map(classItem => [classItem.id, classItem])),
    [visibleClasses],
  );
  const view = useMemo(() => computeUmlGroupedView(visibleClasses, groupPaths, collapsed, {
    width: boxWidth,
    heightOf: id => heightOf(classById.get(id)!),
  }), [visibleClasses, groupPaths, collapsed, boxWidth, heightOf, classById]);

  const shownRelationships = useMemo(() => {
    const nodeIdOf = (classId: string) => {
      const ancestor = findCollapsedAncestor(groupPaths.get(classId), collapsed);
      return ancestor ? umlPackageNodeId(ancestor) : classId;
    };
    return bundleUmlRelationships(visibleRelationships, nodeIdOf);
  }, [visibleRelationships, groupPaths, collapsed]);

  const toggleGroupCollapsed = useCallback((path: readonly string[]) => {
    const groupKey = umlGroupKey(path);
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  const revealClass = useCallback((classId: string) => {
    const path = groupPaths.get(classId);
    if (!path) return;
    setCollapsed(previous => {
      const prefixes = path.map((_, index) => umlGroupKey(path.slice(0, index + 1)));
      if (!prefixes.some(prefix => previous.has(prefix))) return previous;
      return new Set([...previous].filter(groupKey => !prefixes.includes(groupKey)));
    });
  }, [groupPaths]);

  const displayHeightOf = useCallback(
    (item: C | UmlPackageNode) => (isUmlPackageNodeId(item.id)
      ? UML_PACKAGE_NODE_HEIGHT
      : heightOf(item as C)),
    [heightOf],
  );

  return {
    groupingMode,
    setGroupingMode,
    packagesAvailable,
    getGroupPath,
    frames: view.frames,
    packageNodes: view.packageNodes,
    shownClasses: view.shownClasses,
    shownRelationships,
    toggleGroupCollapsed,
    revealClass,
    displayHeightOf,
    groupingChanged,
    clearGroupingChanged: useCallback(() => setGroupingChanged(false), []),
  };
}
