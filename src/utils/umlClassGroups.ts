/**
 * Groups of classes in the UML diagram: EPackages, or clusters found by community detection
 * for models without meaningful packages. Computes the frames drawn around each group and
 * replaces collapsed groups by a single package node with bundled edges.
 */
import { detectCommunities } from './umlCommunityDetection';
import { assignParallelRelMeta } from './umlClassLayout';

export type UmlGroupingMode = 'none' | 'package' | 'cluster';

export interface UmlGroupableClass {
  id: string;
  name: string;
  x: number;
  y: number;
  packagePath?: string[];
}

export interface UmlGroupableRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: 'inheritance' | 'composition' | 'association';
  label?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
}

/** Group path per class id; classes without a group are left out. */
export type UmlGroupPaths = ReadonlyMap<string, readonly string[]>;

export interface UmlGroupFrame {
  /** Key of the group, see {@link umlGroupKey}. */
  key: string;
  path: readonly string[];
  x: number;
  y: number;
  width: number;
  height: number;
  /** Number of classes in the group, including sub-groups. */
  classCount: number;
}

export interface UmlPackageNode {
  /** Pseudo class id, starts with {@link UML_GROUP_NODE_PREFIX}. */
  id: string;
  key: string;
  path: readonly string[];
  name: string;
  x: number;
  y: number;
  classCount: number;
}

export interface UmlBoxSize {
  width: number;
  heightOf: (classId: string) => number;
}

export const UML_GROUP_NODE_PREFIX = 'group::';
export const UML_GROUP_LABEL_HEIGHT = 28;
export const UML_GROUP_PADDING = 16;
export const UML_PACKAGE_NODE_HEIGHT = 64;
const GROUP_KEY_SEPARATOR = '\u0000';
const BUNDLE_PREFIX = 'bundle::';

export function umlGroupKey(path: readonly string[]): string {
  return path.join(GROUP_KEY_SEPARATOR);
}

export function umlPackageNodeId(path: readonly string[]): string {
  return `${UML_GROUP_NODE_PREFIX}${umlGroupKey(path)}`;
}

export function isUmlPackageNodeId(id: string): boolean {
  return id.startsWith(UML_GROUP_NODE_PREFIX);
}

export function isUmlBundledRelationshipId(id: string): boolean {
  return id.startsWith(BUNDLE_PREFIX);
}

export function hasUmlPackages(classes: readonly UmlGroupableClass[]): boolean {
  return classes.some(classItem => (classItem.packagePath?.length ?? 0) > 0);
}

/** Name each cluster after its most connected class. */
function clusterNames(
  communities: ReadonlyMap<string, number>,
  classes: readonly UmlGroupableClass[],
  relationships: readonly UmlGroupableRelationship[],
): Map<number, string> {
  const degree = new Map<string, number>();
  relationships.forEach(rel => {
    degree.set(rel.sourceId, (degree.get(rel.sourceId) ?? 0) + 1);
    degree.set(rel.targetId, (degree.get(rel.targetId) ?? 0) + 1);
  });
  const best = new Map<number, UmlGroupableClass>();
  classes.forEach(classItem => {
    const community = communities.get(classItem.id)!;
    const current = best.get(community);
    if (!current || (degree.get(classItem.id) ?? 0) > (degree.get(current.id) ?? 0)) {
      best.set(community, classItem);
    }
  });
  return new Map([...best].map(([community, classItem]) => [community, `${classItem.name} cluster`]));
}

function clusterGroupPaths(
  classes: readonly UmlGroupableClass[],
  relationships: readonly UmlGroupableRelationship[],
): Map<string, readonly string[]> {
  const communities = detectCommunities(
    classes.map(classItem => classItem.id),
    relationships.map(rel => ({ source: rel.sourceId, target: rel.targetId })),
  );
  const sizes = new Map<number, number>();
  communities.forEach(community => sizes.set(community, (sizes.get(community) ?? 0) + 1));
  const names = clusterNames(communities, classes, relationships);
  return new Map(classes.flatMap(classItem => {
    const community = communities.get(classItem.id)!;
    // A cluster of one class adds nothing but a frame.
    return (sizes.get(community) ?? 0) > 1 ? [[classItem.id, [names.get(community)!]]] : [];
  }));
}

