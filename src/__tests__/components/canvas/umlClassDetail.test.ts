import {
  getUmlZoomTier,
  resolveUmlClassDetail,
  toggleUmlClassCollapsed,
} from '../../../components/canvas/umlClassDetail';
import { getUmlClassBoxHeight } from '../../../components/canvas/umlDiagramLayoutGeometry';
import {
  UML_CLASS_NAME_SECTION_HEIGHT,
  UML_CLASS_STEREOTYPE_SECTION_HEIGHT,
} from '../../../components/canvas/umlDiagramClassMetrics';
import type { UmlDiagramClass } from '../../../components/canvas/umlDiagramTypes';

const person: UmlDiagramClass = {
  id: 'Person',
  name: 'Person',
  isAbstract: false,
  isInterface: false,
  attributes: [
    { id: 'a1', name: 'name', type: 'String', visibility: '+' },
    { id: 'a2', name: 'age', type: 'Int', visibility: '+' },
  ],
  operations: [{ id: 'o1', name: 'greet', returnType: 'Void', visibility: '+' }],
  x: 0,
  y: 0,
};

describe('getUmlZoomTier', () => {
  it('shows full boxes, then names, then plain shapes when zooming out', () => {
    expect(getUmlZoomTier(1)).toBe('full');
    expect(getUmlZoomTier(0.5)).toBe('full');
    expect(getUmlZoomTier(0.49)).toBe('names');
    expect(getUmlZoomTier(0.25)).toBe('names');
    expect(getUmlZoomTier(0.2)).toBe('shapes');
  });
});

describe('class detail overrides', () => {
  it('uses the diagram-wide level unless a class overrides it', () => {
    expect(resolveUmlClassDetail('A', 'attributes', {})).toBe('attributes');
    expect(resolveUmlClassDetail('A', 'attributes', { A: 'names' })).toBe('names');
  });

  it('collapses and expands a class and drops overrides equal to the level', () => {
    const collapsed = toggleUmlClassCollapsed({}, 'A', 'all');
    expect(collapsed).toEqual({ A: 'names' });
    expect(toggleUmlClassCollapsed(collapsed, 'A', 'all')).toEqual({});
    expect(toggleUmlClassCollapsed({}, 'A', 'names')).toEqual({ A: 'all' });
    expect(toggleUmlClassCollapsed({ B: 'names' }, 'A', 'attributes')).toEqual({ A: 'names', B: 'names' });
  });
});

describe('getUmlClassBoxHeight per level of detail', () => {
  it('gets smaller with less detail', () => {
    const all = getUmlClassBoxHeight(person, 'all');
    const attributes = getUmlClassBoxHeight(person, 'attributes');
    const names = getUmlClassBoxHeight(person, 'names');
    expect(getUmlClassBoxHeight(person)).toBe(all);
    expect(attributes).toBeLessThan(all);
    expect(names).toBeLessThan(attributes);
    expect(names).toBe(UML_CLASS_NAME_SECTION_HEIGHT);
  });

  it('leaves out the Add rows of read-only boxes', () => {
    const addRow = 22;
    expect(getUmlClassBoxHeight(person, 'attributes', false))
      .toBe(getUmlClassBoxHeight(person, 'attributes') - addRow);
    expect(getUmlClassBoxHeight(person, 'names', false)).toBe(getUmlClassBoxHeight(person, 'names'));
  });

  it('keeps the stereotype line of abstract classes when only names are shown', () => {
    expect(getUmlClassBoxHeight({ ...person, isAbstract: true }, 'names'))
      .toBe(UML_CLASS_STEREOTYPE_SECTION_HEIGHT);
  });
});
