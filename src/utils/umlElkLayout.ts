/**
 * Layered (Sugiyama-style) layout for UML class diagrams with the Eclipse Layout Kernel (elkjs).
 *
 * ELK breaks cycles, puts superclasses above their subclasses, orders each layer to reduce
 * crossings and routes edges orthogonally. Box sizes are passed in, so classes with many
 * attributes get the room they need.
 */
import type {
  ELK,
  ElkExtendedEdge,
  ElkNode,
  ElkPoint,
  LayoutOptions,
} from 'elkjs/lib/elk-api';
import type { UMLRelType } from './ecoreToUml';
import type { Point } from './umlDiagramGeometry';

export interface UmlElkLayoutNode {
  id: string;
  width: number;
  height: number;
  /**
   * Nested group names (outermost first), e.g. the EPackage path. Classes with the same
   * group are laid out together inside one frame.
   */
  groupPath?: readonly string[];
}

export interface UmlElkLayoutEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: UMLRelType;
}

export interface UmlElkLayoutOptions {
  /** Inheritance edges to the same superclass share one line ("tree style"). Defaults to true. */
  mergeInheritanceEdges?: boolean;
  /** Where the top-left corner of the laid-out diagram is placed. Defaults to (0, 0). */
  origin?: Point;
}

export interface UmlElkGroupFrame {
  /** Group names from the outermost group down to this one. */
  path: string[];
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UmlElkLayoutResult {
  /** Top-left corner of each class box. */
  positions: Map<string, Point>;
  /** Edge routes from the source box border to the target box border, including bend points. */
  routes: Map<string, Point[]>;
  /** Frames of the groups, when the nodes had group paths. */
  groups: UmlElkGroupFrame[];
}

/** Extra room above the classes of a group for its label. */
export const UML_ELK_GROUP_LABEL_HEIGHT = 28;
const GROUP_PADDING = 16;
const LAYOUT_TIMEOUT_MS = 60_000;
const INHERITANCE_PORT_SUFFIX = '::inheritance-port';
const GROUP_ID_PREFIX = 'group::';
const GROUP_PATH_SEPARATOR = '\u0000';

const ROOT_LAYOUT_OPTIONS: LayoutOptions = {
  'elk.algorithm': 'layered',
  // Edges point from subclass to superclass, so superclasses end up on top.
  'elk.direction': 'UP',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.spacing.nodeNode': '48',
  'elk.layered.spacing.nodeNodeBetweenLayers': '72',
  'elk.spacing.edgeNode': '24',
  'elk.spacing.edgeEdge': '14',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
  'elk.spacing.componentComponent': '96',
  'elk.separateConnectedComponents': 'true',
  'elk.aspectRatio': '1.6',
  'elk.padding': '[top=0,left=0,bottom=0,right=0]',
};

/** From this many classes or relationships on, the faster settings below are used. */
export const UML_ELK_LARGE_GRAPH_NODES = 80;
export const UML_ELK_LARGE_GRAPH_EDGES = 200;

/**
 * Faster settings for large diagrams. NETWORK_SIMPLEX node placement and model-order handling
 * took 13 s for a SysML model with 175 classes and 546 relationships; with these settings it
 * takes about 1 s.
 */
const LARGE_GRAPH_LAYOUT_OPTIONS: LayoutOptions = {
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.considerModelOrder.strategy': 'NONE',
  'elk.layered.thoroughness': '3',
};

function isLargeGraph(nodeCount: number, edgeCount: number): boolean {
  return nodeCount >= UML_ELK_LARGE_GRAPH_NODES || edgeCount >= UML_ELK_LARGE_GRAPH_EDGES;
}

const GROUP_LAYOUT_OPTIONS: LayoutOptions = {
  'elk.padding': `[top=${GROUP_PADDING + UML_ELK_GROUP_LABEL_HEIGHT},left=${GROUP_PADDING},`
    + `bottom=${GROUP_PADDING},right=${GROUP_PADDING}]`,
};

/** Inheritance should point upwards more strongly than associations. */
const INHERITANCE_EDGE_OPTIONS: LayoutOptions = {
  'elk.layered.priority.direction': '10',
  'elk.layered.priority.straightness': '5',
};

let elkInstance: Promise<ELK> | null = null;

/** Run ELK in a web worker in the browser; fall back to the bundled version (tests, no Worker). */
async function createElk(): Promise<ELK> {
  if (typeof Worker !== 'undefined') {
    const [{ default: ElkConstructor }, { default: workerUrl }] = await Promise.all([
      import('elkjs/lib/elk-api.js'),
      import('elkjs/lib/elk-worker.min.js?url'),
    ]);
    return new ElkConstructor({ workerUrl });
  }
  const { default: ElkBundled } = await import('elkjs/lib/elk.bundled.js');
  return new ElkBundled();
}

function getElk(): Promise<ELK> {
  elkInstance ??= createElk().catch(error => {
    elkInstance = null;
    throw error;
  });
  return elkInstance;
}

function inheritancePortId(classId: string): string {
  return `${classId}${INHERITANCE_PORT_SUFFIX}`;
}

function groupNodeId(path: readonly string[]): string {
  return `${GROUP_ID_PREFIX}${path.join(GROUP_PATH_SEPARATOR)}`;
}

function inheritanceTargets(edges: readonly UmlElkLayoutEdge[]): Set<string> {
  return new Set(edges.filter(edge => edge.type === 'inheritance').map(edge => edge.targetId));
}

function buildClassNode(node: UmlElkLayoutNode, withInheritancePort: boolean): ElkNode {
  if (!withInheritancePort) {
    return { id: node.id, width: node.width, height: node.height };
  }
  return {
    id: node.id,
    width: node.width,
    height: node.height,
    layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
    ports: [{
      id: inheritancePortId(node.id),
      width: 0,
      height: 0,
      layoutOptions: { 'elk.port.side': 'SOUTH' },
    }],
  };
}

/** Nest class nodes into group nodes following their group paths. */
function buildNodeTree(
  nodes: readonly UmlElkLayoutNode[],
  portOwners: Set<string>,
): ElkNode[] {
  const rootChildren: ElkNode[] = [];
  const groups = new Map<string, ElkNode>();

  const childrenOf = (path: readonly string[]): ElkNode[] => {
    if (path.length === 0) return rootChildren;
    const id = groupNodeId(path);
    let group = groups.get(id);
    if (!group) {
      group = { id, layoutOptions: GROUP_LAYOUT_OPTIONS, children: [] };
      groups.set(id, group);
      childrenOf(path.slice(0, -1)).push(group);
    }
    return group.children!;
  };

  nodes.forEach(node => {
    childrenOf(node.groupPath ?? []).push(buildClassNode(node, portOwners.has(node.id)));
  });
  return rootChildren;
}

function buildEdge(edge: UmlElkLayoutEdge, mergeInheritance: boolean): ElkExtendedEdge {
  const isInheritance = edge.type === 'inheritance';
  return {
    id: edge.id,
    sources: [edge.sourceId],
    targets: [isInheritance && mergeInheritance ? inheritancePortId(edge.targetId) : edge.targetId],
    ...(isInheritance ? { layoutOptions: INHERITANCE_EDGE_OPTIONS } : {}),
  };
}

/** Build the ELK input graph. Exported for tests. */
export function buildUmlElkGraph(
  nodes: readonly UmlElkLayoutNode[],
  edges: readonly UmlElkLayoutEdge[],
  options: UmlElkLayoutOptions = {},
): ElkNode {
  const mergeInheritance = options.mergeInheritanceEdges ?? true;
  const nodeIds = new Set(nodes.map(node => node.id));
  const validEdges = edges.filter(edge => (
    edge.sourceId !== edge.targetId && nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId)
  ));
  const portOwners = mergeInheritance ? inheritanceTargets(validEdges) : new Set<string>();
  return {
    id: 'root',
    layoutOptions: isLargeGraph(nodes.length, validEdges.length)
      ? { ...ROOT_LAYOUT_OPTIONS, ...LARGE_GRAPH_LAYOUT_OPTIONS }
      : ROOT_LAYOUT_OPTIONS,
    children: buildNodeTree(nodes, portOwners),
    edges: validEdges.map(edge => buildEdge(edge, mergeInheritance)),
  };
}