/** Which group each class belongs to under the given grouping mode. */
export function computeUmlGroupPaths(
  mode: UmlGroupingMode,
  classes: readonly UmlGroupableClass[],
  relationships: readonly UmlGroupableRelationship[],
): Map<string, readonly string[]> {
  if (mode === 'package') {
    return new Map(classes.flatMap(classItem => (
      classItem.packagePath?.length ? [[classItem.id, classItem.packagePath]] : []
    )));
  }
  if (mode === 'cluster') return clusterGroupPaths(classes, relationships);
  return new Map();
}

/** The outermost collapsed group that contains a class with this path, if any. */
export function findCollapsedAncestor(
  path: readonly string[] | undefined,
  collapsed: ReadonlySet<string>,
): readonly string[] | null {
  if (!path) return null;
  for (let depth = 1; depth <= path.length; depth++) {
    const prefix = path.slice(0, depth);
    if (collapsed.has(umlGroupKey(prefix))) return prefix;
  }
  return null;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function unionRect(a: Rect | undefined, b: Rect): Rect {
  if (!a) return b;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

export interface UmlGroupedView<C extends UmlGroupableClass> {
  /** Classes that are drawn (not inside a collapsed group). */
  shownClasses: C[];
  /** One node per collapsed group that is not inside another collapsed group. */
  packageNodes: UmlPackageNode[];
  /** Frames of the expanded groups, outermost first (draw order). */
  frames: UmlGroupFrame[];
}

function buildPackageNodes<C extends UmlGroupableClass>(
  hidden: ReadonlyArray<{ classItem: C; ancestor: readonly string[] }>,
): UmlPackageNode[] {
  const nodes = new Map<string, UmlPackageNode>();
  hidden.forEach(({ classItem, ancestor }) => {
    const key = umlGroupKey(ancestor);
    const node = nodes.get(key);
    nodes.set(key, node
      ? {
          ...node,
          x: Math.min(node.x, classItem.x),
          y: Math.min(node.y, classItem.y),
          classCount: node.classCount + 1,
        }
      : {
          id: umlPackageNodeId(ancestor),
          key,
          path: ancestor,
          name: ancestor.at(-1) ?? '',
          x: classItem.x,
          y: classItem.y,
          classCount: 1,
        });
  });
  return [...nodes.values()];
}

interface FrameItem {
  path: readonly string[];
  rect: Rect;
  classCount: number;
}

interface FrameGroup {
  path: readonly string[];
  classCount: number;
  /** Union of the rects of the items directly in this group. */
  rect?: Rect;
  childKeys: string[];
}

function collectFrameGroups(items: readonly FrameItem[]): Map<string, FrameGroup> {
  const groups = new Map<string, FrameGroup>();
  items.forEach(item => {
    let childKey: string | null = null;
    for (let depth = item.path.length; depth >= 1; depth--) {
      const path = item.path.slice(0, depth);
      const key = umlGroupKey(path);
      const group = groups.get(key) ?? { path, classCount: 0, childKeys: [] };
      group.classCount += item.classCount;
      if (depth === item.path.length) group.rect = unionRect(group.rect, item.rect);
      if (childKey && !group.childKeys.includes(childKey)) group.childKeys.push(childKey);
      groups.set(key, group);
      childKey = key;
    }
  });
  return groups;
}

function buildFrames(items: readonly FrameItem[]): UmlGroupFrame[] {
  const groups = collectFrameGroups(items);
  // Deepest groups first, so each parent frame encloses the padded frames of its children.
  const byDepth = [...groups.entries()].sort(([, a], [, b]) => b.path.length - a.path.length);
  const frames = new Map<string, Rect>();
  byDepth.forEach(([key, group]) => {
    const rect = group.childKeys.reduce<Rect | undefined>(
      (union, childKey) => {
        const childFrame = frames.get(childKey);
        return childFrame ? unionRect(union, childFrame) : union;
      },
      group.rect,
    );
    if (!rect) return;
    frames.set(key, {
      left: rect.left - UML_GROUP_PADDING,
      top: rect.top - UML_GROUP_PADDING - UML_GROUP_LABEL_HEIGHT,
      right: rect.right + UML_GROUP_PADDING,
      bottom: rect.bottom + UML_GROUP_PADDING,
    });
  });
  return [...byDepth].reverse().flatMap(([key, group]) => {
    const frame = frames.get(key);
    if (!frame) return [];
    return [{
      key,
      path: group.path,
      x: frame.left,
      y: frame.top,
      width: frame.right - frame.left,
      height: frame.bottom - frame.top,
      classCount: group.classCount,
    }];
  });
}

/** Split classes into shown classes and package nodes, and compute the group frames. */
export function computeUmlGroupedView<C extends UmlGroupableClass>(
  classes: readonly C[],
  groupPaths: UmlGroupPaths,
  collapsed: ReadonlySet<string>,
  size: UmlBoxSize,
): UmlGroupedView<C> {
  const shownClasses: C[] = [];
  const hidden: Array<{ classItem: C; ancestor: readonly string[] }> = [];
  classes.forEach(classItem => {
    const ancestor = findCollapsedAncestor(groupPaths.get(classItem.id), collapsed);
    if (ancestor) hidden.push({ classItem, ancestor });
    else shownClasses.push(classItem);
  });
  const packageNodes = buildPackageNodes(hidden);
  const items: FrameItem[] = [
    ...shownClasses.flatMap(classItem => {
      const path = groupPaths.get(classItem.id);
      if (!path?.length) return [];
      return [{
        path,
        classCount: 1,
        rect: {
          left: classItem.x,
          top: classItem.y,
          right: classItem.x + size.width,
          bottom: classItem.y + size.heightOf(classItem.id),
        },
      }];
    }),
    ...packageNodes.flatMap(node => (node.path.length > 1
      ? [{
          path: node.path.slice(0, -1),
          classCount: node.classCount,
          rect: {
            left: node.x,
            top: node.y,
            right: node.x + size.width,
            bottom: node.y + UML_PACKAGE_NODE_HEIGHT,
          },
        }]
      : [])),
  ];
  return { shownClasses, packageNodes, frames: buildFrames(items) };
}

function bundleType<R extends UmlGroupableRelationship>(rels: readonly R[]): R['type'] {
  const first = rels[0].type;
  return rels.every(rel => rel.type === first) ? first : 'association';
}

/**
 * Point the relationships of hidden classes to their package node. Relationships between the
 * same two nodes are merged into one, labeled with how many it stands for; relationships
 * inside a collapsed group are left out.
 */
export function bundleUmlRelationships<R extends UmlGroupableRelationship>(
  relationships: readonly R[],
  nodeIdOf: (classId: string) => string,
): Array<R & { parallelIndex: number; parallelCount: number }> {
  const kept: R[] = [];
  const bundles = new Map<string, R[]>();
  relationships.forEach(rel => {
    const sourceId = nodeIdOf(rel.sourceId);
    const targetId = nodeIdOf(rel.targetId);
    if (sourceId === rel.sourceId && targetId === rel.targetId) {
      kept.push(rel);
      return;
    }
    if (sourceId === targetId) return;
    const key = `${sourceId}->${targetId}`;
    bundles.set(key, [...(bundles.get(key) ?? []), { ...rel, sourceId, targetId }]);
  });
  const bundled = [...bundles.entries()].map(([key, rels]) => {
    // A single relationship keeps its id, so it can still be selected and edited.
    if (rels.length === 1) return rels[0];
    return {
      ...rels[0],
      id: `${BUNDLE_PREFIX}${key}`,
      type: bundleType(rels),
      label: `${rels.length} relationships`,
      sourceMultiplicity: undefined,
      targetMultiplicity: undefined,
    };
  });
  return assignParallelRelMeta([...kept, ...bundled]);
}
