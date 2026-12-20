import { act, renderHook } from '@testing-library/react';
import { useUmlDiagramFocus } from '../../hooks/useUmlDiagramFocus';
import type { UMLRelationship } from '../../utils/ecoreToUml';

const classes = ['A', 'B', 'C', 'D'].map(id => ({ id }));
const relationships: UMLRelationship[] = [
  { id: 'ab', sourceId: 'A', targetId: 'B', type: 'inheritance' },
  { id: 'bc', sourceId: 'B', targetId: 'C', type: 'association' },
  { id: 'cd', sourceId: 'C', targetId: 'D', type: 'composition' },
];

function setup(selectedClassIds: string[] = []) {
  return renderHook(
    props => useUmlDiagramFocus(props),
    { initialProps: { classes, relationships, selectedClassIds } },
  );
}

const ids = (items: ReadonlyArray<{ id: string }>) => items.map(item => item.id);

describe('useUmlDiagramFocus', () => {
  it('reports a type filter while some relationship types are hidden', () => {
    const { result } = setup();
    expect(result.current.typeFilterActive).toBe(false);

    act(() => result.current.showOnlyRelationshipType('inheritance'));
    expect(result.current.typeFilterActive).toBe(true);

    act(() => result.current.showAllRelationshipTypes());
    expect(result.current.typeFilterActive).toBe(false);
  });

  it('shows everything by default', () => {
    const { result } = setup();
    expect(ids(result.current.visibleClasses)).toEqual(['A', 'B', 'C', 'D']);
    expect(ids(result.current.visibleRelationships)).toEqual(['ab', 'bc', 'cd']);
    expect(result.current.highlight).toBeNull();
  });

  it('hides relationships of switched-off types', () => {
    const { result } = setup();
    act(() => result.current.toggleRelationshipType('association'));
    expect(ids(result.current.visibleRelationships)).toEqual(['ab', 'cd']);

    act(() => result.current.showOnlyRelationshipType('inheritance'));
    expect(ids(result.current.visibleRelationships)).toEqual(['ab']);

    act(() => result.current.showAllRelationshipTypes());
    expect(ids(result.current.visibleRelationships)).toEqual(['ab', 'bc', 'cd']);
    act(() => result.current.toggleRelationshipType('association'));
    act(() => result.current.toggleRelationshipType('association'));
    expect(ids(result.current.visibleRelationships)).toEqual(['ab', 'bc', 'cd']);
  });

  it('shows only the focused classes and their neighbors up to the chosen distance', () => {
    const { result } = setup();
    act(() => result.current.focusOnClasses(['A']));
    expect(ids(result.current.visibleClasses)).toEqual(['A', 'B']);
    expect(ids(result.current.visibleRelationships)).toEqual(['ab']);

    act(() => result.current.setFocusHops(2));
    expect(ids(result.current.visibleClasses)).toEqual(['A', 'B', 'C']);

    act(() => result.current.exitFocus());
    expect(result.current.focus).toBeNull();
    expect(result.current.visibleClasses).toHaveLength(4);
  });

  it('follows only visible relationship types in the focus view', () => {
    const { result } = setup();
    act(() => result.current.setFocusHops(3));
    act(() => result.current.showOnlyRelationshipType('inheritance'));
    act(() => result.current.focusOnClasses(['A']));
    expect(ids(result.current.visibleClasses)).toEqual(['A', 'B']);
  });

  it('keeps classes added during the focus view visible and ignores empty focus', () => {
    const { result, rerender } = setup();
    act(() => result.current.focusOnClasses([]));
    expect(result.current.focus).toBeNull();

    act(() => result.current.focusOnClasses(['D']));
    rerender({ classes: [...classes, { id: 'New' }], relationships, selectedClassIds: [] });
    expect(ids(result.current.visibleClasses)).toEqual(['C', 'D', 'New']);

    // When the focused classes are deleted, all classes are shown again.
    rerender({ classes: classes.filter(c => c.id !== 'D'), relationships, selectedClassIds: [] });
    expect(result.current.visibleClasses).toHaveLength(3);
  });

  it('highlights the hovered class, or else the selection, with its neighbors', () => {
    const { result, rerender } = setup(['A']);
    expect(result.current.highlight?.classIds).toEqual(new Set(['A', 'B']));

    act(() => result.current.setHoveredClassId('C'));
    expect(result.current.highlight?.classIds).toEqual(new Set(['C', 'B', 'D']));
    expect(result.current.highlight?.relationshipIds).toEqual(new Set(['bc', 'cd']));

    act(() => result.current.setHoveredClassId(null));
    rerender({ classes, relationships, selectedClassIds: [] });
    expect(result.current.highlight).toBeNull();
  });
});
