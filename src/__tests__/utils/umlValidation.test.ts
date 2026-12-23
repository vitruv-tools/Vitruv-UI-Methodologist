import { validateUmlModel } from '../../utils/umlValidation';

describe('validateUmlModel', () => {
  it('warns on duplicate class names', () => {
    const issues = validateUmlModel({
      classes: [
        { id: 'A', name: 'Foo', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0 },
        { id: 'B', name: 'foo', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0 },
      ],
      relationships: [],
    });
    expect(issues.some(i => i.message.includes('Duplicate class name'))).toBe(true);
  });

  it('errors on self-referential connections', () => {
    const issues = validateUmlModel({
      classes: [
        { id: 'A', name: 'A', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0 },
      ],
      relationships: [{ id: 'r1', sourceId: 'A', targetId: 'A', type: 'association' }],
    });
    expect(issues.some(i => i.severity === 'error')).toBe(true);
  });

  it('warns when a live connection points to a deleted class', () => {
    const issues = validateUmlModel({
      classes: [
        { id: 'car', name: 'Car', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0 },
        { id: 'wheel', name: 'Wheel', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0, deleted: true },
      ],
      relationships: [{ id: 'wheels', sourceId: 'car', targetId: 'wheel', type: 'composition' }],
    });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        message: 'A connection points to deleted class "Wheel"',
      }),
    ]);
  });
});
