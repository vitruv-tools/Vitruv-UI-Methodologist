import type { UMLClass, UMLRelationship } from '../../utils/ecoreToUml';
import { checkMultiplicity, validateUmlModel } from '../../utils/umlValidation';

function cls(id: string, name = id, extra: Partial<UMLClass> = {}): UMLClass {
  return { id, name, isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0, ...extra };
}

function rel(id: string, sourceId: string, targetId: string, extra: Partial<UMLRelationship> = {}): UMLRelationship {
  return { id, sourceId, targetId, type: 'association', ...extra };
}

describe('validateUmlModel', () => {
  it('returns no issues for a valid model', () => {
    expect(validateUmlModel({
      classes: [cls('A'), cls('B')],
      relationships: [rel('r', 'A', 'B', { label: 'b', targetMultiplicity: '0..*' })],
    })).toEqual([]);
  });

  it('warns on duplicate class names and points at the class', () => {
    const issues = validateUmlModel({ classes: [cls('A', 'Foo'), cls('B', 'foo')], relationships: [] });
    expect(issues).toEqual([expect.objectContaining({
      message: 'Duplicate class name "foo"',
      target: { kind: 'class', classId: 'B' },
    })]);
  });

  it('reports an empty class name as an error', () => {
    const issues = validateUmlModel({ classes: [cls('A', '  ')], relationships: [] });
    expect(issues).toEqual([expect.objectContaining({ severity: 'error', target: { kind: 'class', classId: 'A' } })]);
  });

  it('allows self-references such as Node.children: Node', () => {
    const issues = validateUmlModel({
      classes: [cls('node', 'Node')],
      relationships: [rel('children', 'node', 'node', { label: 'children', type: 'composition', targetMultiplicity: '0..*' })],
    });
    expect(issues).toEqual([]);
  });

  it('does not reject non-primitive attribute types such as enums', () => {
    const issues = validateUmlModel({
      classes: [cls('A', 'A', { attributes: [{ id: 'a1', name: 'color', type: 'Color', visibility: '+' }] })],
      relationships: [],
    });
    expect(issues).toEqual([]);
  });

  it('warns on duplicate attribute names and points at the attribute', () => {
    const issues = validateUmlModel({
      classes: [cls('A', 'A', {
        attributes: [
          { id: 'a1', name: 'name', type: 'String', visibility: '+' },
          { id: 'a2', name: 'Name', type: 'String', visibility: '+' },
          { id: 'a3', name: 'name', type: 'String', visibility: '+', deleted: true },
        ],
      })],
      relationships: [],
    });
    expect(issues).toEqual([expect.objectContaining({
      message: 'Class "A": duplicate attribute "Name"',
      target: { kind: 'attribute', classId: 'A', memberId: 'a2' },
    })]);
  });

  it('warns on duplicate reference names within a class', () => {
    const issues = validateUmlModel({
      classes: [cls('A'), cls('B'), cls('C')],
      relationships: [
        rel('r1', 'A', 'B', { label: 'items' }),
        rel('r2', 'A', 'C', { label: 'items' }),
        rel('r3', 'B', 'C', { label: 'items' }),
      ],
    });
    expect(issues).toEqual([expect.objectContaining({
      message: 'Class "A": duplicate reference "items"',
      target: { kind: 'relationship', relationshipId: 'r2', classId: 'A' },
    })]);
  });

  it('warns when a reference has the same name as an attribute', () => {
    const issues = validateUmlModel({
      classes: [cls('A', 'A', { attributes: [{ id: 'a1', name: 'b', type: 'String', visibility: '+' }] }), cls('B')],
      relationships: [rel('r1', 'A', 'B', { label: 'b' })],
    });
    expect(issues.map(i => i.message)).toEqual(['Class "A": reference "b" has the same name as an attribute']);
  });

  it('errors when the lower bound is greater than the upper bound', () => {
    const issues = validateUmlModel({
      classes: [cls('A'), cls('B')],
      relationships: [rel('r1', 'A', 'B', { label: 'bs', targetMultiplicity: '3..2' })],
    });
    expect(issues).toEqual([expect.objectContaining({
      severity: 'error',
      message: 'Reference A.bs: target lower bound 3 is greater than upper bound 2 (3..2)',
      target: { kind: 'relationship', relationshipId: 'r1', classId: 'A' },
    })]);
  });

  it('warns when a live connection points to a deleted class', () => {
    const issues = validateUmlModel({
      classes: [cls('car', 'Car'), cls('wheel', 'Wheel', { deleted: true })],
      relationships: [rel('wheels', 'car', 'wheel', { type: 'composition', label: 'wheels' })],
    });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        message: 'Reference Car.wheels points to deleted class "Wheel"',
      }),
    ]);
  });

  it('errors when a reference points to a missing class', () => {
    const issues = validateUmlModel({
      classes: [cls('A')],
      relationships: [rel('r1', 'A', 'gone', { label: 'x' })],
    });
    expect(issues).toEqual([expect.objectContaining({ severity: 'error', message: 'Reference A.x points to a missing class' })]);
  });

  it('errors on references to classes that do not exist, until such a class is added', () => {
    const car = cls('car', 'Car', {
      brokenReferences: [
        { kind: 'supertype', name: '', targetName: 'Vehicle' },
        { kind: 'attribute', name: 'home', targetName: 'Address' },
        { kind: 'reference', name: 'wheels', targetName: 'Wheel' },
      ],
    });
    const issues = validateUmlModel({ classes: [car], relationships: [] });
    expect(issues.map(i => i.message)).toEqual([
      'Class "Car" inherits from missing class "Vehicle"',
      'Attribute Car.home has the missing type "Address"',
      'Reference Car.wheels points to missing class "Wheel"',
    ]);
    expect(issues[0]).toMatchObject({ severity: 'error', target: { kind: 'class', classId: 'car' } });

    const added = [cls('v', 'Vehicle'), cls('a', 'Address'), cls('w', 'Wheel')];
    expect(validateUmlModel({ classes: [car, ...added], relationships: [] })).toEqual([]);
  });

  it('ignores deleted relationships', () => {
    const issues = validateUmlModel({
      classes: [cls('A')],
      relationships: [rel('r1', 'A', 'gone', { deleted: true, targetMultiplicity: '3..2' })],
    });
    expect(issues).toEqual([]);
  });

  it('reports inheritance cycles once', () => {
    const issues = validateUmlModel({
      classes: [cls('A'), cls('B'), cls('C')],
      relationships: [
        rel('i1', 'A', 'B', { type: 'inheritance' }),
        rel('i2', 'B', 'C', { type: 'inheritance' }),
        rel('i3', 'C', 'A', { type: 'inheritance' }),
      ],
    });
    expect(issues).toEqual([expect.objectContaining({
      severity: 'error',
      message: 'Inheritance cycle: A → B → C → A',
    })]);
  });

  it('reports a cycle once when a class inherits from the same parent twice', () => {
    const issues = validateUmlModel({
      classes: [cls('A'), cls('B')],
      relationships: [
        rel('i1', 'A', 'B', { type: 'inheritance' }),
        rel('i2', 'B', 'A', { type: 'inheritance' }),
        rel('i3', 'B', 'A', { type: 'inheritance' }),
      ],
    });
    expect(issues.map(i => i.message)).toEqual(['Inheritance cycle: A → B → A']);
  });

  it('does not report a class that is inherited over two paths', () => {
    const issues = validateUmlModel({
      classes: [cls('A'), cls('B'), cls('C'), cls('D')],
      relationships: [
        rel('i1', 'A', 'B', { type: 'inheritance' }),
        rel('i2', 'A', 'C', { type: 'inheritance' }),
        rel('i3', 'B', 'D', { type: 'inheritance' }),
        rel('i4', 'C', 'D', { type: 'inheritance' }),
      ],
    });
    expect(issues).toEqual([]);
  });

  it('warns on duplicate operation names', () => {
    const operation = { name: 'run', returnType: 'void', visibility: '+' as const };
    const issues = validateUmlModel({
      classes: [cls('A', 'A', { operations: [{ ...operation, id: 'o1' }, { ...operation, id: 'o2' }] })],
      relationships: [],
    });
    expect(issues).toEqual([expect.objectContaining({
      message: 'Class "A": duplicate operation "run"',
      target: { kind: 'operation', classId: 'A', memberId: 'o2' },
    })]);
  });

  it('reports a class that inherits from itself', () => {
    const issues = validateUmlModel({
      classes: [cls('A')],
      relationships: [rel('i1', 'A', 'A', { type: 'inheritance' })],
    });
    expect(issues.map(i => i.message)).toEqual(['Class "A" inherits from itself']);
  });
});

describe('checkMultiplicity', () => {
  it.each(['', '1', '0..1', '0..*', '1..*', '*', '[2..5]', '2..2'])('accepts %s', value => {
    expect(checkMultiplicity(value)).toBeNull();
  });

  it.each([
    ['3..2', 'greater than upper bound'],
    ['abc', 'not a valid multiplicity'],
    ['1..x', 'not a valid multiplicity'],
    ['-1..2', 'negative'],
    ['0..0', 'upper bound is 0'],
  ])('rejects %s', (value, message) => {
    expect(checkMultiplicity(value)).toContain(message);
  });
});
