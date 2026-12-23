import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CLASSIFIERS } from '../../collaboration/document';
import { ProjectDocument } from '../../collaboration/projectDocument';
import { supertypeRelationshipId } from '../../collaboration/umlEntries';
import type { UMLModel, UMLRelationship } from '../../utils/ecoreToUml';
import { buildDocument, sync } from './testDocuments';
import { addEntries, annotation, builtIn, local, visibility, type ClassifierInput } from './umlTestEntries';

const OTHER_ANNOTATION = annotation('http://other', { keep: 'me' });

/** Car (with an attribute, an operation and a reference to Wheel), Wheel, and Vehicle. */
const CLASSIFIERS_INPUT: ClassifierInput[] = [
  {
    id: 'car',
    name: 'Car',
    description: 'A car.',
    attributes: [{ id: 'doors', name: 'doors', type: builtIn('EInt'), extraChildren: [OTHER_ANNOTATION] }],
    operations: [{ id: 'drive', name: 'drive', returnType: null, parameters: [] }],
    references: [{ id: 'wheels', name: 'wheels', target: local('wheel', 'Wheel'), containment: true, upper: -1 }],
  },
  { id: 'wheel', name: 'Wheel' },
  { id: 'vehicle', name: 'Vehicle' },
];

function project(input: ClassifierInput[] = CLASSIFIERS_INPUT, pkg: { editable?: boolean } = {}): ProjectDocument {
  const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
  addEntries(doc, input, pkg);
  return new ProjectDocument(doc);
}

const shown = (p: ProjectDocument) => p.readUmlModel(12)!.model;
const classifier = (p: ProjectDocument, id: string) => (p.doc.getMap(CLASSIFIERS).get('12') as Y.Map<unknown>).get(id) as Y.Map<unknown>;
const memberMaps = (p: ProjectDocument, classId: string, field: string) =>
  (classifier(p, classId).get(field) as Y.Array<Y.Map<unknown>>).toArray();
const memberMap = (p: ProjectDocument, classId: string, field: string, id: string) =>
  memberMaps(p, classId, field).find(member => member.get('id') === id)!;

/** Changes the panel's model like the user does, and writes the change. Returns what was written. */
function edit(p: ProjectDocument, change: (model: UMLModel) => void): UMLModel {
  const before = shown(p);
  const after = structuredClone(before);
  change(after);
  p.changeUmlModel(12, before, after);
  return after;
}

const cls = (model: UMLModel, id: string) => model.classes.find(c => c.id === id)!;
const rel = (model: UMLModel, id: string) => model.relationships.find(r => r.id === id)!;

