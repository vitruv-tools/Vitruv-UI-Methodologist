import * as Y from 'yjs';
import { UML_LAYOUT, type Position } from './document';

/** Class positions of a metamodel, by classifier ID. */
export type UmlLayoutPositions = Map<string, Position>;

/**
 * Reads a metamodel's class positions from {@link UML_LAYOUT}. Entries that aren't positions are
 * left out. Returns an empty map while the document has no layout for it.
 */
export function readUmlLayout(doc: Y.Doc, sourceId: number): UmlLayoutPositions {
  const positions: UmlLayoutPositions = new Map();
  const layout = layoutOf(doc, sourceId);
  if (layout === undefined) return positions;
  for (const [id, value] of layout.entries()) {
    if (isPosition(value)) positions.set(id, { x: value.x, y: value.y });
  }
  return positions;
}

/** The metamodel's layout map, or `undefined` while the server hasn't created it. */
export function layoutOf(doc: Y.Doc, sourceId: number): Y.Map<unknown> | undefined {
  const layout = doc.getMap(UML_LAYOUT).get(String(sourceId));
  return layout instanceof Y.Map ? layout : undefined;
}

/** Whether `value` is a finite `{ x, y }` position. */
export function isPosition(value: unknown): value is Position {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const position = value as Position;
  return Number.isFinite(position.x) && Number.isFinite(position.y);
}

/** Whether two position maps hold the same classes at the same places. */
export function sameUmlLayout(a: UmlLayoutPositions, b: UmlLayoutPositions): boolean {
  if (a.size !== b.size) return false;
  for (const [id, position] of a) {
    const other = b.get(id);
    if (other === undefined || other.x !== position.x || other.y !== position.y) return false;
  }
  return true;
}
