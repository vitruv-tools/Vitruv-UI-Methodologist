import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readUmlEntries, supertypeRelationshipId } from '../../collaboration/umlEntries';
import { ecoreToUml, type UMLModel } from '../../utils/ecoreToUml';
import { annotation, builtIn, ECORE, entries, local, visibility } from './umlTestEntries';

const read = (doc: Y.Doc) => readUmlEntries(doc, 12)!;

describe('reading a metamodel for the UML panel', () => {
  it('has nothing to show while the document has no entries for it', () => {
    expect(readUmlEntries(new Y.Doc(), 12)).toBeUndefined();
    expect(readUmlEntries(entries([]), 13)).toBeUndefined();
  });

  it('shows the classes with their IDs, flags and description, at 0, 0', () => {
    const doc = entries([
      { id: 'c1', name: 'Car', abstract: true, description: 'A car.' },
      { id: 'c2', name: 'Drivable', interface: true },
    ]);

    const { model, editable, problems } = read(doc);

    expect(model.classes).toEqual([
      { id: 'c1', name: 'Car', isAbstract: true, isInterface: false, documentation: 'A car.', attributes: [], operations: [], x: 0, y: 0 },
      { id: 'c2', name: 'Drivable', isAbstract: false, isInterface: true, attributes: [], operations: [], x: 0, y: 0 },
    ]);
    expect(editable).toBe(true);
    expect(problems).toEqual([]);
  });

  it('leaves out enums and data types, and keeps deleted classes marked deleted', () => {
    const doc = entries([
      { id: 'c1', name: 'Car' },
      { id: 'e1', kind: 'enum', name: 'Color' },
      { id: 'd1', kind: 'dataType', name: 'Money' },
      { id: 'c2', name: 'Gone', softDeleted: true },
    ]);

    expect(read(doc).model.classes.map(c => [c.id, c.deleted === true])).toEqual([['c1', false], ['c2', true]]);
  });

  it('records what live members and supertypes point to that is not in the metamodel', () => {
    const doc = entries([
      { id: 'e1', kind: 'enum', name: 'Color' },
      {
        id: 'c1',
        name: 'Car',
        supertypes: [local('gone', 'Vehicle')],
        attributes: [
          { id: 'a1', name: 'color', type: local('e1', 'Color') },
          { id: 'a2', name: 'model', type: builtIn('EString') },
          { id: 'a3', name: 'home', type: { kind: 'external', href: '#//Address' } },
          { id: 'a4', name: 'paint', type: { kind: 'external', href: '#//Color' } },
          { id: 'a5', name: 'untyped', type: null },
        ],
        references: [
          { id: 'r1', name: 'wheels', target: local('gone2', 'Wheel') },
          { id: 'r2', name: 'old', target: local('gone3', 'Old'), softDeleted: true },
        ],
      },
      { id: 'c2', name: 'Deleted', supertypes: [local('gone', 'Vehicle')], softDeleted: true },
    ]);

    const { classes, relationships } = read(doc).model;

    expect(relationships).toEqual([]);
    expect(classes[0].brokenReferences).toEqual([
      { kind: 'supertype', name: '', targetName: 'Vehicle' },
      { kind: 'attribute', name: 'home', targetName: 'Address' },
      { kind: 'reference', name: 'wheels', targetName: 'Wheel' },
    ]);
    expect(classes[1]).not.toHaveProperty('brokenReferences');
  });

  it('shows attributes of built-in types with their visibility, and keeps deleted ones marked deleted', () => {
    const doc = entries([
      { id: 'e1', kind: 'enum', name: 'Color' },
      {
        id: 'c1',
        name: 'Car',
        attributes: [
          { id: 'a1', name: 'model', type: builtIn('EString'), description: 'Its model.' },
          { id: 'a2', name: 'doors', type: builtIn('EInt'), extraChildren: [visibility('-')] },
          { id: 'a3', name: 'color', type: local('e1', 'Color') },
          { id: 'a4', name: 'old', type: builtIn('EString'), softDeleted: true },
          { id: 'a5', name: 'untyped', type: null },
        ],
      },
    ]);

    expect(read(doc).model.classes[0].attributes).toEqual([
      { id: 'a1', name: 'model', type: 'String', visibility: '+', documentation: 'Its model.' },
      { id: 'a2', name: 'doors', type: 'Int', visibility: '-' },
      { id: 'a4', name: 'old', type: 'String', visibility: '+', deleted: true },
    ]);
  });

  it('shows operations with their return type, void if they have none', () => {
    const doc = entries([{
      id: 'c1',
      name: 'Car',
      operations: [
        { id: 'o1', name: 'drive', returnType: null, parameters: [] },
        { id: 'o2', name: 'speed', returnType: builtIn('EDouble'), parameters: [], extraChildren: [visibility('#')] },
      ],
    }]);

    expect(read(doc).model.classes[0].operations).toEqual([
      { id: 'o1', name: 'drive', returnType: 'Void', visibility: '+' },
      { id: 'o2', name: 'speed', returnType: 'Double', visibility: '#' },
    ]);
  });

  it('shows each supertype that is a class as an inheritance arrow, including a deleted one', () => {
    const doc = entries([
      { id: 'c1', name: 'Vehicle' },
      { id: 'c2', name: 'Machine' },
      { id: 'c3', name: 'Gone', softDeleted: true },
      {
        id: 'c4',
        name: 'Car',
        supertypes: [local('c1'), local('c2'), local('c3'), local('c4'), builtIn('EObject'), local('c1')],
      },
    ]);

    expect(read(doc).model.relationships).toEqual([
      { id: supertypeRelationshipId('c4', 'c1'), sourceId: 'c4', targetId: 'c1', type: 'inheritance' },
      { id: supertypeRelationshipId('c4', 'c2'), sourceId: 'c4', targetId: 'c2', type: 'inheritance' },
      { id: supertypeRelationshipId('c4', 'c3'), sourceId: 'c4', targetId: 'c3', type: 'inheritance' },
    ]);
  });

  it('shows references and class-typed attributes to other classes as arrows, including deleted ones', () => {
    const doc = entries([
      {
        id: 'c1',
        name: 'Car',
        references: [
          { id: 'r1', name: 'wheels', target: local('c2'), containment: true, lower: 0, upper: -1, description: 'Its wheels.' },
          { id: 'r2', name: 'owner', target: local('c3') },
          { id: 'r3', name: 'self', target: local('c1') },
          { id: 'r4', name: 'gone', target: local('c4') },
          { id: 'r5', name: 'old', target: local('c2'), softDeleted: true },
        ],
        attributes: [{ id: 'a1', name: 'spare', type: local('c2'), lower: 1, upper: 1 }],
      },
      { id: 'c2', name: 'Wheel' },
      { id: 'c3', name: 'Person' },
      { id: 'c4', name: 'Gone', softDeleted: true },
    ]);

    expect(read(doc).model.relationships).toEqual([
      {
        id: 'r1',
        sourceId: 'c1',
        targetId: 'c2',
        type: 'composition',
        label: 'wheels',
        documentation: 'Its wheels.',
        sourceMultiplicity: '1',
        targetMultiplicity: '0..*',
      },
      { id: 'r2', sourceId: 'c1', targetId: 'c3', type: 'association', label: 'owner' },
      { id: 'r4', sourceId: 'c1', targetId: 'c4', type: 'association', label: 'gone' },
      { id: 'r5', sourceId: 'c1', targetId: 'c2', type: 'association', label: 'old', deleted: true },
      {
        id: 'a1',
        sourceId: 'c1',
        targetId: 'c2',
        type: 'association',
        label: 'spare',
        sourceMultiplicity: '1',
        targetMultiplicity: '1',
      },
    ]);
  });

  it('keeps the multiplicities stored in the annotation', () => {
    const doc = entries([
      {
        id: 'c1',
        name: 'Car',
        references: [{
          id: 'r1',
          name: 'wheels',
          target: local('c2'),
          lower: 0,
          upper: -1,
          extraChildren: [annotation('uml.multiplicity', { source: '0..1', target: '*' })],
        }],
      },
      { id: 'c2', name: 'Wheel' },
    ]);

    expect(read(doc).model.relationships[0]).toMatchObject({ sourceMultiplicity: '0..1', targetMultiplicity: '*' });
  });

  it('says why a metamodel is not editable', () => {
    const doc = entries([], { editable: false, problems: ['sub-packages'] });

    expect(read(doc)).toMatchObject({ editable: false, problems: ['sub-packages'] });
  });
});

