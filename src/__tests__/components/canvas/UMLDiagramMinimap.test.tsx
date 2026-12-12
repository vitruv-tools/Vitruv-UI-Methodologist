import { createRef } from 'react';
import { fireEvent, render } from '@testing-library/react';
import {
  UML_MINIMAP_MAX_EDGES,
  UMLDiagramMinimap,
  type UMLDiagramMinimapClass,
} from '../../../components/canvas/UMLDiagramMinimap';

const cls = (id: string, x: number, y: number): UMLDiagramMinimapClass => ({
  id, x, y, isAbstract: false, isInterface: false, attributes: [],
});

function renderMinimap(overrides: Partial<Parameters<typeof UMLDiagramMinimap>[0]> = {}) {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 800 });
  Object.defineProperty(container, 'clientHeight', { value: 600 });
  const containerRef = createRef<HTMLElement>() as { current: HTMLElement | null };
  containerRef.current = container;
  const onViewportChange = vi.fn();
  const props = {
    classes: [cls('A', 0, 0), cls('B', 4000, 0), cls('C', 0, 3000)],
    // From A's right border to B's left border, with one bend, as the diagram routes it.
    edges: [{ id: 'r1', points: [{ x: 190, y: 50 }, { x: 2000, y: 50 }, { x: 2000, y: 60 }, { x: 4000, y: 60 }] }],
    offsetX: 0,
    offsetY: 0,
    vx: 0,
    vy: 0,
    vscale: 1,
    containerRef,
    onViewportChange,
    getBoxHeight: () => 100,
    ...overrides,
  };
  const view = render(<UMLDiagramMinimap {...props} />);
  return { ...view, onViewportChange, props };
}

describe('UMLDiagramMinimap', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver;
  });

  it('shows every class of the diagram, also far away ones', () => {
    const { container } = renderMinimap();
    const ids = [...container.querySelectorAll('[data-uml-minimap-class]')]
      .map(rect => rect.getAttribute('data-uml-minimap-class'));
    expect(ids).toEqual(['A', 'B', 'C']);
    container.querySelectorAll('[data-uml-minimap-class]').forEach(rect => {
      expect(Number(rect.getAttribute('x'))).toBeGreaterThanOrEqual(0);
      expect(Number(rect.getAttribute('x'))).toBeLessThanOrEqual(220);
    });
  });

  it('fills the boxes with the edge color, so tiny boxes stay visible on a white map', () => {
    // Spread out like a large model: each box is only a few pixels wide on the map.
    const { container } = renderMinimap({ classes: [cls('A', 0, 0), cls('B', 30_000, 0), cls('C', 0, 20_000)] });
    const rect = container.querySelector('[data-uml-minimap-class="A"]')!;
    expect(Number(rect.getAttribute('width'))).toBeLessThan(6);
    expect(rect.getAttribute('fill')).toBe('var(--v-uml-edge, #0c436e)');
    expect(Number(rect.getAttribute('fill-opacity'))).toBeGreaterThanOrEqual(0.8);
  });

  it('leaves relationships out when there are too many', () => {
    const many = Array.from({ length: UML_MINIMAP_MAX_EDGES + 1 }, (_, index) => ({
      id: `r${index}`, points: [{ x: 190, y: 50 }, { x: 4000, y: 50 }],
    }));
    const { container } = renderMinimap({ edges: many });
    expect(container.querySelectorAll('polyline')).toHaveLength(0);
  });

  it('draws each line like the diagram: from box border to box border, with its bends', () => {
    const { container } = renderMinimap();
    const line = container.querySelector('[data-uml-minimap-edge="r1"]')!;
    const points = line.getAttribute('points')!.split(' ').map(pair => pair.split(',').map(Number));
    expect(points).toHaveLength(4);

    const boxA = container.querySelector('[data-uml-minimap-class="A"]')!;
    const boxB = container.querySelector('[data-uml-minimap-class="B"]')!;
    const rightOfA = Number(boxA.getAttribute('x')) + Number(boxA.getAttribute('width'));
    expect(points[0][0]).toBeCloseTo(rightOfA, 5);
    expect(points[3][0]).toBeCloseTo(Number(boxB.getAttribute('x')), 5);
  });

  it('moves only the viewport rectangle when the diagram is panned', () => {
    const { container, rerender, props } = renderMinimap();
    const firstRect = container.querySelector('[data-uml-minimap-class="A"]');
    const viewportX = () => Number(container.querySelector('[data-uml-minimap-viewport]')!.getAttribute('x'));
    const before = viewportX();

    rerender(<UMLDiagramMinimap {...props} vx={-1000} />);

    expect(viewportX()).toBeGreaterThan(before);
    expect(container.querySelector('[data-uml-minimap-class="A"]')).toBe(firstRect);
  });

  it('centers the diagram on the clicked point', () => {
    const { container, onViewportChange } = renderMinimap();
    const map = container.querySelector('[data-uml-minimap]') as HTMLElement;
    map.getBoundingClientRect = () => ({ left: 0, top: 0 } as DOMRect);
    const classB = container.querySelector('[data-uml-minimap-class="B"]')!;
    const clickX = Number(classB.getAttribute('x'));
    const clickY = Number(classB.getAttribute('y'));

    fireEvent.mouseDown(map, { clientX: clickX, clientY: clickY });

    const [nextVx, nextVy] = onViewportChange.mock.calls[0];
    // The top-left corner of B (4000, 0) ends up in the middle of the 800 x 600 canvas.
    expect(nextVx).toBeCloseTo(400 - 4000, 0);
    expect(nextVy).toBeCloseTo(300, 0);
  });
});
