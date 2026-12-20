import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import type { UmlDiagramClass } from '../../components/canvas/umlDiagramTypes';
import {
  useUmlDiagramPrimaryEditing,
  type UseUmlDiagramPrimaryEditingOptions,
  type UseUmlDiagramPrimaryEditingResult,
} from '../../hooks/useUmlDiagramPrimaryEditing';
import type { UMLRelationship } from '../../utils/ecoreToUml';

const EMPLOYEE: UmlDiagramClass = {
  id: 'employee',
  name: 'Employee',
  isAbstract: false,
  isInterface: false,
  attributes: [
    { id: 'employee-title', name: 'title', type: 'EString', visibility: '-' },
    { id: 'employee-code', name: 'code', type: 'EInt', visibility: '+' },
  ],
  operations: [
    {
      id: 'employee-calculate', name: 'calculate',
      returnType: 'EVoid', visibility: '+',
    },
    {
      id: 'employee-render', name: 'render',
      returnType: 'EString', visibility: '#',
    },
  ],
  x: 10,
  y: 20,
};

const DEPARTMENT: UmlDiagramClass = {
  id: 'department', name: 'Department',
  isAbstract: false, isInterface: false,
  attributes: [], operations: [],
  x: 300, y: 40,
};

const ASSOCIATION: UMLRelationship = {
  id: 'employee-department', sourceId: 'employee', targetId: 'department',
  type: 'association', label: 'assignedTo',
  sourceMultiplicity: '0..*', targetMultiplicity: '1',
};

const INHERITANCE: UMLRelationship = {
  id: 'department-employee', sourceId: 'department',
  targetId: 'employee', type: 'inheritance',
};

interface HarnessOptions extends Omit<
  UseUmlDiagramPrimaryEditingOptions,
  | 'classes'
  | 'relationships'
  | 'setClasses'
  | 'setRelationships'
  | 'setSelectedClassId'
  | 'setSelectedRelationshipId'
  | 'setConnectSourceId'
> {
  initialClasses: UmlDiagramClass[];
  initialRelationships: UMLRelationship[];
  initialSelectedClassId: string | null;
  initialSelectedRelationshipId: string | null;
  initialConnectSourceId: string | null;
}

interface HistorySnapshot {
  classes: UmlDiagramClass[];
  relationships: UMLRelationship[];
}

function usePrimaryEditingHarness(options: HarnessOptions) {
  const [classes, setClasses] = useState(options.initialClasses);
  const [relationships, setRelationships] = useState(options.initialRelationships);
  const [selectedClassId, setSelectedClassId] = useState(options.initialSelectedClassId);
  const [selectedRelationshipId, setSelectedRelationshipId] = useState(
    options.initialSelectedRelationshipId,
  );
  const [connectSourceId, setConnectSourceId] = useState(options.initialConnectSourceId);
  const recordSnapshotsRef = useRef<HistorySnapshot[]>([]);
  const editing = useUmlDiagramPrimaryEditing({
    classes,
    relationships,
    setClasses,
    setRelationships,
    setSelectedClassId,
    setSelectedRelationshipId,
    setConnectSourceId,
    recordChange: () => {
      recordSnapshotsRef.current.push(structuredClone({ classes, relationships }));
      options.recordChange();
    },
    containerRef: options.containerRef,
    getCurrentViewport: options.getCurrentViewport,
    getCurrentLayoutOffset: options.getCurrentLayoutOffset,
    reservedClassNames: options.reservedClassNames,
    onClassNameRejected: options.onClassNameRejected,
  });
  return {
    ...editing, classes, relationships,
    selectedClassId, selectedRelationshipId, connectSourceId,
    recordSnapshots: recordSnapshotsRef.current,
  };
}

function makeOptions(
  overrides: Partial<HarnessOptions> = {},
): HarnessOptions {
  return {
    initialClasses: [EMPLOYEE, DEPARTMENT],
    initialRelationships: [ASSOCIATION, INHERITANCE],
    initialSelectedClassId: null,
    initialSelectedRelationshipId: null,
    initialConnectSourceId: null,
    recordChange: vi.fn(),
    containerRef: { current: null },
    getCurrentViewport: vi.fn(() => ({ x: 0, y: 0, scale: 1 })),
    getCurrentLayoutOffset: vi.fn(() => ({ offsetX: 0, offsetY: 0 })),
    ...overrides,
  };
}

