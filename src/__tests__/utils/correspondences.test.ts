import type { Edge, Node } from 'reactflow';
import type { EditableVsumMetaModelRelation } from '../../types/EditableVsumDetails';
import {
  buildCorrespondenceOverview,
  findRelatedMetaModels,
  lowCodeReactionLabel,
  readCorrespondenceMetaModel,
  relatedMetaModelsIdOfEdge,
} from '../../utils/correspondences';

const ecore = (name: string, classes: string) => `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="${name}" nsURI="http://${name}" nsPrefix="${name}">
${classes}
</ecore:EPackage>`;
const eClass = (name: string, attributes = '') => `<eClassifiers xsi:type="ecore:EClass" name="${name}" ${attributes}/>`;

const box = (sourceId: number, name: string, fileContent = ''): Node => ({
  id: `ecore-${sourceId}`,
  type: 'ecoreFile',
  position: { x: 0, y: 0 },
  data: { metaModelId: sourceId + 1000, metaModelSourceId: sourceId, fileName: `${name}.ecore`, fileContent },
});
const persons = box(10, 'persons', ecore('persons', eClass('PersonRegister') + eClass('Person', 'abstract="true"')));
const families = box(20, 'families', ecore('families', eClass('Family') + eClass('Member')));
const pcm = box(30, 'pcm');

const relation = (
  sourceId: number,
  targetId: number,
  fines: Array<[source: string, target: string, reactionName?: string]> = [],
): EditableVsumMetaModelRelation => ({
  id: 1,
  sourceId,
  targetId,
  reactionFileId: null,
  reactionFileStorageId: null,
  fineGranularMetaModelRelationSet: fines.map(([source, target, reactionName], index) => ({
    id: index + 1,
    sourceId: source,
    targetId: target,
    ...(reactionName ? { lowCodeReactionRequestBase: { reactionName } } : {}),
  })),
});
const reactionEdge = (id: string, source: Node, target: Node): Edge => (
  { id, type: 'reactions', source: source.id, target: target.id }
);

describe('findRelatedMetaModels', () => {
  it('lists each two meta models once, whichever directions they are related in', () => {
    const related = findRelatedMetaModels(
      [persons, families, pcm],
      [reactionEdge('ab', persons, families), reactionEdge('ba', families, persons)],
      [relation(20, 10)],
    );
    expect(related).toEqual([{ id: '10-20', left: persons, right: families }]);
  });

  it('also finds relations that are only in the store', () => {
    expect(findRelatedMetaModels([persons, families, pcm], [], [relation(30, 10)]))
      .toEqual([{ id: '10-30', left: pcm, right: persons }]);
  });

  it('leaves out relations to meta models that are not on the canvas, and other edges', () => {
    const uml: Edge = { ...reactionEdge('uml', persons, families), type: 'uml' };
    expect(findRelatedMetaModels([persons, families], [uml], [relation(10, 99)])).toEqual([]);
  });

  it('gives an edge the ID of the entry it belongs to', () => {
    const nodes = [persons, families];
    expect(relatedMetaModelsIdOfEdge(reactionEdge('ab', persons, families), nodes)).toBe('10-20');
    expect(relatedMetaModelsIdOfEdge(reactionEdge('ba', families, persons), nodes)).toBe('10-20');
    expect(relatedMetaModelsIdOfEdge(reactionEdge('x', persons, pcm), nodes)).toBeUndefined();
  });
});

describe('readCorrespondenceMetaModel', () => {
  it('reads name, namespace and classes', () => {
    expect(readCorrespondenceMetaModel(persons)).toEqual({
      nodeId: 'ecore-10',
      sourceId: 10,
      name: 'persons',
      nsUri: 'http://persons',
      classes: [{ name: 'PersonRegister', isAbstract: false }, { name: 'Person', isAbstract: true }],
    });
  });

  it('prefers the display name and has no classes without a readable file', () => {
    const node = { ...pcm, data: { ...pcm.data, displayName: 'Component model', fileContent: 'not xml' } };
    expect(readCorrespondenceMetaModel(node)).toMatchObject({ name: 'Component model', classes: [] });
  });
});

describe('lowCodeReactionLabel', () => {
  const fine = { id: 1, sourceId: 'a', targetId: 'b' };

  it.each([
    ['the reaction name', { reactionName: ' createMember ', name: 'some_template' }, 'createMember'],
    ['the template without a name', { reactionName: ' ', name: 'create_corresponding_root' }, 'Create corresponding root'],
    ['a hint without a configuration', undefined, 'Not configured yet'],
  ])('is %s', (_case, lowCodeReactionRequestBase, expected) => {
    expect(lowCodeReactionLabel({ ...fine, lowCodeReactionRequestBase })).toBe(expected);
  });
});

describe('buildCorrespondenceOverview', () => {
  const left = readCorrespondenceMetaModel(persons);
  const right = readCorrespondenceMetaModel(families);

  it('puts reactions of both directions that connect the same classes on one line', () => {
    const { correspondences, unresolved } = buildCorrespondenceOverview(left, right, [
      relation(10, 20, [
        ['http://persons#Person', 'http://families#Member', 'personCreated'],
        ['http://persons#Person.name', 'http://families#Member.firstName', 'nameChanged'],
        ['http://persons#Person', 'http://families#Family', 'familyCreated'],
      ]),
      relation(20, 10, [['http://families#Member', 'http://persons#Person', 'memberCreated']]),
    ]);

    expect(unresolved).toEqual([]);
    expect(correspondences.map(c => [c.leftClass, c.rightClass, c.mappings.map(m => [m.label, m.direction, m.description])]))
      .toEqual([
        ['Person', 'Member', [
          ['personCreated', 'leftToRight', 'Person → Member'],
          ['nameChanged', 'leftToRight', 'Person.name → Member.firstName'],
          ['memberCreated', 'rightToLeft', 'Member → Person'],
        ]],
        ['Person', 'Family', [['familyCreated', 'leftToRight', 'Person → Family']]],
      ]);
  });

  it('ignores the relations of other meta models', () => {
    const { correspondences, unresolved } = buildCorrespondenceOverview(left, right, [
      relation(10, 30, [['http://persons#Person', 'http://pcm#Member', 'other']]),
      relation(30, 20, [['http://pcm#Person', 'http://families#Member', 'other']]),
    ]);
    expect(correspondences).toEqual([]);
    expect(unresolved).toEqual([]);
  });

  it('reports mappings to classes that no longer exist instead of dropping them', () => {
    const { correspondences, unresolved } = buildCorrespondenceOverview(left, right, [
      relation(10, 20, [['http://persons#Human', 'http://families#Member', 'humanCreated']]),
    ]);
    expect(correspondences).toEqual([]);
    expect(unresolved.map(mapping => mapping.description)).toEqual(['Human → Member']);
  });
});
