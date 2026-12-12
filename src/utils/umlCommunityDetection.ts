/**
 * Community detection with the Louvain method (Blondel et al., 2008) on an undirected,
 * weighted graph. Used to group classes of metamodels without meaningful packages.
 *
 * Nodes are visited in the given order, so the result is deterministic.
 */

export interface CommunityEdge {
  source: string;
  target: string;
  weight?: number;
}

interface WeightedGraph {
  /** Neighbor weights per node; self-loops hold the weight inside an aggregated node. */
  neighbors: Map<number, Map<number, number>>;
  /** Sum of the weights of all edge ends at each node. */
  degree: number[];
  /** Total edge weight (each undirected edge counted once). */
  totalWeight: number;
}

const MAX_PASSES = 20;
const MIN_GAIN = 1e-12;

function addWeight(neighbors: Map<number, Map<number, number>>, a: number, b: number, weight: number) {
  const map = neighbors.get(a) ?? new Map<number, number>();
  map.set(b, (map.get(b) ?? 0) + weight);
  neighbors.set(a, map);
}

function buildGraph(nodeCount: number, edges: Array<[number, number, number]>): WeightedGraph {
  const neighbors = new Map<number, Map<number, number>>();
  const degree = new Array<number>(nodeCount).fill(0);
  let totalWeight = 0;
  edges.forEach(([a, b, weight]) => {
    addWeight(neighbors, a, b, weight);
    if (a !== b) addWeight(neighbors, b, a, weight);
    degree[a] += weight;
    degree[b] += weight;
    totalWeight += weight;
  });
  return { neighbors, degree, totalWeight };
}

/** Weights from `node` to each neighboring community (self-loops excluded). */
function weightsToCommunities(
  graph: WeightedGraph,
  node: number,
  community: number[],
): Map<number, number> {
  const weights = new Map<number, number>();
  graph.neighbors.get(node)?.forEach((weight, neighbor) => {
    if (neighbor === node) return;
    const target = community[neighbor];
    weights.set(target, (weights.get(target) ?? 0) + weight);
  });
  return weights;
}

/** Phase 1: move single nodes to the neighboring community with the best modularity gain. */
function moveNodes(graph: WeightedGraph): { community: number[]; moved: boolean } {
  const nodeCount = graph.degree.length;
  const community = Array.from({ length: nodeCount }, (_, index) => index);
  const communityDegree = [...graph.degree];
  const m2 = 2 * graph.totalWeight;
  let moved = false;

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    for (let node = 0; node < nodeCount; node++) {
      const current = community[node];
      const nodeDegree = graph.degree[node];
      const weights = weightsToCommunities(graph, node, community);
      communityDegree[current] -= nodeDegree;

      const gainOf = (target: number) => (weights.get(target) ?? 0)
        - (communityDegree[target] * nodeDegree) / m2;
      let best = current;
      let bestGain = gainOf(current);
      weights.forEach((_, target) => {
        const gain = gainOf(target);
        if (gain > bestGain + MIN_GAIN) {
          best = target;
          bestGain = gain;
        }
      });

      communityDegree[best] += nodeDegree;
      if (best !== current) {
        community[node] = best;
        improved = true;
        moved = true;
      }
    }
    if (!improved) break;
  }
  return { community, moved };
}

/** Renumber communities to 0..k-1 in order of first appearance. */
function compact(community: number[]): number[] {
  const ids = new Map<number, number>();
  return community.map(value => {
    if (!ids.has(value)) ids.set(value, ids.size);
    return ids.get(value)!;
  });
}

/** Phase 2: merge each community into one node. */
function aggregate(graph: WeightedGraph, community: number[]): WeightedGraph {
  const edges: Array<[number, number, number]> = [];
  graph.neighbors.forEach((map, node) => {
    map.forEach((weight, neighbor) => {
      // Each undirected edge is stored twice; keep one copy. Self-loops are stored once.
      if (neighbor < node) return;
      edges.push([community[node], community[neighbor], weight]);
    });
  });
  return buildGraph(Math.max(...community) + 1, edges);
}

/**
 * Assign each node to a community. Returns the community index per node id; nodes without
 * edges get a community of their own.
 */
export function detectCommunities(
  nodeIds: readonly string[],
  edges: readonly CommunityEdge[],
): Map<string, number> {
  const indexOf = new Map(nodeIds.map((id, index) => [id, index]));
  const indexedEdges = edges.flatMap<[number, number, number]>(edge => {
    const a = indexOf.get(edge.source);
    const b = indexOf.get(edge.target);
    if (a === undefined || b === undefined || a === b) return [];
    return [[a, b, edge.weight ?? 1]];
  });

  let membership = nodeIds.map((_, index) => index);
  let graph = buildGraph(nodeIds.length, indexedEdges);
  if (graph.totalWeight > 0) {
    for (let level = 0; level < MAX_PASSES; level++) {
      const { community, moved } = moveNodes(graph);
      if (!moved) break;
      const compacted = compact(community);
      membership = membership.map(node => compacted[node]);
      graph = aggregate(graph, compacted);
    }
  }
  const finalIds = compact(membership);
  return new Map(nodeIds.map((id, index) => [id, finalIds[index]]));
}