function renderPrimaryEditing(overrides: Partial<HarnessOptions> = {}) {
  const options = makeOptions(overrides);
  const view = renderHook(
    (hookOptions: HarnessOptions) => usePrimaryEditingHarness(hookOptions),
    { initialProps: options },
  );
  return {
    options,
    ...view,
  };
}

function classById(
  classes: readonly UmlDiagramClass[],
  classId: string,
): UmlDiagramClass {
  const classItem = classes.find(candidate => candidate.id === classId);
  if (!classItem) throw new Error(`Missing class ${classId}`);
  return classItem;
}

function relationshipById(
  relationships: readonly UMLRelationship[],
  relationshipId: string,
): UMLRelationship {
  const relationship = relationships.find(candidate => candidate.id === relationshipId);
  if (!relationship) throw new Error(`Missing relationship ${relationshipId}`);
  return relationship;
}

function perform<T>(command: () => T): T {
  let value!: T;
  act(() => {
    value = command();
  });
  return value;
}

function expectedAssociation(
  id: string, sourceId = 'employee', targetId = 'department',
): UMLRelationship {
  return {
    id, sourceId, targetId, type: 'association',
    sourceMultiplicity: '1', targetMultiplicity: '0..1',
  };
}

type MemberKind = 'attribute' | 'operation';

const MEMBER_CASES = [
  { kind: 'attribute', label: 'attributes' },
  { kind: 'operation', label: 'operations' },
] as const;

function membersOf(classItem: UmlDiagramClass, kind: MemberKind) {
  return kind === 'attribute' ? classItem.attributes : classItem.operations;
}

function addMember(editing: UseUmlDiagramPrimaryEditingResult, kind: MemberKind) {
  if (kind === 'attribute') editing.addAttribute('employee');
  else editing.addOperation('employee');
}

function saveMember(
  editing: UseUmlDiagramPrimaryEditingResult,
  kind: MemberKind, memberId: string, name: string, type: string,
  visibility: '+' | '-' | '#',
) {
  if (kind === 'attribute') {
    editing.saveAttribute('employee', memberId, name, type, visibility);
  } else {
    editing.saveOperation('employee', memberId, name, type, visibility);
  }
}

function deleteMember(
  editing: UseUmlDiagramPrimaryEditingResult, kind: MemberKind, memberId: string,
) {
  if (kind === 'attribute') editing.deleteAttribute('employee', memberId);
  else editing.deleteOperation('employee', memberId);
}

function savedMember(kind: MemberKind, duplicate: boolean) {
  if (kind === 'attribute') {
    return duplicate
      ? { id: 'employee-title', name: 'code2', type: 'Int', visibility: '#' }
      : { id: 'employee-code', name: 'code', type: 'Int', visibility: '-' };
  }
  return duplicate
    ? { id: 'employee-calculate', name: 'render2', returnType: 'Int', visibility: '-' }
    : { id: 'employee-render', name: 'render', returnType: 'String', visibility: '+' };
}