describe('writing classes', () => {
  it('writes a rename, flags and description, and shows them as written', () => {
    const p = project();

    const after = edit(p, model => {
      Object.assign(cls(model, 'car'), { name: 'Auto', isAbstract: true, isInterface: true, documentation: 'An auto.' });
    });

    expect(shown(p)).toEqual(after);
  });

  it('writes nothing when a class is moved: each browser keeps its own positions', () => {
    const p = project();
    const before = Y.encodeStateAsUpdate(p.doc);

    edit(p, model => { Object.assign(cls(model, 'car'), { x: 50, y: 60 }); });

    expect(Y.encodeStateAsUpdate(p.doc)).toEqual(before);
  });

  it('adds a class with its members', () => {
    const p = project();

    const after = edit(p, model => {
      model.classes.push({
        id: 'engine',
        name: 'Engine',
        isAbstract: false,
        isInterface: false,
        documentation: 'Makes it go.',
        attributes: [{ id: 'hp', name: 'hp', type: 'Int', visibility: '-', documentation: 'Power.' }],
        operations: [{ id: 'start', name: 'start', returnType: 'Boolean', visibility: '#' }],
        x: 0,
        y: 0,
      });
    });

    expect(shown(p)).toEqual(after);
  });

  it('only marks a deleted class as deleted, and its members as deleted with it', () => {
    const p = project();

    edit(p, model => {
      const car = cls(model, 'car');
      car.deleted = true;
      car.attributes.forEach(attribute => { attribute.deleted = true; });
      car.operations.forEach(operation => { operation.deleted = true; });
      model.relationships.forEach(relationship => {
        if (relationship.sourceId === 'car') relationship.deleted = true;
      });
    });

    expect(cls(shown(p), 'car').deleted).toBe(true);
    expect(classifier(p, 'car').get('softDeleted')).toBe(true);
    expect(classifier(p, 'car').get('softDeletedVia')).toBeNull();
    for (const field of ['attributes', 'operations', 'references']) {
      expect(memberMaps(p, 'car', field).map(m => [m.get('softDeleted'), m.get('softDeletedVia')])).toEqual([[true, 'car']]);
    }
  });

  it('keeps the arrows of other classes to a deleted class', () => {
    const p = project();

    edit(p, model => {
      cls(model, 'wheel').deleted = true;
    });

    expect(memberMap(p, 'car', 'references', 'wheels').get('softDeleted')).not.toBe(true);
    expect(shown(p).relationships).toEqual([
      expect.objectContaining({ id: 'wheels', targetId: 'wheel' }),
    ]);
  });

  it('restores a class with the members deleted with it, and deletes it permanently', () => {
    const p = project();
    edit(p, model => { cls(model, 'wheel').deleted = true; });

    p.restoreUmlClass(12, 'wheel');
    expect(cls(shown(p), 'wheel').deleted).not.toBe(true);

    edit(p, model => { cls(model, 'wheel').deleted = true; });
    p.deleteUmlClassPermanently(12, 'wheel');
    expect(shown(p).classes.map(c => c.id)).not.toContain('wheel');
    expect(memberMaps(p, 'car', 'references').map(m => m.get('id'))).not.toContain('wheels');
  });

  it('restoring a class leaves members that were deleted on their own', () => {
    const p = project();
    edit(p, model => { cls(model, 'car').attributes[0].deleted = true; });
    edit(p, model => { cls(model, 'car').deleted = true; });

    p.restoreUmlClass(12, 'car');

    expect(cls(shown(p), 'car').deleted).not.toBe(true);
    expect(cls(shown(p), 'car').attributes[0].deleted).toBe(true);
    expect(cls(shown(p), 'car').operations[0].deleted).not.toBe(true);
    expect(memberMap(p, 'car', 'attributes', 'doors').toJSON()).toMatchObject({ softDeleted: true, softDeletedVia: null });
  });

  it('does not restore a member while its class is deleted', () => {
    const p = project();
    edit(p, model => { cls(model, 'car').deleted = true; });

    p.restoreUmlMember(12, 'car', 'doors');

    expect(cls(shown(p), 'car').deleted).toBe(true);
    expect(cls(shown(p), 'car').attributes[0].deleted).toBe(true);
  });
});

describe('writing attributes and operations', () => {
  it('adds, changes and deletes attributes, keeping what the panel does not show', () => {
    const p = project();

    const after = edit(p, model => {
      const car = cls(model, 'car');
      Object.assign(car.attributes[0], { name: 'doorCount', type: 'Long', visibility: '-', documentation: 'How many.' });
      car.attributes.push({ id: 'vin', name: 'vin', type: 'String', visibility: '+' });
    });

    expect(shown(p)).toEqual(after);
    expect(memberMap(p, 'car', 'attributes', 'doors').get('extraChildren')).toEqual([OTHER_ANNOTATION, visibility('-')]);

    const afterDelete = edit(p, model => {
      cls(model, 'car').attributes.find(a => a.id === 'vin')!.deleted = true;
    });

    expect(shown(p)).toEqual(afterDelete);
    expect(memberMap(p, 'car', 'attributes', 'vin').toJSON()).toMatchObject({ softDeleted: true, softDeletedVia: null });
  });

  it('takes the visibility annotation away when it is public again', () => {
    const p = project([{ id: 'car', name: 'Car', attributes: [{ id: 'a', name: 'a', type: builtIn('EString'), extraChildren: [visibility('-')] }] }]);

    edit(p, model => { cls(model, 'car').attributes[0].visibility = '+'; });

    expect(memberMap(p, 'car', 'attributes', 'a').get('extraChildren')).toEqual([]);
  });

  it('writes the return type of an operation, none for void', () => {
    const p = project();

    const after = edit(p, model => { cls(model, 'car').operations[0].returnType = 'Double'; });
    expect(shown(p)).toEqual(after);
    expect(memberMap(p, 'car', 'operations', 'drive').get('returnType')).toEqual(builtIn('EDouble'));

    edit(p, model => { cls(model, 'car').operations[0].returnType = 'Void'; });
    expect(memberMap(p, 'car', 'operations', 'drive').get('returnType')).toBeNull();
  });
});

