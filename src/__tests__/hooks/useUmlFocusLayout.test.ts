// Uses the real layout engine, which src/setupTests.ts replaces by default.
vi.unmock('../../utils/umlElkLayout');
import { act, renderHook, waitFor } from '@testing-library/react';
import { useUmlFocusLayout, type UseUmlFocusLayoutOptions } from '../../hooks/useUmlFocusLayout';
import type { UmlDiagramClass } from '../../components/canvas/umlDiagramTypes';
import type { UMLRelationship } from '../../utils/ecoreToUml';

/** ELK lays out in the test thread; give it time while the full suite runs in parallel. */
const ELK_WAIT = { timeout: 10_000 };

const cls = (id: string, x: number, y: number): UmlDiagramClass => ({
  id, name: id, isAbstract: false, isInterface: false, attributes: [], operations: [], x, y,
});
const classes = [cls('Base', 0, 0), cls('Child', 600, 0)];
const relationships: UMLRelationship[] = [{ id: 'r1', sourceId: 'Child', targetId: 'Base', type: 'inheritance' }];

function renderFocusLayout(overrides: Partial<UseUmlFocusLayoutOptions> = {}) {
  return renderHook((props: UseUmlFocusLayoutOptions) => useUmlFocusLayout(props), {
    initialProps: {
      focusActive: true,
      visibleClasses: classes,
      visibleRelationships: relationships,
      allRelationships: relationships,
      heightOf: () => 80,
      getSelectedClassIds: () => [],
      ...overrides,
    },
  });
}

const positionOf = (list: UmlDiagramClass[], id: string) => {
  const classItem = list.find(candidate => candidate.id === id)!;
  return { x: classItem.x, y: classItem.y };
};

describe('useUmlFocusLayout', () => {
  it('keeps the diagram positions without a focus view or type filter', () => {
    const { result } = renderFocusLayout({ focusActive: false });
    expect(result.current.active).toBe(false);
    expect(result.current.classes).toBe(classes);
    expect(result.current.edgeRoutes).toBeNull();
  });

  it('arranges the focus view with its own layout and routes', { timeout: 20_000 }, async () => {
    const { result } = renderFocusLayout();
    expect(result.current.arranging).toBe(true);

    await waitFor(() => expect(result.current.active).toBe(true), ELK_WAIT);
    const base = positionOf(result.current.classes, 'Base');
    const child = positionOf(result.current.classes, 'Child');
    // The subclass is placed below its superclass instead of next to it.
    expect(child.y).toBeGreaterThan(base.y);
    expect(result.current.revision).toBe(1);
    expect(Object.keys(result.current.edgeRoutes ?? {})).toHaveLength(1);
    expect(classes.map(c => [c.x, c.y])).toEqual([[0, 0], [600, 0]]);
  });

  it('moves classes within the focus layout only', { timeout: 20_000 }, async () => {
    const { result } = renderFocusLayout();
    await waitFor(() => expect(result.current.active).toBe(true), ELK_WAIT);
    const start = positionOf(result.current.classes, 'Child');

    act(() => {
      result.current.beginDrag();
      result.current.moveClass('Child', start.x + 40, start.y + 10);
    });

    expect(positionOf(result.current.classes, 'Child')).toEqual({ x: start.x + 40, y: start.y + 10 });
    expect(result.current.revision).toBe(1);
  });

  it('shows the diagram positions again when the focus view ends', { timeout: 20_000 }, async () => {
    const { result, rerender } = renderFocusLayout();
    await waitFor(() => expect(result.current.active).toBe(true), ELK_WAIT);

    rerender({
      focusActive: false,
      visibleClasses: classes,
      visibleRelationships: relationships,
      allRelationships: relationships,
      heightOf: () => 80,
      getSelectedClassIds: () => [],
    });

    expect(result.current.active).toBe(false);
    expect(result.current.classes).toBe(classes);
  });
});

describe('useUmlFocusLayout with a relationship type filter', () => {
  const rels: UMLRelationship[] = [
    { id: 'inh', sourceId: 'Child', targetId: 'Base', type: 'inheritance' },
    { id: 'assoc', sourceId: 'Base', targetId: 'Child', type: 'association' },
  ];

  it('arranges the shown classes by the shown relationships only', { timeout: 20_000 }, async () => {
    const onlyInheritance = rels.filter(rel => rel.type === 'inheritance');
    const { result } = renderFocusLayout({
      focusActive: false,
      typeFilterActive: true,
      visibleRelationships: onlyInheritance,
      allRelationships: rels,
    });

    expect(result.current.arranging).toBe(true);
    await waitFor(() => expect(result.current.active).toBe(true), ELK_WAIT);
    expect(positionOf(result.current.classes, 'Child').y)
      .toBeGreaterThan(positionOf(result.current.classes, 'Base').y);
    // Only the shown relationship gets a route; the diagram positions stay as they were.
    expect(Object.keys(result.current.edgeRoutes ?? {})).toHaveLength(1);
    expect(classes.map(c => [c.x, c.y])).toEqual([[0, 0], [600, 0]]);
  });

  it('shows the diagram positions again when all types are shown', { timeout: 20_000 }, async () => {
    const { result, rerender } = renderFocusLayout({
      focusActive: false,
      typeFilterActive: true,
      allRelationships: rels,
    });
    await waitFor(() => expect(result.current.active).toBe(true), ELK_WAIT);

    rerender({
      focusActive: false,
      typeFilterActive: false,
      visibleClasses: classes,
      visibleRelationships: rels,
      allRelationships: rels,
      heightOf: () => 80,
      getSelectedClassIds: () => [],
    });

    await waitFor(() => expect(result.current.active).toBe(false));
    expect(result.current.classes).toBe(classes);
    expect(result.current.edgeRoutes).toBeNull();
  });
});