describe('reading the entries compared to opening the ecore file', () => {
  it('shows the same as the panel shows for the file the server writes', () => {
    const ecore = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="${ECORE}" name="cars" nsURI="http://cars" nsPrefix="cars">
  <eClassifiers xsi:type="ecore:EClass" name="Vehicle" abstract="true"/>
  <eClassifiers xsi:type="ecore:EClass" name="Car" eSuperTypes="#//Vehicle">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="doors" eType="ecore:EDataType ${ECORE}#//EInt">
      <eAnnotations source="uml.visibility">
        <details key="symbol" value="-"/>
      </eAnnotations>
    </eStructuralFeatures>
    <eStructuralFeatures xsi:type="ecore:EReference" name="wheels" upperBound="-1" eType="#//Wheel" containment="true"/>
    <eOperations name="drive"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Wheel"/>
</ecore:EPackage>`;
    const doc = entries([
      { id: 'v', name: 'Vehicle', abstract: true },
      {
        id: 'c',
        name: 'Car',
        supertypes: [local('v', 'Vehicle')],
        attributes: [{ id: 'a', name: 'doors', type: builtIn('EInt'), extraChildren: [visibility('-')] }],
        references: [{ id: 'r', name: 'wheels', target: local('w', 'Wheel'), containment: true, upper: -1 }],
        operations: [{ id: 'o', name: 'drive', returnType: null, parameters: [] }],
      },
      { id: 'w', name: 'Wheel' },
    ]);

    const fromFile = ecoreToUml(ecore);
    const fromEntries = read(doc).model;

    expect(shape(fromEntries)).toEqual(shape(fromFile));
  });
});

/** What the panel shows, with classes named instead of identified and without positions. */
function shape(model: UMLModel) {
  const nameOf = new Map(model.classes.map(c => [c.id, c.name]));
  return {
    classes: model.classes.map(({ id: _id, originId: _origin, x: _x, y: _y, attributes, operations, ...rest }) => ({
      ...rest,
      attributes: attributes.map(({ id: _attributeId, originId: _attributeOrigin, ...attribute }) => attribute),
      operations: operations.map(({ id: _operationId, originId: _operationOrigin, ...operation }) => operation),
    })),
    relationships: model.relationships.map(({ id: _id, originId: _origin, sourceId, targetId, ...rest }) => ({
      ...rest,
      source: nameOf.get(sourceId),
      target: nameOf.get(targetId),
    })),
  };
}
