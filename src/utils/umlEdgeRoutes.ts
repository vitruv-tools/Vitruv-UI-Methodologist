/**
 * Orthogonal edge routes from the automatic layout.
 *
 * A route is only valid while both of its class boxes stay where they were when it was
 * computed. When a user moves or resizes a class, the edges of that class fall back to
 * straight lines; all other edges keep their routes.
 */
import type { UMLRelationship } from './ecoreToUml';
import type { Point } from './umlDiagramGeometry';
import { UML_LAYOUT_KEY_PREFIX, umlLayoutStorageKey } from './umlLayoutStorage';

export interface UmlBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UmlEdgeRoute {
  sourceId: string;
  targetId: string;
  /** From the source box border to the target box border, in class coordinates. */
  points: Point[];
  sourceRect: UmlBoxRect;
  targetRect: UmlBoxRect;
}

/** Routes keyed by `umlRelationshipRouteKeys`, which survive re-parsing the ecore. */
export type UmlEdgeRouteMap = Record<string, UmlEdgeRoute>;

export const UML_ROUTES_KEY_PREFIX = 'vitruv.uml.routes.v1';
const RECT_TOLERANCE = 0.5;
const MAX_ROUTE_POINTS = 256;
const MAX_ROUTE_KEY_LENGTH = 512;

type RouteKeyRelationship = Pick<UMLRelationship, 'id' | 'sourceId' | 'targetId' | 'type' | 'label'>;

/**
 * Stable keys for relationships. Relationship ids are renumbered when the ecore is parsed
 * again, so the key is built from the type, both ends and the label instead.
 */
export function umlRelationshipRouteKeys(
  relationships: readonly RouteKeyRelationship[],
): Map<string, string> {
  const seen = new Map<string, number>();
  const keys = new Map<string, string>();
  relationships.forEach(rel => {
    const base = `${rel.type}|${rel.sourceId}|${rel.targetId}|${rel.label ?? ''}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    keys.set(rel.id, count === 0 ? base : `${base}#${count}`);
  });
  return keys;
}

function rectsMatch(a: UmlBoxRect, b: UmlBoxRect): boolean {
  return Math.abs(a.x - b.x) <= RECT_TOLERANCE
    && Math.abs(a.y - b.y) <= RECT_TOLERANCE
    && Math.abs(a.width - b.width) <= RECT_TOLERANCE
    && Math.abs(a.height - b.height) <= RECT_TOLERANCE;
}

/** Build stored routes for the given relationships from freshly computed layout routes. */
export function buildUmlEdgeRoutes(
  relationships: readonly RouteKeyRelationship[],
  routesByRelationshipId: ReadonlyMap<string, Point[]>,
  rectOf: (classId: string) => UmlBoxRect | undefined,
): UmlEdgeRouteMap {
  const keys = umlRelationshipRouteKeys(relationships);
  const routes: UmlEdgeRouteMap = {};
  relationships.forEach(rel => {
    const points = routesByRelationshipId.get(rel.id);
    const sourceRect = rectOf(rel.sourceId);
    const targetRect = rectOf(rel.targetId);
    const key = keys.get(rel.id);
    if (!points || !sourceRect || !targetRect || !key) return;
    routes[key] = { sourceId: rel.sourceId, targetId: rel.targetId, points, sourceRect, targetRect };
  });
  return routes;
}

/** The stored route of a relationship, or null when its classes moved since it was computed. */
export function resolveUmlEdgeRoute(
  rel: Pick<UMLRelationship, 'sourceId' | 'targetId'>,
  routeKey: string | undefined,
  routes: UmlEdgeRouteMap,
  rectOf: (classId: string) => UmlBoxRect | undefined,
): Point[] | null {
  const route = routeKey ? routes[routeKey] : undefined;
  if (!route || route.sourceId !== rel.sourceId || route.targetId !== rel.targetId) return null;
  const sourceRect = rectOf(rel.sourceId);
  const targetRect = rectOf(rel.targetId);
  if (!sourceRect || !targetRect) return null;
  if (!rectsMatch(sourceRect, route.sourceRect) || !rectsMatch(targetRect, route.targetRect)) {
    return null;
  }
  return route.points;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizePoint(value: unknown): Point | null {
  const point = value as Partial<Point> | null;
  if (!point || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return null;
  return { x: point.x, y: point.y };
}

function sanitizeRect(value: unknown): UmlBoxRect | null {
  const rect = value as Partial<UmlBoxRect> | null;
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(isFiniteNumber)) return null;
  return { x: rect.x!, y: rect.y!, width: rect.width!, height: rect.height! };
}

function sanitizeRoute(value: unknown): UmlEdgeRoute | null {
  const route = value as Partial<UmlEdgeRoute> | null;
  if (!route || typeof route.sourceId !== 'string' || typeof route.targetId !== 'string') {
    return null;
  }
  if (!Array.isArray(route.points) || route.points.length < 2) return null;
  if (route.points.length > MAX_ROUTE_POINTS) return null;
  const points = route.points.map(sanitizePoint);
  const sourceRect = sanitizeRect(route.sourceRect);
  const targetRect = sanitizeRect(route.targetRect);
  if (points.some(point => point === null) || !sourceRect || !targetRect) return null;
  return {
    sourceId: route.sourceId,
    targetId: route.targetId,
    points: points as Point[],
    sourceRect,
    targetRect,
  };
}

/** Drop malformed entries before storing or after loading routes. */
export function sanitizeUmlEdgeRoutes(value: unknown): UmlEdgeRouteMap {
  if (!value || typeof value !== 'object') return {};
  const clean: UmlEdgeRouteMap = {};
  Object.entries(value as Record<string, unknown>).forEach(([key, route]) => {
    if (key.length > MAX_ROUTE_KEY_LENGTH) return;
    const sanitized = sanitizeRoute(route);
    if (sanitized) clean[key] = sanitized;
  });
  return clean;
}

export function umlEdgeRoutesStorageKey(scopeId: string, fileName: string): string {
  return umlLayoutStorageKey(scopeId, fileName).replace(UML_LAYOUT_KEY_PREFIX, UML_ROUTES_KEY_PREFIX);
}

export function loadUmlEdgeRoutes(scopeId: string, fileName: string): UmlEdgeRouteMap {
  try {
    const raw = localStorage.getItem(umlEdgeRoutesStorageKey(scopeId, fileName));
    return raw ? sanitizeUmlEdgeRoutes(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** Store routes next to the saved class positions; an empty map removes them. */
export function saveUmlEdgeRoutes(scopeId: string, fileName: string, routes: UmlEdgeRouteMap): void {
  if (!fileName) return;
  const key = umlEdgeRoutesStorageKey(scopeId, fileName);
  const sanitized = sanitizeUmlEdgeRoutes(routes);
  try {
    if (Object.keys(sanitized).length === 0) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, JSON.stringify(sanitized));
  } catch {
    /* quota / private browsing */
  }
}