describe('useUmlDiagramPrimaryEditing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('constructs and cancels normalized name, attribute, and operation edit sessions', () => {
    const { result } = renderPrimaryEditing();

    perform(() => result.current.startNameEdit('employee'));
    expect(result.current.edit).toEqual({
      classId: 'employee', kind: 'name', val: 'Employee',
    });
    perform(result.current.cancelEdit);
    expect(result.current.edit).toBeNull();

    perform(() => result.current.startAttributeEdit('employee', 'employee-title'));
    expect(result.current.edit).toEqual({
      classId: 'employee', kind: 'attr', attrId: 'employee-title',
      name: 'title', type: 'String', visibility: '-',
    });
    perform(result.current.cancelEdit);

    perform(() => result.current.startOperationEdit('employee', 'employee-calculate'));
    expect(result.current.edit).toEqual({
      classId: 'employee', kind: 'op', opId: 'employee-calculate',
      name: 'calculate', returnType: 'Void', visibility: '+',
    });
  });

  it('flushes a prior edit before starting the next edit session', () => {
    const { result, options } = renderPrimaryEditing();

    perform(() => result.current.startAttributeEdit('employee', 'employee-title'));
    perform(() => result.current.changeEdit({
      classId: 'employee', kind: 'attr', attrId: 'employee-title',
      name: 'renamed', type: 'Int', visibility: '#',
    }));
    perform(() => result.current.startOperationEdit('employee', 'employee-calculate'));

    expect(classById(result.current.classes, 'employee').attributes[0])
      .toMatchObject({ name: 'renamed', type: 'Int', visibility: '#' });
    expect(options.recordChange).toHaveBeenCalledTimes(1);
    expect(result.current.edit).toEqual(expect.objectContaining({
      kind: 'op',
      opId: 'employee-calculate',
    }));
  });

  it('blurs an active editable element and only direct-flushes afterward', () => {
    const { result, options } = renderPrimaryEditing();
    perform(() => result.current.startNameEdit('employee'));
    perform(() => result.current.changeEdit({
      classId: 'employee', kind: 'name', val: 'Temporary Employee',
    }));
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const blurSpy = vi.spyOn(input, 'blur');

    perform(result.current.flushPendingEdit);
    expect(blurSpy).toHaveBeenCalledTimes(1);
    expect(options.recordChange).not.toHaveBeenCalled();
    expect(result.current.edit).not.toBeNull();

    perform(result.current.flushPendingEdit);
    expect(options.recordChange).toHaveBeenCalledTimes(1);
    expect(result.current.edit).toBeNull();
    expect(classById(result.current.classes, 'employee').name)
      .toBe('Temporary Employee');
  });

  it('closes a blank inline name without recording or renaming', () => {
    const { result, options } = renderPrimaryEditing();
    perform(() => result.current.startNameEdit('employee'));
    perform(() => result.current.saveName('employee', '   '));

    expect(result.current.edit).toBeNull();
    expect(options.recordChange).not.toHaveBeenCalled();
    expect(result.current.classes).toEqual([EMPLOYEE, DEPARTMENT]);
  });

  it('renames a class without changing its id, members, or relationships', () => {
    const { result, options } = renderPrimaryEditing({
      initialSelectedClassId: 'employee',
      initialConnectSourceId: 'employee',
    });
    const departmentBefore = result.current.classes[1];

    perform(() => result.current.saveName('employee', '  Renamed Employee  '));

    const renamed = classById(result.current.classes, 'employee');
    expect(renamed).toMatchObject({
      id: 'employee',
      name: 'Renamed Employee',
      attributes: [
        expect.objectContaining({ id: 'employee-title' }),
        expect.objectContaining({ id: 'employee-code' }),
      ],
      operations: [
        expect.objectContaining({ id: 'employee-calculate' }),
        expect.objectContaining({ id: 'employee-render' }),
      ],
    });
    expect(result.current.classes[1]).toBe(departmentBefore);
    expect(relationshipById(
      result.current.relationships,
      'employee-department',
    )).toMatchObject({ sourceId: 'employee' });
    expect(relationshipById(
      result.current.relationships,
      'department-employee',
    )).toMatchObject({ targetId: 'employee' });
    expect(result.current.selectedClassId).toBe('employee');
    expect(result.current.connectSourceId).toBe('employee');
    expect(options.recordChange).toHaveBeenCalledTimes(1);
  });

  it.each(MEMBER_CASES)(
    'adds uniquely named $label with a fixed id and edit state',
    ({ kind }) => {
      const { result, options } = renderPrimaryEditing();

      perform(() => addMember(result.current, kind));
      const employee = () => classById(result.current.classes, 'employee');
      const first = membersOf(employee(), kind)[2];
      expect(first).toEqual(expect.objectContaining(
        kind === 'attribute'
          ? { name: 'attribute', type: 'String', visibility: '+' as const }
          : { name: 'operation', returnType: 'Void', visibility: '+' as const },
      ));
      expect(first.id).not.toMatch(/^employee-/);
      expect(result.current.edit).toEqual(expect.objectContaining({
        kind: kind === 'attribute' ? 'attr' : 'op',
        [kind === 'attribute' ? 'attrId' : 'opId']: first.id,
      }));

      perform(result.current.cancelEdit);
      perform(() => addMember(result.current, kind));
      const second = membersOf(employee(), kind)[3];
      expect(second.id).not.toBe(first.id);
      expect(membersOf(employee(), kind)[2].id).toBe(first.id);
      expect(second).toEqual(expect.objectContaining(
        kind === 'attribute'
          ? { name: 'attribute2', type: 'String', visibility: '+' as const }
          : { name: 'operation2', returnType: 'Void', visibility: '+' as const },
      ));
      expect(options.recordChange).toHaveBeenCalledTimes(2);
    },
  );

  it.each(MEMBER_CASES)(
    'saves duplicate and blank $label, deletes only the target, and records exactly',
    ({ kind }) => {
      const { result, options } = renderPrimaryEditing();
      const departmentBefore = result.current.classes[1];
      const isAttribute = kind === 'attribute';
      const firstId = isAttribute ? 'employee-title' : 'employee-calculate';
      const secondId = isAttribute ? 'employee-code' : 'employee-render';
      const employee = () => classById(result.current.classes, 'employee');

      perform(() => saveMember(
        result.current,
        kind,
        firstId,
        isAttribute ? ' code ' : ' render ',
        ' EInt ',
        isAttribute ? '#' : '-',
      ));
      expect(membersOf(employee(), kind)[0]).toEqual(savedMember(kind, true));

      perform(() => saveMember(
        result.current,
        kind,
        secondId,
        '   ',
        '   ',
        isAttribute ? '-' : '+',
      ));
      expect(membersOf(employee(), kind)[1]).toEqual(savedMember(kind, false));

      perform(() => deleteMember(result.current, kind, firstId));
      expect(membersOf(employee(), kind))
        .toEqual([expect.objectContaining({ id: secondId })]);
      expect(result.current.classes[1]).toBe(departmentBefore);
      expect(options.recordChange).toHaveBeenCalledTimes(3);
    },
  );

  it('preserves panel update timing for blank, boolean, and rename patches', () => {
    const { result, options } = renderPrimaryEditing({
      initialSelectedClassId: 'employee',
      initialConnectSourceId: 'employee',
    });

    perform(() => result.current.updateClass('employee', { name: '   ' }));
    expect(result.current.classes).toEqual([EMPLOYEE, DEPARTMENT]);
    expect(options.recordChange).toHaveBeenCalledTimes(1);

    perform(() => result.current.updateClass('employee', { isAbstract: true }));
    perform(() => result.current.updateClass('employee', { isInterface: true }));
    expect(classById(result.current.classes, 'employee')).toMatchObject({
      isAbstract: true, isInterface: true,
    });

    perform(() => result.current.updateClass('employee', {
      name: ' Team Lead ',
      isAbstract: false,
    }));
    expect(classById(result.current.classes, 'employee')).toMatchObject({
      id: 'employee',
      name: 'Team Lead',
      isAbstract: false,
      isInterface: true,
    });
    expect(result.current.selectedClassId).toBe('employee');
    expect(result.current.connectSourceId).toBe('employee');
    expect(options.recordChange).toHaveBeenCalledTimes(4);
  });

  it('keeps the old name when another class or a type of the file has the new one', () => {
    const onClassNameRejected = vi.fn();
    const { result, options } = renderPrimaryEditing({
      reservedClassNames: ['Color'],
      onClassNameRejected,
    });

    perform(() => result.current.saveName('employee', 'department'));
    perform(() => result.current.updateClass('employee', { name: 'Department' }));
    perform(() => result.current.updateClass('employee', { name: 'color' }));

    expect(result.current.classes).toEqual([EMPLOYEE, DEPARTMENT]);
    expect(onClassNameRejected.mock.calls).toEqual([['department'], ['Department'], ['color']]);
    expect(options.recordChange).not.toHaveBeenCalled();
  });

  it('gives a new class a free name that no type of the file has and no file element', () => {
    const { result } = renderPrimaryEditing({ reservedClassNames: ['NewClass'] });

    perform(result.current.addClass);

    expect(result.current.classes.at(-1)).toMatchObject({ name: 'NewClass1', originId: '' });
  });

  it('deletes a class with its relationships and conditionally clears owned state', () => {
    const { result, options } = renderPrimaryEditing({
      initialSelectedClassId: 'employee',
      initialSelectedRelationshipId: 'employee-department',
      initialConnectSourceId: 'employee',
    });
    perform(() => result.current.startAttributeEdit('employee', 'employee-title'));
    perform(() => result.current.deleteClass('employee'));

    expect(result.current.classes).toEqual([DEPARTMENT]);
    expect(result.current.relationships).toEqual([]);
    expect(result.current.selectedClassId).toBeNull();
    expect(result.current.connectSourceId).toBeNull();
    expect(result.current.edit).toBeNull();
    expect(result.current.selectedRelationshipId).toBe('employee-department');
    expect(options.recordChange).toHaveBeenCalledTimes(1);
  });

  it('adds and removes several supertypes without replacing the others', () => {
    const incoming: UMLRelationship = {
      id: 'company-department-inheritance', sourceId: 'company',
      targetId: 'department', type: 'inheritance',
    };
    const { result, options } = renderPrimaryEditing({
      initialRelationships: [ASSOCIATION, INHERITANCE, incoming],
    });

    expect(result.current.getInheritanceParentIds('department')).toEqual(['employee']);
    expect(result.current.getInheritanceParentIds('employee')).toEqual([]);

    perform(() => result.current.addInheritanceParent('department', 'company'));
    expect(result.current.getInheritanceParentIds('department')).toEqual(['employee', 'company']);
    expect(result.current.relationships).toContainEqual(ASSOCIATION);
    expect(result.current.relationships).toContainEqual(incoming);
    expect(result.current.relationships).toContainEqual(INHERITANCE);

    perform(() => result.current.addInheritanceParent('department', 'employee'));
    perform(() => result.current.addInheritanceParent('department', 'department'));
    expect(result.current.getInheritanceParentIds('department')).toEqual(['employee', 'company']);

    perform(() => result.current.removeInheritanceParent('department', 'employee'));
    expect(result.current.getInheritanceParentIds('department')).toEqual(['company']);
    expect(result.current.relationships).toContainEqual(ASSOCIATION);
    expect(result.current.relationships).toContainEqual(incoming);
    expect(options.recordChange).toHaveBeenCalledTimes(2);
  });

  it('adds fallback and viewport-centered classes with unique names and selection', () => {
    const {
      result: fallbackResult,
      options: fallbackOptions,
      unmount: unmountFallback,
    } = renderPrimaryEditing();
    perform(fallbackResult.current.addClass);
    perform(fallbackResult.current.addClass);

    const added = fallbackResult.current.classes.slice(-2);
    expect(added.map(({ id: _id, ...rest }) => rest)).toEqual([
      {
        name: 'NewClass', originId: '',
        isAbstract: false, isInterface: false,
        attributes: [], operations: [],
        x: 200, y: 120,
      },
      {
        name: 'NewClass1', originId: '',
        isAbstract: false, isInterface: false,
        attributes: [], operations: [],
        x: 200, y: 120,
      },
    ]);
    expect(added[0].id).not.toBe(added[1].id);
    expect(added[0].id).not.toBe('NewClass');
    expect(fallbackResult.current.selectedClassId).toBe(added[1].id);
    expect(fallbackOptions.getCurrentViewport).toHaveBeenCalledTimes(2);
    expect(fallbackOptions.getCurrentLayoutOffset).toHaveBeenCalledTimes(2);
    unmountFallback();

    const container = document.createElement('section');
    Object.defineProperties(container, {
      clientWidth: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 800 },
    });
    const { result: centeredResult } = renderPrimaryEditing({
      containerRef: { current: container },
      getCurrentViewport: vi.fn(() => ({ x: 20, y: 30, scale: 2 })),
      getCurrentLayoutOffset: vi.fn(() => ({ offsetX: 100, offsetY: 80 })),
    });
    perform(centeredResult.current.addClass);
    expect(centeredResult.current.classes.find(classItem => classItem.name === 'NewClass'))
      .toMatchObject({ x: -4, y: 33 });
  });

  it('records once per class drag gesture', () => {
    const { result, options } = renderPrimaryEditing();
    const departmentBefore = result.current.classes[1];

    perform(result.current.beginClassDrag);
    perform(() => result.current.moveClass('employee', 30, 40));
    perform(() => result.current.moveClass('employee', 50, 60));
    perform(result.current.finishClassDrag);

    expect(classById(result.current.classes, 'employee'))
      .toMatchObject({ x: 50, y: 60 });
    expect(result.current.classes[1]).toBe(departmentBefore);
    expect(options.recordChange).toHaveBeenCalledTimes(1);

    perform(result.current.beginClassDrag);
    perform(() => result.current.moveClass('employee', 70, 80));
    perform(result.current.finishClassDrag);
    expect(options.recordChange).toHaveBeenCalledTimes(2);
  });

  it('rejects self and duplicate relationships without history', () => {
    const { result, options } = renderPrimaryEditing();
    expect(perform(() => result.current.addRelationship(
      'employee',
      'employee',
    ))).toBe(false);
    expect(perform(() => result.current.addRelationship(
      'employee',
      'department',
    ))).toBe(false);
    expect(options.recordChange).not.toHaveBeenCalled();
  });

  it('creates a relationship with exact defaults and selection', () => {
    const { result, options } = renderPrimaryEditing({
      initialRelationships: [],
    });
    expect(perform(() => result.current.addRelationship('employee', 'department')))
      .toBe(true);
    const created = result.current.relationships[0];
    expect(result.current.relationships).toEqual([expectedAssociation(created.id)]);
    expect(created.id).not.toMatch(/^rel-/);
    expect(result.current.selectedRelationshipId).toBe(created.id);
    expect(options.recordChange).toHaveBeenCalledTimes(1);
  });

  it('allows reverse associations and ignores other edge types when checking duplicates', () => {
    const { result, options } = renderPrimaryEditing();
    expect(perform(() => result.current.addRelationship('department', 'employee')))
      .toBe(true);
    const created = result.current.relationships.at(-1)!;
    expect(result.current.relationships).toContainEqual(
      expectedAssociation(created.id, 'department', 'employee'),
    );
    expect(options.recordChange).toHaveBeenCalledTimes(1);
  });

  it('records pre-mutation snapshots before applying member and relationship changes', () => {
    const { result } = renderPrimaryEditing({
      initialRelationships: [],
    });

    perform(() => result.current.addAttribute('employee'));
    expect(result.current.recordSnapshots[0]).toEqual({
      classes: [EMPLOYEE, DEPARTMENT], relationships: [],
    });

    const classesAfterAttribute = result.current.classes;
    perform(() => result.current.addRelationship('employee', 'department'));
    const created = result.current.relationships[0];
    expect(result.current.recordSnapshots[1]).toEqual({
      classes: classesAfterAttribute, relationships: [],
    });

    perform(() => result.current.updateRelationship(created.id, {
      label: 'manages',
    }));
    expect(result.current.recordSnapshots[2].relationships)
      .toEqual([expectedAssociation(created.id)]);

    perform(() => result.current.deleteRelationship(created.id));
    expect(result.current.recordSnapshots[3].relationships).toEqual([
      expect.objectContaining({ id: created.id, label: 'manages' }),
    ]);
  });

  it('updates and deletes relationships while preserving fields and selection cleanup', () => {
    const { result, options } = renderPrimaryEditing({
      initialSelectedRelationshipId: 'employee-department',
    });
    const inheritanceBefore = result.current.relationships[1];

    perform(() => result.current.updateRelationship(
      'employee-department',
      { label: 'manages', targetMultiplicity: '0..1' },
    ));
    expect(relationshipById(
      result.current.relationships,
      'employee-department',
    )).toEqual({
      ...ASSOCIATION,
      label: 'manages', targetMultiplicity: '0..1',
    });
    expect(result.current.relationships[1]).toBe(inheritanceBefore);

    perform(() => result.current.deleteRelationship('employee-department'));
    expect(result.current.relationships).toEqual([INHERITANCE]);
    expect(result.current.selectedRelationshipId).toBeNull();
    expect(options.recordChange).toHaveBeenCalledTimes(2);
  });
});