interface AbsoluteNode {
  node: ElkNode;
  x: number;
  y: number;
  path: string[];
}

function collectAbsoluteNodes(
  parent: ElkNode,
  parentX: number,
  parentY: number,
  parentPath: string[],
  into: Map<string, AbsoluteNode>,
): void {
  (parent.children ?? []).forEach(child => {
    const x = parentX + (child.x ?? 0);
    const y = parentY + (child.y ?? 0);
    const path = child.id.startsWith(GROUP_ID_PREFIX)
      ? child.id.slice(GROUP_ID_PREFIX.length).split(GROUP_PATH_SEPARATOR)
      : parentPath;
    into.set(child.id, { node: child, x, y, path });
    collectAbsoluteNodes(child, x, y, path, into);
  });
}

function toPoint(point: ElkPoint, offsetX: number, offsetY: number): Point {
  return { x: point.x + offsetX, y: point.y + offsetY };
}

function collectEdges(node: ElkNode): ElkExtendedEdge[] {
  return [
    ...(node.edges ?? []),
    ...(node.children ?? []).flatMap(collectEdges),
  ];
}

function edgeRoute(
  edge: ElkExtendedEdge,
  absoluteNodes: Map<string, AbsoluteNode>,
): Point[] | null {
  const sections = edge.sections ?? [];
  if (sections.length === 0) return null;
  const container = edge.container ? absoluteNodes.get(edge.container) : undefined;
  const offsetX = container?.x ?? 0;
  const offsetY = container?.y ?? 0;
  const points: Point[] = [];
  sections.forEach(section => {
    const sectionPoints = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
    sectionPoints.forEach(point => {
      const next = toPoint(point, offsetX, offsetY);
      const last = points.at(-1);
      if (last?.x !== next.x || last?.y !== next.y) points.push(next);
    });
  });
  return points.length >= 2 ? points : null;
}

