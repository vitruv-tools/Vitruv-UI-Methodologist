import {
  buildUmlAdjacency,
  collectUmlNeighborhood,
  computeUmlNeighborhoodHighlight,
  filterUmlRelationshipsByType,
  findUmlClassesByName,
  incidentUmlRelationshipIds,
} from '../../utils/umlDiagramFocus';
import type { UMLRelationship } from '../../utils/ecoreToUml';

// A - B - C - D chain, plus E inheriting from A.
const relationships: UMLRelationship[] = [
  { id: 'ab', sourceId: 'A', targetId: 'B', type: 'association' },
  { id: 'bc', sourceId: 'B', targetId: 'C', type: 'composition' },
  { id: 'cd', sourceId: 'C', targetId: 'D', type: 'association' },
  { id: 'ea', sourceId: 'E', targetId: 'A', type: 'inheritance' },
];

describe('collectUmlNeighborhood', () => {
  const adjacency = buildUmlAdjacency(relationships);

  it('follows relationships in both directions up to the given distance', () => {
    expect(collectUmlNeighborhood(['B'], adjacency, 0)).toEqual(new Set(['B']));
    expect(collectUmlNeighborhood(['B'], adjacency, 1)).toEqual(new Set(['B', 'A', 'C']));
    expect(collectUmlNeighborhood(['B'], adjacency, 2)).toEqual(new Set(['B', 'A', 'C', 'D', 'E']));
  });

  it('starts from several classes and ignores unknown ones', () => {
    expect(collectUmlNeighborhood(['D', 'E', 'X'], adjacency, 1))
      .toEqual(new Set(['D', 'E', 'X', 'C', 'A']));
  });
});

describe('filterUmlRelationshipsByType', () => {
  it('keeps only the visible relationship types', () => {
    expect(filterUmlRelationshipsByType(relationships, new Set(['inheritance'] as const)).map(r => r.id))
      .toEqual(['ea']);
  });
});

describe('neighborhood highlight', () => {
  it('lists the relationships touching the given classes', () => {
    expect(incidentUmlRelationshipIds(relationships, new Set(['A']))).toEqual(new Set(['ab', 'ea']));
  });

  it('highlights the focused classes, their direct neighbors and their relationships', () => {
    expect(computeUmlNeighborhoodHighlight(['C'], relationships)).toEqual({
      classIds: new Set(['C', 'B', 'D']),
      relationshipIds: new Set(['bc', 'cd']),
    });
    expect(computeUmlNeighborhoodHighlight([], relationships)).toBeNull();
  });
});

describe('findUmlClassesByName', () => {
  const classes = ['Port', 'PortUsage', 'SupportedPort', 'Part', 'port'].map(name => ({ id: name, name }));

  it('ranks exact matches, then prefixes, then other matches, ignoring case', () => {
    expect(findUmlClassesByName(classes, 'port').map(c => c.name))
      .toEqual(['port', 'Port', 'PortUsage', 'SupportedPort']);
  });

  it('limits the results and ignores blank queries', () => {
    expect(findUmlClassesByName(classes, 'p', 2)).toHaveLength(2);
    expect(findUmlClassesByName(classes, '   ')).toEqual([]);
    expect(findUmlClassesByName(classes, 'xyz')).toEqual([]);
  });
});