describe('writing arrows', () => {
  it('writes an inheritance arrow as a supertype, which then has the ID of the supertype entry', () => {
    const p = project();

    edit(p, model => {
      model.relationships.push({ id: 'new-arrow', sourceId: 'car', targetId: 'vehicle', type: 'inheritance' });
    });

    expect(classifier(p, 'car').get('supertypes')).toEqual([local('vehicle', 'Vehicle')]);
    expect(rel(shown(p), supertypeRelationshipId('car', 'vehicle'))).toEqual({
      id: supertypeRelationshipId('car', 'vehicle'), sourceId: 'car', targetId: 'vehicle', type: 'inheritance',
    });

    edit(p, model => { model.relationships = model.relationships.filter(r => r.type !== 'inheritance'); });

    expect(classifier(p, 'car').get('supertypes')).toEqual([]);
  });

  it.each<[string, Partial<UMLRelationship>]>([
    ['without multiplicities', {}],
    ['with 0..*', { sourceMultiplicity: '1', targetMultiplicity: '0..*' }],
    ['with *', { sourceMultiplicity: '1', targetMultiplicity: '*' }],
    ['with 0..1', { sourceMultiplicity: '1', targetMultiplicity: '0..1' }],
    ['with 1 and a source end', { sourceMultiplicity: '0..1', targetMultiplicity: '1' }],
    ['with only a source end', { sourceMultiplicity: '2' }],
  ])('adds an association %s and shows it as written', (_, multiplicities) => {
    const p = project();

    const after = edit(p, model => {
      model.relationships.push({ id: 'owner', sourceId: 'wheel', targetId: 'car', type: 'association', label: 'car', ...multiplicities });
    });

    expect(shown(p)).toEqual(after);
  });

  it('names an association without a label after its type and target', () => {
    const p = project();

    edit(p, model => {
      model.relationships.push({ id: 'owner', sourceId: 'wheel', targetId: 'car', type: 'composition' });
    });

    expect(memberMap(p, 'wheel', 'references', 'owner').toJSON()).toMatchObject({ name: 'composition_car', containment: true });
  });

  it('changes the label, kind, target, multiplicities and description of an association', () => {
    const p = project();

    const after = edit(p, model => {
      Object.assign(rel(model, 'wheels'), {
        label: 'parts',
        type: 'association',
        targetId: 'vehicle',
        sourceMultiplicity: '0..1',
        targetMultiplicity: '1..*',
        documentation: 'Its parts.',
      });
    });

    expect(shown(p)).toEqual(after);
    expect(memberMap(p, 'car', 'references', 'wheels').toJSON()).toMatchObject({
      name: 'parts', containment: false, target: local('vehicle', 'Vehicle'), lower: 1, upper: -1,
    });
  });

  it('moves an association whose ends were swapped to its new source class', () => {
    const p = project();

    edit(p, model => { Object.assign(rel(model, 'wheels'), { sourceId: 'wheel', targetId: 'car' }); });

    expect(memberMap(p, 'car', 'references', 'wheels').get('softDeleted')).toBe(true);
    expect(shown(p).relationships).toEqual([
      expect.objectContaining({ id: 'wheels', sourceId: 'car', targetId: 'wheel', deleted: true }),
      expect.objectContaining({ sourceId: 'wheel', targetId: 'car', type: 'composition', label: 'wheels' }),
    ]);
  });

  it('turns a class-typed attribute into a reference when it becomes a composition', () => {
    const p = project([
      { id: 'car', name: 'Car', attributes: [{ id: 'spare', name: 'spare', type: local('wheel', 'Wheel') }] },
      { id: 'wheel', name: 'Wheel' },
    ]);

    edit(p, model => { rel(model, 'spare').type = 'composition'; });

    expect(memberMap(p, 'car', 'attributes', 'spare').get('softDeleted')).toBe(true);
    expect(shown(p).relationships).toEqual([
      expect.objectContaining({ sourceId: 'car', targetId: 'wheel', type: 'composition', label: 'spare' }),
      expect.objectContaining({ id: 'spare', deleted: true }),
    ]);
  });

  it('deletes an association by marking its reference as deleted', () => {
    const p = project();

    edit(p, model => { rel(model, 'wheels').deleted = true; });

    expect(memberMap(p, 'car', 'references', 'wheels').toJSON()).toMatchObject({ softDeleted: true, softDeletedVia: null });
    expect(shown(p).relationships).toEqual([
      expect.objectContaining({ id: 'wheels', deleted: true }),
    ]);
  });
});

