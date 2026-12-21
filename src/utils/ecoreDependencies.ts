import type { Edge, Node } from 'reactflow';

/** Edge type of the `<<depends on>>` lines between meta models (#792). */
export const DEPENDENCY_EDGE_TYPE = 'dependency';

/** Id prefix of dependency edges; they are derived, so changes to them are ignored. */
export const DEPENDENCY_EDGE_ID_PREFIX = 'dependency:';

/** The namespace URIs an `.ecore` file declares and the other documents it references. */
export interface EcoreReferences {
  /** Namespace URIs of all packages and subpackages of the file. */
  declaredNsUris: Set<string>;
  /** Names of the classifiers and subpackages of the root packages. */
  topLevelNames: Set<string>;
  /** Referenced locations (the part before `#`), each with the first segments of its fragments. */
  externalLocations: Map<string, Set<string>>;
}

const REFERENCE_ATTRIBUTES = [
  'eSuperTypes', 'eType', 'eClassifier', 'eExceptions', 'eOpposite', 'eKeys', 'references', 'href',
];
const EMF_NS_URI_PREFIX = 'http://www.eclipse.org/emf/';
const EMF_PLUGIN_PATH = '/org.eclipse.emf.';

const EMPTY_REFERENCES: EcoreReferences = {
  declaredNsUris: new Set(),
  topLevelNames: new Set(),
  externalLocations: new Map(),
};

/**
 * Reads the declared namespace URIs and the cross-document references of an `.ecore` file, the
 * same way the server does when it resolves the dependencies of a library meta model. References
 * within the file, to its own packages and to the meta models of EMF are left out. Content that is
 * not well-formed XML has no references.
 */
export function readEcoreReferences(ecore: string): EcoreReferences {
  const document = new DOMParser().parseFromString(ecore, 'application/xml');
  if (document.getElementsByTagName('parsererror').length > 0 || !document.documentElement) {
    return EMPTY_REFERENCES;
  }
  const declaredNsUris = new Set<string>();
  const topLevelNames = new Set<string>();
  const externalLocations = new Map<string, Set<string>>();
  for (const element of [document.documentElement, ...Array.from(document.documentElement.getElementsByTagName('*'))]) {
    const name = element.localName;
    if (name === 'EPackage' || name === 'eSubpackages') {
      const nsUri = element.getAttribute('nsURI')?.trim();
      if (nsUri) declaredNsUris.add(nsUri);
    }
    if (name === 'EPackage') collectTopLevelNames(element, topLevelNames);
    collectLocations(element, externalLocations);
  }
  for (const location of [...externalLocations.keys()]) {
    if (isInternal(location, declaredNsUris)) externalLocations.delete(location);
  }
  return { declaredNsUris, topLevelNames, externalLocations };
}

function collectTopLevelNames(packageElement: Element, names: Set<string>): void {
  for (const child of Array.from(packageElement.children)) {
    if (child.localName !== 'eClassifiers' && child.localName !== 'eSubpackages') continue;
    const name = child.getAttribute('name')?.trim();
    if (name) names.add(name);
  }
}

function collectLocations(element: Element, locations: Map<string, Set<string>>): void {
  for (const attribute of REFERENCE_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (!value?.trim()) continue;
    // A value lists one or more references, each optionally preceded by a type token such as
    // "ecore:EClass"; only the tokens with a fragment are references.
    for (const token of value.trim().split(/\s+/)) {
      const hash = token.indexOf('#');
      if (hash <= 0) continue;
      const heads = locations.get(token.slice(0, hash)) ?? new Set<string>();
      const head = fragmentHead(token.slice(hash + 1));
      if (head) heads.add(head);
      locations.set(token.slice(0, hash), heads);
    }
  }
}

function fragmentHead(fragment: string): string | null {
  if (!fragment.startsWith('//') || fragment.length === 2) return null;
  return fragment.slice(2).split('/')[0];
}

function isInternal(location: string, declaredNsUris: Set<string>): boolean {
  return declaredNsUris.has(location)
    || location.startsWith(EMF_NS_URI_PREFIX)
    || location.replaceAll('\\', '/').includes(EMF_PLUGIN_PATH);
}

/** Whether a location names an `.ecore` file rather than a namespace URI. */
export function isFileLocation(location: string): boolean {
  return location.toLowerCase().endsWith('.ecore');
}