/** Turn ELK output into class positions, edge routes and group frames. Exported for tests. */
const ZERO_ORIGIN: Readonly<Point> = Object.freeze({ x: 0, y: 0 });

export function readUmlElkLayout(
  laidOut: ElkNode,
  classIds: ReadonlySet<string>,
  origin: Point = ZERO_ORIGIN,
): UmlElkLayoutResult {
  const absoluteNodes = new Map<string, AbsoluteNode>();
  collectAbsoluteNodes(laidOut, origin.x, origin.y, [], absoluteNodes);
  // Edge coordinates are relative to their container; the root sits at the origin.
  absoluteNodes.set(laidOut.id, { node: laidOut, x: origin.x, y: origin.y, path: [] });

  const positions = new Map<string, Point>();
  const groups: UmlElkGroupFrame[] = [];
  absoluteNodes.forEach((entry, id) => {
    if (classIds.has(id)) {
      positions.set(id, { x: entry.x, y: entry.y });
    } else if (id.startsWith(GROUP_ID_PREFIX)) {
      groups.push({
        path: entry.path,
        x: entry.x,
        y: entry.y,
        width: entry.node.width ?? 0,
        height: entry.node.height ?? 0,
      });
    }
  });

  const routes = new Map<string, Point[]>();
  collectEdges(laidOut).forEach(edge => {
    const route = edgeRoute(edge, absoluteNodes);
    if (route) routes.set(edge.id, route);
  });
  return { positions, routes, groups };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Automatic layout took too long.')), timeoutMs);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('Automatic layout failed.'));
      },
    );
  });
}

/** Lay out class boxes with ELK layered and return positions and orthogonal edge routes. */
export async function computeUmlElkLayout(
  nodes: readonly UmlElkLayoutNode[],
  edges: readonly UmlElkLayoutEdge[],
  options: UmlElkLayoutOptions = {},
): Promise<UmlElkLayoutResult> {
  if (nodes.length === 0) return { positions: new Map(), routes: new Map(), groups: [] };
  const elk = await getElk();
  const laidOut = await withTimeout(
    elk.layout(buildUmlElkGraph(nodes, edges, options)),
    LAYOUT_TIMEOUT_MS,
  );
  return readUmlElkLayout(laidOut, new Set(nodes.map(node => node.id)), options.origin);
}
