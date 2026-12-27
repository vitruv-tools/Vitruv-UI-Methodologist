import type { Node } from 'reactflow';
import {
  allFeaturesOf,
  findClass,
  findMetamodel,
  isManyUpperBound,
  metamodelSourcesFromNodes,
  qualifiedClassName,
  readScenarioMetamodels,
  superTypesOf,
  type ScenarioMetamodel,
} from '../../utils/scenarioMetamodels';
import { FAMILIES_SOURCE, PERSONS_SOURCE, SHAPES_SOURCE } from '../../testSupport/scenarios/ecoreFixtures';

const metamodels = readScenarioMetamodels([PERSONS_SOURCE, FAMILIES_SOURCE, SHAPES_SOURCE]);

function classOf(nsUri: string, classId: string) {
  const cls = findClass(findMetamodel(metamodels, nsUri), classId);
  if (!cls) throw new Error(`no class ${classId}`);
  return cls;
}

function featureIds(nsUri: string, classId: string, list: ScenarioMetamodel[] = metamodels): string[] {
  return allFeaturesOf(classOf(nsUri, classId), list).map(feature => feature.id);
}

describe('readScenarioMetamodels', () => {
  it('reads label, root nsURI and only the classes', () => {
    const persons = findMetamodel(metamodels, 'http://persons')!;
    expect(persons.label).toBe('Persons');
    expect(persons.classes.map(qualifiedClassName)).toEqual([
      'NamedElement', 'PersonRegister', 'Person', 'contact.Address',
    ]);
  });

  it('builds the class id with the nsURI of the subpackage that contains the class', () => {
    const address = classOf('http://persons', 'http://persons/contact#Address');
    expect(address.id).toBe('http://persons/contact#Address');
    expect(address.features[0].id).toBe('http://persons/contact#Address.street');
  });

  it('builds the id of an inherited feature with the class that declares it', () => {
    expect(featureIds('http://persons', 'http://persons#Person')).toContain('http://persons#NamedElement.name');
    expect(featureIds('http://persons', 'http://persons/contact#Address')).toEqual([
      'http://persons/contact#Address.street',
      'http://persons#NamedElement.name',
    ]);
  });

  it('follows supertypes into another metamodel of the project by file name and by nsURI', () => {
    expect(featureIds('http://families', 'http://families#Member')).toEqual([
      'http://families#Member.family',
      'http://persons#NamedElement.name',
    ]);
    expect(featureIds('http://families', 'http://families#Family')).toContain('http://persons#NamedElement.name');
  });

  it('leaves out supertypes whose metamodel is not in the project', () => {
    const withoutPersons = readScenarioMetamodels([FAMILIES_SOURCE]);
    expect(featureIds('http://families', 'http://families#Member', withoutPersons)).toEqual(['http://families#Member.family']);
  });

  it('reads supertypes from eSuperTypes attributes and elements and from eGenericSuperTypes', () => {
    const bottom = classOf('http://shapes', 'http://shapes#Bottom');
    expect(superTypesOf(bottom, metamodels).map(cls => cls.name)).toEqual(['Left', 'Right']);
    const right = classOf('http://shapes', 'http://shapes#Right');
    expect(superTypesOf(right, metamodels).map(cls => cls.name)).toEqual(['Top']);
  });

  it('stops at supertype cycles', () => {
    expect(featureIds('http://shapes', 'http://shapes#A')).toEqual(['http://shapes#A.a', 'http://shapes#B.b']);
  });

  it('lists a feature inherited twice (diamond) once', () => {
    expect(featureIds('http://shapes', 'http://shapes#Bottom')).toEqual(['http://shapes#Top.top']);
  });

  it('tells attributes from references and is many-valued like EMF', () => {
    const person = classOf('http://persons', 'http://persons#Person');
    const byName = Object.fromEntries(person.features.map(feature => [feature.name, feature]));
    expect(byName.nicknames).toMatchObject({ type: 'attribute', many: true });
    expect(byName.titles).toMatchObject({ type: 'attribute', many: true });
    expect(byName.note).toMatchObject({ type: 'attribute', many: false });
    expect(byName.spouse).toMatchObject({ type: 'reference', many: false });
    expect(byName.addresses).toMatchObject({ type: 'reference', many: true });
  });

  it('skips files that are not readable or have no nsURI, and repeated nsURIs', () => {
    const read = readScenarioMetamodels([
      { id: 'broken', fileContent: '<not xml' },
      { id: 'no-ns', fileContent: '<ecore:EPackage xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="x"/>' },
      PERSONS_SOURCE,
      { ...PERSONS_SOURCE, id: 'copy' },
    ]);
    expect(read.map(metamodel => metamodel.id)).toEqual(['node-persons']);
  });
});

describe('isManyUpperBound', () => {
  it.each([
    [null, false],
    ['', false],
    ['1', false],
    ['0', false],
    ['2', true],
    ['-1', true],
    ['-2', false],
  ])('upperBound %s is many: %s', (upperBound, many) => {
    expect(isManyUpperBound(upperBound)).toBe(many);
  });
});

describe('metamodelSourcesFromNodes', () => {
  it('takes the meta model boxes with content', () => {
    const nodes = [
      { id: 'a', type: 'ecoreFile', position: { x: 0, y: 0 }, data: { fileName: 'a.ecore', displayName: 'A', fileContent: '<x/>' } },
      { id: 'b', type: 'ecoreFile', position: { x: 0, y: 0 }, data: { fileName: 'b.ecore' } },
      { id: 'c', type: 'eobject', position: { x: 0, y: 0 }, data: { fileContent: '<x/>' } },
    ] as Node[];
    expect(metamodelSourcesFromNodes(nodes)).toEqual([
      { id: 'a', fileName: 'a.ecore', displayName: 'A', fileContent: '<x/>' },
    ]);
  });
});