describe('writing next to other users', () => {
  /** Two users with the same project. */
  function twoUsers() {
    const alice = project();
    const bob = new ProjectDocument(new Y.Doc());
    sync(alice.doc, bob.doc);
    return { alice, bob };
  }

  const exchange = (a: ProjectDocument, b: ProjectDocument) => {
    sync(a.doc, b.doc);
    sync(b.doc, a.doc);
  };

  it('keeps what another user changed meanwhile in what this user did not change', () => {
    const { alice, bob } = twoUsers();
    const aliceBefore = shown(alice);

    edit(bob, model => { cls(model, 'wheel').name = 'Tire'; });
    exchange(alice, bob);
    // Alice's panel still shows Wheel when she renames Car.
    const aliceAfter = structuredClone(aliceBefore);
    cls(aliceAfter, 'car').name = 'Auto';
    alice.changeUmlModel(12, aliceBefore, aliceAfter);
    exchange(alice, bob);

    expect(shown(alice).classes.map(c => c.name)).toEqual(['Auto', 'Tire', 'Vehicle']);
    expect(shown(bob)).toEqual(shown(alice));
  });

  it('merges changes of one description character by character', () => {
    const { alice, bob } = twoUsers();

    edit(alice, model => { cls(model, 'car').documentation = 'A red car.'; });
    edit(bob, model => { cls(model, 'car').documentation = 'A car!'; });
    exchange(alice, bob);

    expect(cls(shown(alice), 'car').documentation).toBe('A red car!');
    expect(cls(shown(bob), 'car').documentation).toBe('A red car!');
  });

  it('keeps members both users added at the same time', () => {
    const { alice, bob } = twoUsers();

    edit(alice, model => { cls(model, 'wheel').attributes.push({ id: 'size', name: 'size', type: 'Int', visibility: '+' }); });
    edit(bob, model => { cls(model, 'wheel').attributes.push({ id: 'brand', name: 'brand', type: 'String', visibility: '+' }); });
    exchange(alice, bob);

    expect(cls(shown(alice), 'wheel').attributes.map(a => a.id).sort()).toEqual(['brand', 'size']);
  });

  it('keeps an edit of a class another user deleted, so Restore brings it back', () => {
    const { alice, bob } = twoUsers();
    const aliceBefore = shown(alice);

    edit(bob, model => { cls(model, 'wheel').deleted = true; });
    exchange(alice, bob);
    const aliceAfter = structuredClone(aliceBefore);
    cls(aliceAfter, 'wheel').name = 'Tire';
    alice.changeUmlModel(12, aliceBefore, aliceAfter);
    exchange(alice, bob);

    expect(cls(shown(alice), 'wheel')).toMatchObject({ name: 'Tire', deleted: true });
    alice.restoreUmlClass(12, 'wheel');
    expect(cls(shown(alice), 'wheel')).toMatchObject({ name: 'Tire' });
    expect(cls(shown(alice), 'wheel').deleted).not.toBe(true);
  });
});

describe('when nothing may be written', () => {
  it('writes nothing into a metamodel that is not editable', () => {
    const p = project(CLASSIFIERS_INPUT, { editable: false });
    const before = Y.encodeStateAsUpdate(p.doc);

    edit(p, model => { cls(model, 'car').name = 'Auto'; });

    expect(Y.encodeStateAsUpdate(p.doc)).toEqual(before);
  });

  it('writes nothing before the project is loaded', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = new Y.Doc();
    addEntries(doc, CLASSIFIERS_INPUT);
    const p = new ProjectDocument(doc);

    edit(p, model => { cls(model, 'car').name = 'Auto'; });

    expect(cls(shown(p), 'car').name).toBe('Car');
    warn.mockRestore();
  });
});
