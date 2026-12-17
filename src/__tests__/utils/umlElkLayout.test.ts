// Uses the real layout engine, which src/setupTests.ts replaces by default.
vi.unmock('../../utils/umlElkLayout');
import {
  buildUmlElkGraph,
  computeUmlElkLayout,
  readUmlElkLayout,
  UML_ELK_LARGE_GRAPH_EDGES,
  UML_ELK_LARGE_GRAPH_NODES,
  type UmlElkLayoutEdge,
  type UmlElkLayoutNode,
} from '../../utils/umlElkLayout';
import type { Point } from '../../utils/umlDiagramGeometry';

const box = (id: string, height = 80, groupPath?: string[]): UmlElkLayoutNode => ({
  id,
  width: 190,
  height,
  groupPath,
});

function rectsOverlap(
  a: Point & { height: number },
  b: Point & { height: number },
): boolean {
  return a.x < b.x + 190 && a.x + 190 > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function isOrthogonal(route: Point[]): boolean {
  return route.every((point, index) => {
    if (index === 0) return true;
    const previous = route[index - 1];
    return Math.abs(point.x - previous.x) < 0.01 || Math.abs(point.y - previous.y) < 0.01;
  });
}

describe('buildUmlElkGraph', () => {
  const FAST_PLACEMENT = 'BRANDES_KOEPF';
  const placementOf = (graph: ReturnType<typeof buildUmlElkGraph>) => (
    graph.layoutOptions?.['elk.layered.nodePlacement.strategy']
  );

  it('keeps the thorough settings for small diagrams', () => {
    const graph = buildUmlElkGraph([box('A'), box('B')], []);
    expect(placementOf(graph)).toBe('NETWORK_SIMPLEX');
  });

  it('uses the faster settings for diagrams with many classes', () => {
    const nodes = Array.from({ length: UML_ELK_LARGE_GRAPH_NODES }, (_, index) => box(`C${index}`));
    const graph = buildUmlElkGraph(nodes, []);
    expect(placementOf(graph)).toBe(FAST_PLACEMENT);
    expect(graph.layoutOptions?.['elk.layered.considerModelOrder.strategy']).toBe('NONE');
  });

  it('uses the faster settings for diagrams with many relationships', () => {
    const nodes = [box('A'), box('B')];
    const edges: UmlElkLayoutEdge[] = Array.from({ length: UML_ELK_LARGE_GRAPH_EDGES }, (_, index) => ({
      id: `e${index}`, sourceId: 'A', targetId: 'B', type: 'association',
    }));
    expect(placementOf(buildUmlElkGraph(nodes, edges))).toBe(FAST_PLACEMENT);
  });

  it('routes inheritance edges to one shared port on the superclass', () => {
    const graph = buildUmlElkGraph(
      [box('Parent'), box('A'), box('B')],
      [
        { id: 'e1', sourceId: 'A', targetId: 'Parent', type: 'inheritance' },
        { id: 'e2', sourceId: 'B', targetId: 'Parent', type: 'inheritance' },
      ],
    );
    const parent = graph.children!.find(child => child.id === 'Parent')!;
    expect(parent.ports).toHaveLength(1);
    expect(graph.edges!.map(edge => edge.targets[0])).toEqual([
      parent.ports![0].id,
      parent.ports![0].id,
    ]);
  });

  it('keeps inheritance edges separate when merging is turned off', () => {
    const graph = buildUmlElkGraph(
      [box('Parent'), box('A')],
      [{ id: 'e1', sourceId: 'A', targetId: 'Parent', type: 'inheritance' }],
      { mergeInheritanceEdges: false },
    );
    expect(graph.edges![0].targets).toEqual(['Parent']);
    expect(graph.children!.every(child => !child.ports)).toBe(true);
  });

  it('drops self-loops and edges to unknown classes', () => {
    const graph = buildUmlElkGraph(
      [box('A'), box('B')],
      [
        { id: 'self', sourceId: 'A', targetId: 'A', type: 'association' },
        { id: 'missing', sourceId: 'A', targetId: 'Gone', type: 'association' },
        { id: 'ok', sourceId: 'A', targetId: 'B', type: 'composition' },
      ],
    );
    expect(graph.edges!.map(edge => edge.id)).toEqual(['ok']);
  });

  it('nests classes into group nodes by group path', () => {
    const graph = buildUmlElkGraph(
      [box('A', 80, ['core']), box('B', 80, ['core', 'sub']), box('C')],
      [],
    );
    const core = graph.children!.find(child => child.id.includes('core'))!;
    expect(core.children!.map(child => child.id)).toContain('A');
    const sub = core.children!.find(child => child.id.includes('sub'))!;
    expect(sub.children!.map(child => child.id)).toEqual(['B']);
    expect(graph.children!.map(child => child.id)).toContain('C');
  });
});

describe('readUmlElkLayout', () => {
  it('converts container-relative coordinates to absolute ones', () => {
    const result = readUmlElkLayout(
      {
        id: 'root',
        children: [{
          id: 'group::pkg',
          x: 100,
          y: 50,
          width: 300,
          height: 200,
          children: [{ id: 'A', x: 10, y: 20, width: 190, height: 80 }],
          edges: [{
            id: 'e',
            container: 'group::pkg',
            sources: ['A'],
            targets: ['A'],
            sections: [{
              id: 's',
              startPoint: { x: 10, y: 10 },
              bendPoints: [{ x: 10, y: 10 }, { x: 40, y: 10 }],
              endPoint: { x: 40, y: 30 },
            }],
          }],
        }],
      },
      new Set(['A']),
      { x: 5, y: 5 },
    );
    expect(result.positions.get('A')).toEqual({ x: 115, y: 75 });
    expect(result.routes.get('e')).toEqual([
      { x: 115, y: 65 },
      { x: 145, y: 65 },
      { x: 145, y: 85 },
    ]);
    expect(result.groups).toEqual([{ path: ['pkg'], x: 105, y: 55, width: 300, height: 200 }]);
  });
});

describe('computeUmlElkLayout', () => {
  it('returns an empty result for an empty diagram', async () => {
    const result = await computeUmlElkLayout([], []);
    expect(result.positions.size).toBe(0);
  });

  it('places superclasses above subclasses, also with multiple inheritance', async () => {
    const nodes = [box('Named'), box('Typed'), box('Feature', 140), box('Attribute', 60)];
    const edges: UmlElkLayoutEdge[] = [
      { id: 'e1', sourceId: 'Feature', targetId: 'Named', type: 'inheritance' },
      { id: 'e2', sourceId: 'Feature', targetId: 'Typed', type: 'inheritance' },
      { id: 'e3', sourceId: 'Attribute', targetId: 'Feature', type: 'inheritance' },
      { id: 'e4', sourceId: 'Attribute', targetId: 'Named', type: 'association' },
    ];
    const { positions } = await computeUmlElkLayout(nodes, edges);
    const y = (id: string) => positions.get(id)!.y;
    expect(y('Named')).toBeLessThan(y('Feature'));
    expect(y('Typed')).toBeLessThan(y('Feature'));
    expect(y('Feature')).toBeLessThan(y('Attribute'));
  });

  it('uses the real box heights so tall classes do not overlap', async () => {
    const nodes = [box('Hub', 400), ...['A', 'B', 'C', 'D', 'E', 'F'].map(id => box(id, 120))];
    const edges = nodes.slice(1).map((node, index) => ({
      id: `e${index}`,
      sourceId: node.id,
      targetId: 'Hub',
      type: 'association' as const,
    }));
    const { positions } = await computeUmlElkLayout(nodes, edges);
    const placed = nodes.map(node => ({ ...positions.get(node.id)!, height: node.height }));
    placed.forEach((a, i) => placed.slice(i + 1).forEach(b => {
      expect(rectsOverlap(a, b)).toBe(false);
    }));
  });

  it('routes edges orthogonally between the box borders', async () => {
    const nodes = [box('Parent'), box('A'), box('B')];
    const { positions, routes } = await computeUmlElkLayout(nodes, [
      { id: 'e1', sourceId: 'A', targetId: 'Parent', type: 'inheritance' },
      { id: 'e2', sourceId: 'B', targetId: 'Parent', type: 'inheritance' },
    ]);
    const route = routes.get('e1')!;
    expect(isOrthogonal(route)).toBe(true);
    const parent = positions.get('Parent')!;
    // Both inheritance edges end at the same point on the bottom of the superclass.
    expect(route.at(-1)!.y).toBeCloseTo(parent.y + 80, 0);
    expect(routes.get('e2')!.at(-1)).toEqual(route.at(-1));
  });

  it('moves the result to the requested origin', async () => {
    const { positions } = await computeUmlElkLayout([box('A')], [], { origin: { x: 300, y: 200 } });
    expect(positions.get('A')).toEqual({ x: 300, y: 200 });
  });
});