/** The decoded, lower-case file name of a location without the `.ecore` extension. */
export function fileBaseNameOf(location: string): string {
  const name = location.replaceAll('\\', '/').split('/').pop() ?? location;
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // Keep a name that is not valid percent-encoding as it is.
  }
  return decoded.toLowerCase().replace(/\.ecore$/, '');
}

/** What the dependency edges of a meta model box are derived from. */
export interface DependencySource {
  id: string;
  fileName?: string;
  displayName?: string;
  fileContent: string;
}

/**
 * The visible meta model boxes with Ecore content, as {@link DependencySource}s. Returns `previous`
 * if nothing the edges depend on changed, e.g. when boxes were only moved, so the edges are not
 * derived again on every drag frame.
 */
export function selectDependencySources(nodes: Node[], previous: DependencySource[] = []): DependencySource[] {
  const next: DependencySource[] = [];
  for (const node of nodes) {
    if (node.type !== 'ecoreFile' || node.hidden || typeof node.data?.fileContent !== 'string') continue;
    next.push({
      id: node.id,
      fileName: node.data.fileName,
      displayName: node.data.displayName,
      fileContent: node.data.fileContent,
    });
  }
  const unchanged = next.length === previous.length && next.every((source, index) => {
    const before = previous[index];
    return source.id === before.id
      && source.fileName === before.fileName
      && source.displayName === before.displayName
      && source.fileContent === before.fileContent;
  });
  return unchanged ? previous : next;
}

/** The parsed references of each box, kept only for the box's current content. */
export type DependencyReferenceCache = Map<string, { content: string; references: EcoreReferences }>;

interface MetaModelBox {
  id: string;
  names: Set<string>;
  references: EcoreReferences;
}

function toBoxes(sources: DependencySource[], cache: DependencyReferenceCache): MetaModelBox[] {
  const ids = new Set(sources.map(source => source.id));
  for (const id of [...cache.keys()]) {
    if (!ids.has(id)) cache.delete(id);
  }
  return sources.map(source => {
    let entry = cache.get(source.id);
    if (entry?.content !== source.fileContent) {
      entry = { content: source.fileContent, references: readEcoreReferences(source.fileContent) };
      cache.set(source.id, entry);
    }
    return {
      id: source.id,
      names: new Set(
        [source.fileName, source.displayName]
          .filter((name): name is string => typeof name === 'string' && name.length > 0)
          .map(fileBaseNameOf),
      ),
      references: entry.references,
    };
  });
}

/**
 * Finds the boxes a reference points to: all boxes declaring the namespace URI or, for a file
 * location, the box named like the file or else the only box declaring the referenced elements.
 * A reference without a `//Name` fragment only matches by name.
 */
function findTargets(others: MetaModelBox[], location: string, heads: Set<string>): MetaModelBox[] {
  const byNsUri = others.filter(box => box.references.declaredNsUris.has(location));
  if (byNsUri.length > 0 || !isFileLocation(location)) return byNsUri;
  const fileName = fileBaseNameOf(location);
  const declaring = others.filter(box => [...heads].every(head => box.references.topLevelNames.has(head)));
  const named = declaring.find(box => box.names.has(fileName));
  if (named) return [named];
  return heads.size > 0 && declaring.length === 1 ? declaring : [];
}

/**
 * Builds the read-only `<<depends on>>` edges between meta model boxes: one from each box to every
 * box whose package its Ecore file references.
 *
 * The edges are derived from the boxes' Ecore content, so they are not stored, saved or shared, and
 * they can't be selected, edited or deleted on their own.
 */
export function buildDependencyEdgesFrom(
  sources: DependencySource[],
  cache: DependencyReferenceCache = new Map(),
): Edge[] {
  const boxes = toBoxes(sources, cache);
  const edges = new Map<string, Edge>();
  for (const source of boxes) {
    const others = boxes.filter(box => box.id !== source.id);
    for (const [location, heads] of source.references.externalLocations) {
      for (const target of findTargets(others, location, heads)) {
        const id = `${DEPENDENCY_EDGE_ID_PREFIX}${source.id}->${target.id}`;
        edges.set(id, {
          id,
          type: DEPENDENCY_EDGE_TYPE,
          source: source.id,
          target: target.id,
          deletable: false,
          focusable: false,
          updatable: false,
          interactionWidth: 0,
          zIndex: -1,
        });
      }
    }
  }
  return [...edges.values()];
}

/** Whether an edge id belongs to a derived dependency edge. */
export function isDependencyEdgeId(id: string): boolean {
  return id.startsWith(DEPENDENCY_EDGE_ID_PREFIX);
}
