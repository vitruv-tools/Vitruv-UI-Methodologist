import {
  buildUmlEdgeRoutes,
  loadUmlEdgeRoutes,
  resolveUmlEdgeRoute,
  sanitizeUmlEdgeRoutes,
  saveUmlEdgeRoutes,
  umlEdgeRoutesStorageKey,
  umlRelationshipRouteKeys,
  type UmlBoxRect,
} from '../../utils/umlEdgeRoutes';
import type { UMLRelationship } from '../../utils/ecoreToUml';

const rel = (
  id: string,
  sourceId: string,
  targetId: string,
  type: UMLRelationship['type'] = 'association',
  label?: string,
): UMLRelationship => ({ id, sourceId, targetId, type, label });

const rects: Record<string, UmlBoxRect> = {
  A: { x: 0, y: 200, width: 190, height: 80 },
  B: { x: 0, y: 0, width: 190, height: 80 },
};
const rectOf = (id: string) => rects[id];
const route = [{ x: 95, y: 200 }, { x: 95, y: 80 }];

describe('umlRelationshipRouteKeys', () => {
  it('builds keys from type, ends and label and numbers duplicates', () => {
    const keys = umlRelationshipRouteKeys([
      rel('rel-0', 'A', 'B', 'association', 'owner'),
      rel('rel-1', 'A', 'B', 'association', 'owner'),
      rel('rel-2', 'A', 'B', 'inheritance'),
    ]);
    expect(keys.get('rel-0')).toBe('association|A|B|owner');
    expect(keys.get('rel-1')).toBe('association|A|B|owner#1');
    expect(keys.get('rel-2')).toBe('inheritance|A|B|');
  });
});

describe('resolveUmlEdgeRoute', () => {
  const relationships = [rel('rel-0', 'A', 'B')];
  const routes = buildUmlEdgeRoutes(relationships, new Map([['rel-0', route]]), rectOf);
  const key = umlRelationshipRouteKeys(relationships).get('rel-0');

  it('returns the route while both boxes are unchanged', () => {
    expect(resolveUmlEdgeRoute(relationships[0], key, routes, rectOf)).toEqual(route);
  });

  it('drops the route when a box moved or changed its height', () => {
    const moved = (id: string) => (id === 'A' ? { ...rects.A, x: 40 } : rects[id]);
    const shorter = (id: string) => (id === 'B' ? { ...rects.B, height: 36 } : rects[id]);
    expect(resolveUmlEdgeRoute(relationships[0], key, routes, moved)).toBeNull();
    expect(resolveUmlEdgeRoute(relationships[0], key, routes, shorter)).toBeNull();
  });

  it('drops the route when the relationship changed its ends', () => {
    expect(resolveUmlEdgeRoute(rel('rel-0', 'B', 'A'), key, routes, rectOf)).toBeNull();
    expect(resolveUmlEdgeRoute(relationships[0], undefined, routes, rectOf)).toBeNull();
  });

  it('skips relationships without route or without boxes when building', () => {
    const built = buildUmlEdgeRoutes(
      [rel('rel-0', 'A', 'B'), rel('rel-1', 'A', 'Gone')],
      new Map([['rel-1', route]]),
      rectOf,
    );
    expect(built).toEqual({});
  });
});

describe('route storage', () => {
  beforeEach(() => localStorage.clear());

  it('saves and loads routes per diagram file', () => {
    const routes = buildUmlEdgeRoutes([rel('rel-0', 'A', 'B')], new Map([['rel-0', route]]), rectOf);
    saveUmlEdgeRoutes('scope', 'model.ecore', routes);
    expect(loadUmlEdgeRoutes('scope', 'model.ecore')).toEqual(routes);
    expect(loadUmlEdgeRoutes('scope', 'other.ecore')).toEqual({});
  });

  it('removes stored routes when saving an empty map', () => {
    const routes = buildUmlEdgeRoutes([rel('rel-0', 'A', 'B')], new Map([['rel-0', route]]), rectOf);
    saveUmlEdgeRoutes('scope', 'model.ecore', routes);
    saveUmlEdgeRoutes('scope', 'model.ecore', {});
    expect(localStorage.getItem(umlEdgeRoutesStorageKey('scope', 'model.ecore'))).toBeNull();
  });

  it('ignores corrupt stored data', () => {
    localStorage.setItem(umlEdgeRoutesStorageKey('scope', 'model.ecore'), '{not json');
    expect(loadUmlEdgeRoutes('scope', 'model.ecore')).toEqual({});
  });

  it('drops malformed routes', () => {
    const valid = { sourceId: 'A', targetId: 'B', points: route, sourceRect: rects.A, targetRect: rects.B };
    expect(sanitizeUmlEdgeRoutes({
      ok: valid,
      onePoint: { ...valid, points: [route[0]] },
      badPoint: { ...valid, points: [route[0], { x: 'x', y: 1 }] },
      badRect: { ...valid, sourceRect: { x: 0 } },
      noIds: { ...valid, sourceId: 3 },
      nullRoute: null,
    })).toEqual({ ok: valid });
    expect(sanitizeUmlEdgeRoutes('nope')).toEqual({});
  });
});
