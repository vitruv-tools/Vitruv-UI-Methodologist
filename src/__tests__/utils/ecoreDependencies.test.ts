import type { Node } from 'reactflow';
import {
  buildDependencyEdgesFrom,
  DEPENDENCY_EDGE_TYPE,
  type DependencyReferenceCache,
  selectDependencySources,
  fileBaseNameOf,
  isDependencyEdgeId,
  isFileLocation,
  readEcoreReferences,
} from '../../utils/ecoreDependencies';

/** An Ecore package declaring the given classes plus one class per reference typed by it. */
function ecore(nsUri: string, declared: string[], ...references: string[]): string {
  const classes = [
    ...declared.map(name => `<eClassifiers xsi:type="ecore:EClass" name="${name}"/>`),
    ...references.map((reference, index) => `
      <eClassifiers xsi:type="ecore:EClass" name="C${index}">
        <eStructuralFeatures xsi:type="ecore:EReference" name="r" eType="ecore:EClass ${reference}"/>
      </eClassifiers>`),
  ].join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
    <ecore:EPackage xmlns:xmi="http://www.omg.org/XMI"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="p" nsURI="${nsUri}">
      ${classes}
    </ecore:EPackage>`;
}

function box(id: string, displayName: string, fileContent: string): Node {
  return {
    id,
    type: 'ecoreFile',
    position: { x: 0, y: 0 },
    data: { fileName: `${displayName} 1.0.ecore`, displayName, fileContent },
  };
}

describe('readEcoreReferences', () => {
  it('collects the locations of supertypes, types, generic types and operations', () => {
    const references = readEcoreReferences(`<?xml version="1.0" encoding="UTF-8"?>
      <ecore:EPackage xmlns:xmi="http://www.omg.org/XMI"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="pcm"
          nsURI="http://palladiosimulator.org/PalladioComponentModel/5.2">
        <eClassifiers xsi:type="ecore:EClass" name="Component"
            eSuperTypes="#//Local ../../x/model/identifier.ecore#//Identifier">
          <eStructuralFeatures xsi:type="ecore:EReference" name="spec"
              eType="ecore:EClass platform:/plugin/de.uka.ipd.sdq.stoex/model/stoex.ecore#//Expression"/>
          <eStructuralFeatures xsi:type="ecore:EAttribute" name="name"
              eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
          <eStructuralFeatures xsi:type="ecore:EReference" name="unit">
            <eGenericType><eClassifier href="http://sdq.ipd.uka.de/Units/1.0#//Unit"/></eGenericType>
          </eStructuralFeatures>
          <eOperations name="sample">
            <eType href="probfunction.ecore#//ProbabilityFunction"/>
          </eOperations>
        </eClassifiers>
        <eClassifiers xsi:type="ecore:EClass" name="Local"/>
        <eSubpackages name="sub" nsURI="http://palladiosimulator.org/PalladioComponentModel/5.2/sub">
          <eClassifiers xsi:type="ecore:EClass" name="Inner"
              eSuperTypes="http://palladiosimulator.org/PalladioComponentModel/5.2#//Local"/>
        </eSubpackages>
      </ecore:EPackage>`);

    expect([...references.declaredNsUris]).toEqual([
      'http://palladiosimulator.org/PalladioComponentModel/5.2',
      'http://palladiosimulator.org/PalladioComponentModel/5.2/sub',
    ]);
    expect([...references.topLevelNames]).toEqual(['Component', 'Local', 'sub']);
    expect([...references.externalLocations.keys()]).toEqual([
      '../../x/model/identifier.ecore',
      'platform:/plugin/de.uka.ipd.sdq.stoex/model/stoex.ecore',
      'http://sdq.ipd.uka.de/Units/1.0',
      'probfunction.ecore',
    ]);
    expect([...references.externalLocations.get('../../x/model/identifier.ecore')!]).toEqual(['Identifier']);
  });

  it('leaves out the meta models of EMF', () => {
    const references = readEcoreReferences(ecore(
      'http://example.org/a',
      [],
      'http://www.eclipse.org/emf/2003/XMLType#//String',
      '../../org.eclipse.emf.ecore/model/Ecore.ecore#//EObject',
    ));

    expect(references.externalLocations.size).toBe(0);
  });

  it('has no references for content that is not well-formed', () => {
    const references = readEcoreReferences('<ecore:EPackage');

    expect(references.declaredNsUris.size).toBe(0);
    expect(references.externalLocations.size).toBe(0);
  });
});

describe('file location helpers', () => {
  it('recognises ecore files and decodes their names', () => {
    expect(isFileLocation('platform:/plugin/x/model/Stoex.ecore')).toBe(true);
    expect(isFileLocation('http://sdq.ipd.uka.de/Units/1.0')).toBe(false);
    expect(fileBaseNameOf('platform:/plugin/x/model/Stoex.ecore')).toBe('stoex');
    expect(fileBaseNameOf('..\\My%20Model.ecore')).toBe('my model');
    expect(fileBaseNameOf('broken%zz.ecore')).toBe('broken%zz');
  });
});

const buildDependencyEdges = (nodes: Node[]) => buildDependencyEdgesFrom(selectDependencySources(nodes));

describe('buildDependencyEdges', () => {
  const pcm = box('ecore-1', 'pcm', ecore(
    'http://example.org/pcm',
    [],
    '../identifier.ecore#//Identifier',
    'http://example.org/stoex#//Expression',
  ));
  const identifier = box('ecore-2', 'identifier', ecore('http://example.org/identifier', ['Identifier']));
  const stoex = box('ecore-3', 'stoex', ecore('http://example.org/stoex', ['Expression'], 'units.ecore#//Unit'));
  const units = box('ecore-4', 'Units', ecore('http://example.org/units', ['Unit']));

  it('draws a read-only edge for each referenced meta model on the canvas', () => {
    const edges = buildDependencyEdges([pcm, identifier, stoex, units]);

    expect(edges.map(edge => [edge.source, edge.target])).toEqual([
      ['ecore-1', 'ecore-2'],
      ['ecore-1', 'ecore-3'],
      ['ecore-3', 'ecore-4'],
    ]);
    for (const edge of edges) {
      expect(edge.type).toBe(DEPENDENCY_EDGE_TYPE);
      expect(edge.deletable).toBe(false);
      expect(edge.updatable).toBe(false);
      expect(edge.focusable).toBe(false);
      expect(isDependencyEdgeId(edge.id)).toBe(true);
    }
  });

  it('draws no edge to a meta model that is not on the canvas', () => {
    expect(buildDependencyEdges([pcm, units])).toEqual([]);
  });

  it('matches a file reference only to a box that declares the referenced element', () => {
    const other = box('ecore-5', 'identifier', ecore('http://example.org/other', ['Car']));

    expect(buildDependencyEdges([pcm, other])).toEqual([]);
  });

  it('prefers the box named like the referenced file when several declare the element', () => {
    const lookalike = box('ecore-6', 'lookalike', ecore('http://example.org/look', ['Identifier']));

    const edges = buildDependencyEdges([pcm, lookalike, identifier]);

    expect(edges.map(edge => edge.target)).toEqual(['ecore-2']);
  });

  it('ignores nodes that are not meta model boxes or have no content', () => {
    const noContent: Node = { id: 'ecore-7', type: 'ecoreFile', position: { x: 0, y: 0 }, data: { fileName: 'x.ecore' } };
    const other: Node = { id: 'n', type: 'eobject', position: { x: 0, y: 0 }, data: { fileContent: identifier.data.fileContent } };

    expect(buildDependencyEdges([pcm, noContent, other])).toEqual([]);
  });

  it('ignores hidden boxes', () => {
    expect(buildDependencyEdges([pcm, { ...identifier, hidden: true }]).map(edge => edge.target)).toEqual([]);
  });

  it('matches a reference without a //Name fragment only by the file name', () => {
    const legacy = box('ecore-8', 'legacy', ecore('http://example.org/legacy', ['Thing']));
    const unrelated = box('ecore-9', 'unrelated', ecore('http://example.org/unrelated', ['Thing']));
    const referencing = box('ecore-10', 'user', ecore('http://example.org/user', [], 'legacy.ecore#/0'));
    const referencingOther = box('ecore-11', 'user2', ecore('http://example.org/user2', [], 'other.ecore#_x1'));

    expect(buildDependencyEdges([referencing, legacy, unrelated]).map(edge => edge.target)).toEqual(['ecore-8']);
    expect(buildDependencyEdges([referencingOther, unrelated])).toEqual([]);
  });

  it('draws an edge to each box declaring the referenced namespace URI', () => {
    const stoexOld = box('ecore-12', 'stoex', ecore('http://example.org/stoex', ['Expression']));

    const edges = buildDependencyEdges([pcm, stoex, stoexOld]);

    expect(edges.filter(edge => edge.source === 'ecore-1').map(edge => edge.target)).toEqual(['ecore-3', 'ecore-12']);
  });

  it('gives each edge an id that names both ends unambiguously', () => {
    expect(buildDependencyEdges([pcm, identifier])[0].id).toBe('dependency:ecore-1->ecore-2');
  });
});

describe('selectDependencySources', () => {
  const a = box('ecore-1', 'a', ecore('http://example.org/a', ['A']));
  const b = box('ecore-2', 'b', ecore('http://example.org/b', ['B']));

  it('keeps the previous sources when boxes only moved', () => {
    const first = selectDependencySources([a, b]);
    const moved = selectDependencySources([{ ...a, position: { x: 50, y: 50 } }, b], first);

    expect(moved).toBe(first);
  });

  it('returns new sources when content, names or visibility change', () => {
    const first = selectDependencySources([a, b]);

    expect(selectDependencySources([{ ...a, data: { ...a.data, displayName: 'renamed' } }, b], first)).not.toBe(first);
    expect(selectDependencySources([{ ...a, data: { ...a.data, fileContent: ecore('http://x', []) } }, b], first)).not.toBe(first);
    expect(selectDependencySources([a, { ...b, hidden: true }], first)).toHaveLength(1);
  });
});

describe('buildDependencyEdgesFrom', () => {
  it('parses each box once per content and forgets removed boxes', () => {
    const a = box('ecore-1', 'a', ecore('http://example.org/a', [], 'http://example.org/b#//B'));
    const b = box('ecore-2', 'b', ecore('http://example.org/b', ['B']));
    const cache: DependencyReferenceCache = new Map();

    buildDependencyEdgesFrom(selectDependencySources([a, b]), cache);
    const parsedA = cache.get('ecore-1')?.references;
    buildDependencyEdgesFrom(selectDependencySources([a, b]), cache);
    expect(cache.get('ecore-1')?.references).toBe(parsedA);

    buildDependencyEdgesFrom(selectDependencySources([a]), cache);
    expect([...cache.keys()]).toEqual(['ecore-1']);
  });
});
