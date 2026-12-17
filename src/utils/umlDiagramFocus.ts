/**
 * Graph helpers for focusing on parts of a UML class diagram: neighborhoods, edge type
 * filters and class search.
 */
import type { UMLRelationship, UMLRelType } from './ecoreToUml';

export const UML_RELATIONSHIP_TYPES: readonly UMLRelType[] = ['inheritance', 'composition', 'association'];

type GraphRelationship = Pick<UMLRelationship, 'id' | 'sourceId' | 'targetId' | 'type'>;

/** Keep only relationships of the given types. */
export function filterUmlRelationshipsByType<T extends GraphRelationship>(
  relationships: readonly T[],
  visibleTypes: ReadonlySet<UMLRelType>,
): T[] {
  return relationships.filter(rel => visibleTypes.has(rel.type));
}

/** Undirected neighbors of every class. */
export function buildUmlAdjacency(relationships: readonly GraphRelationship[]): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    const neighbors = adjacency.get(a) ?? new Set<string>();
    neighbors.add(b);
    adjacency.set(a, neighbors);
  };
  relationships.forEach(rel => {
    link(rel.sourceId, rel.targetId);
    link(rel.targetId, rel.sourceId);
  });
  return adjacency;
}

/** The given classes and all classes at most `hops` relationships away. */
export function collectUmlNeighborhood(
  rootIds: Iterable<string>,
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
  hops: number,
): Set<string> {
  const reached = new Set(rootIds);
  let frontier = [...reached];
  for (let hop = 0; hop < hops && frontier.length > 0; hop++) {
    const next: string[] = [];
    frontier.forEach(id => {
      adjacency.get(id)?.forEach(neighbor => {
        if (reached.has(neighbor)) return;
        reached.add(neighbor);
        next.push(neighbor);
      });
    });
    frontier = next;
  }
  return reached;
}

/** Ids of the relationships that touch at least one of the given classes. */
export function incidentUmlRelationshipIds(
  relationships: readonly GraphRelationship[],
  classIds: ReadonlySet<string>,
): Set<string> {
  return new Set(
    relationships
      .filter(rel => classIds.has(rel.sourceId) || classIds.has(rel.targetId))
      .map(rel => rel.id),
  );
}

/** What is highlighted around the focused classes; everything else is dimmed. */
export interface UmlNeighborhoodHighlight {
  classIds: Set<string>;
  relationshipIds: Set<string>;
}

/** Highlight the focused classes, their direct neighbors and the edges between them. */
export function computeUmlNeighborhoodHighlight(
  focusedClassIds: readonly string[],
  relationships: readonly GraphRelationship[],
): UmlNeighborhoodHighlight | null {
  if (focusedClassIds.length === 0) return null;
  const focused = new Set(focusedClassIds);
  return {
    classIds: collectUmlNeighborhood(focused, buildUmlAdjacency(relationships), 1),
    relationshipIds: incidentUmlRelationshipIds(relationships, focused),
  };
}

function matchRank(name: string, query: string): number {
  const lower = name.toLowerCase();
  if (lower === query) return 0;
  if (lower.startsWith(query)) return 1;
  return lower.includes(query) ? 2 : -1;
}

/** Classes whose name contains `query` (ignoring case): exact matches first, then prefixes. */
export function findUmlClassesByName<T extends { id: string; name: string }>(
  classes: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  return classes
    .map(classItem => ({ classItem, rank: matchRank(classItem.name, normalized) }))
    .filter(entry => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.classItem.name.localeCompare(b.classItem.name))
    .slice(0, limit)
    .map(entry => entry.classItem);
}
