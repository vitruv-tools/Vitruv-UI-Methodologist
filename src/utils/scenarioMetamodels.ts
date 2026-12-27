/**
 * Reads the classes and features of a project's metamodels for the change scenario editor (#810):
 * the namespace URI of the package that directly contains each class, the features each class
 * declares, and its supertypes, also those in another metamodel of the project.
 */
import type { Node } from 'reactflow';
import { buildEObjectFeatureId, buildEObjectId, deriveModelAlias, extractEPackageNameFromEcore, extractNsUriFromEcore } from './EcoreIdentifiers';
import { getElementType, parseEcoreDocument } from './ecoreDocument';
import { directChildren } from './ecoreXmlDom';
import { fileBaseNameOf, isFileLocation } from './ecoreDependencies';

/** The Ecore file of a metamodel of the project. */
export interface MetamodelSource {
  id: string;
  fileName?: string;
  displayName?: string;
  fileContent: string;
}

export type FeatureType = 'attribute' | 'reference';

export interface ScenarioFeature {
  /** `nsURI#DeclaringClass.feature`. */
  id: string;
  name: string;
  type: FeatureType;
  /** Same as EMF's `ETypedElement.isMany()`. */
  many: boolean;
  declaringClass: ScenarioClass;
}

export interface ScenarioClass {
  /** `nsURI#Class`, with the nsURI of the package that directly contains the class. */
  id: string;
  name: string;
  /** Names of the subpackages around the class, without the root package. */
  packagePath: string[];
  metamodel: ScenarioMetamodel;
  /** Path of the class in its file, as in a reference to it: `//sub/Person`. */
  fragment: string;
  features: ScenarioFeature[];
  /** References to the supertypes, as written in the file (`#//Base`, `other.ecore#//Base`). */
  superTypeReferences: string[];
}

export interface ScenarioMetamodel {
  id: string;
  label: string;
  /** nsURI of the root package. */
  nsUri: string;
  classes: ScenarioClass[];
  /** nsURIs of all packages of the file. */
  declaredNsUris: Set<string>;
  /** Lower-case file and display names without `.ecore`, to resolve references by file name. */
  fileNames: Set<string>;
}

/** EMF's `ETypedElement.UNBOUNDED_MULTIPLICITY`. `UNSPECIFIED_MULTIPLICITY` (-2) is not many. */
const UNBOUNDED_MULTIPLICITY = -1;

/** Like `ETypedElementImpl.isMany()`: the upper bound is above 1 or unbounded; it defaults to 1. */
export function isManyUpperBound(upperBound: string | null): boolean {
  if (upperBound === null || upperBound.trim() === '') return false;
  const upper = Number.parseInt(upperBound, 10);
  return upper > 1 || upper === UNBOUNDED_MULTIPLICITY;
}

function isPackageElement(element: Element): boolean {
  return element.localName === 'EPackage' || element.localName === 'eSubpackages';
}

function rootPackages(document: Document): Element[] {
  const root = document.documentElement;
  if (isPackageElement(root)) return [root];
  return Array.from(root.children).filter(isPackageElement);
}

/** The reference tokens of an attribute; cross-document entries may carry a type, `ecore:EClass x#//A`. */
function referenceTokens(value: string | null): string[] {
  return (value ?? '').split(/\s+/).filter(token => token.includes('#'));
}

function hrefsOf(parent: Element, localName: string): string[] {
  return directChildren(parent, localName).flatMap(child => referenceTokens(child.getAttribute('href')));
}

/** Supertypes as `eSuperTypes` attribute or elements, or as `eGenericSuperTypes` elements. */
function readSuperTypeReferences(classElement: Element): string[] {
  const generic = directChildren(classElement, 'eGenericSuperTypes').flatMap(element => [
    ...referenceTokens(element.getAttribute('eClassifier')),
    ...hrefsOf(element, 'eClassifier'),
  ]);
  const references = [
    ...referenceTokens(classElement.getAttribute('eSuperTypes')),
    ...hrefsOf(classElement, 'eSuperTypes'),
    ...generic,
  ];
  return [...new Set(references)];
}

function featureType(element: Element): FeatureType | null {
  const type = getElementType(element);
  if (type.includes('EReference')) return 'reference';
  if (type.includes('EAttribute')) return 'attribute';
  return null;
}

function readFeatures(classElement: Element, owner: ScenarioClass, nsUri: string): ScenarioFeature[] {
  const features: ScenarioFeature[] = [];
  for (const element of directChildren(classElement, 'eStructuralFeatures')) {
    const name = element.getAttribute('name');
    const type = featureType(element);
    if (!name || !type) continue;
    features.push({
      id: buildEObjectFeatureId(nsUri, owner.name, name),
      name,
      type,
      many: isManyUpperBound(element.getAttribute('upperBound')),
      declaringClass: owner,
    });
  }
  return features;
}

interface PackageScope {
  element: Element;
  nsUri: string;
  /** Fragment of the package itself, e.g. `//` or `//sub/`. */
  fragmentPrefix: string;
  packagePath: string[];
}

function readPackage(scope: PackageScope, metamodel: ScenarioMetamodel): void {
  metamodel.declaredNsUris.add(scope.nsUri);
  for (const classElement of directChildren(scope.element, 'eClassifiers')) {
    const name = classElement.getAttribute('name');
    if (!name || !getElementType(classElement).includes('EClass')) continue;
    const cls: ScenarioClass = {
      id: buildEObjectId(scope.nsUri, name),
      name,
      packagePath: scope.packagePath,
      metamodel,
      fragment: scope.fragmentPrefix + name,
      features: [],
      superTypeReferences: readSuperTypeReferences(classElement),
    };
    cls.features = readFeatures(classElement, cls, scope.nsUri);
    metamodel.classes.push(cls);
  }
  for (const sub of directChildren(scope.element, 'eSubpackages')) {
    const name = sub.getAttribute('name') ?? '';
    readPackage({
      element: sub,
      // A subpackage without its own nsURI has none in EMF either; the parent's is the closest fit.
      nsUri: sub.getAttribute('nsURI') || scope.nsUri,
      fragmentPrefix: `${scope.fragmentPrefix}${name}/`,
      packagePath: [...scope.packagePath, name],
    }, metamodel);
  }
}

/** Reads one metamodel, or null if its file can't be read or has no nsURI. */
export function readScenarioMetamodel(source: MetamodelSource): ScenarioMetamodel | null {
  const document = parseEcoreDocument(source.fileContent);
  const nsUri = extractNsUriFromEcore(source.fileContent);
  if (!document || !nsUri) return null;
  const roots = rootPackages(document);
  const metamodel: ScenarioMetamodel = {
    id: source.id,
    label: source.displayName || extractEPackageNameFromEcore(source.fileContent) || deriveModelAlias(nsUri),
    nsUri,
    classes: [],
    declaredNsUris: new Set(),
    fileNames: new Set(
      [source.fileName, source.displayName].filter((name): name is string => !!name).map(fileBaseNameOf),
    ),
  };
  roots.forEach((element, index) => readPackage({
    element,
    nsUri: element.getAttribute('nsURI') || nsUri,
    fragmentPrefix: roots.length > 1 ? `/${index}/` : '//',
    packagePath: [],
  }, metamodel));
  return metamodel;
}

/** Reads the metamodels; a second file with the same root nsURI is left out. */
export function readScenarioMetamodels(sources: MetamodelSource[]): ScenarioMetamodel[] {
  const metamodels: ScenarioMetamodel[] = [];
  for (const source of sources) {
    const metamodel = readScenarioMetamodel(source);
    if (metamodel && !metamodels.some(other => other.nsUri === metamodel.nsUri)) metamodels.push(metamodel);
  }
  return metamodels;
}

/** The metamodel files of the meta model boxes on the canvas. */
export function metamodelSourcesFromNodes(nodes: Node[]): MetamodelSource[] {
  return nodes
    .filter(node => node.type === 'ecoreFile' && typeof node.data?.fileContent === 'string')
    .map(node => ({
      id: node.id,
      fileName: node.data.fileName,
      displayName: node.data.displayName,
      fileContent: node.data.fileContent,
    }));
}

function targetMetamodels(location: string, own: ScenarioMetamodel, metamodels: ScenarioMetamodel[]): ScenarioMetamodel[] {
  if (location === '') return [own];
  const byNsUri = metamodels.filter(metamodel => metamodel.declaredNsUris.has(location));
  if (byNsUri.length > 0 || !isFileLocation(location)) return byNsUri;
  const fileName = fileBaseNameOf(location);
  return metamodels.filter(metamodel => metamodel.fileNames.has(fileName));
}

/** The class a reference like `#//Base` or `other.ecore#//sub/Base` points to, if it is in the project. */
export function resolveClassReference(
  reference: string,
  from: ScenarioMetamodel,
  metamodels: ScenarioMetamodel[],
): ScenarioClass | undefined {
  const hash = reference.indexOf('#');
  const fragment = reference.slice(hash + 1);
  for (const metamodel of targetMetamodels(reference.slice(0, hash), from, metamodels)) {
    const found = metamodel.classes.find(cls => cls.fragment === fragment);
    if (found) return found;
  }
  return undefined;
}

/** The direct supertypes of a class that are in the project. */
export function superTypesOf(cls: ScenarioClass, metamodels: ScenarioMetamodel[]): ScenarioClass[] {
  return cls.superTypeReferences
    .map(reference => resolveClassReference(reference, cls.metamodel, metamodels))
    .filter((superType): superType is ScenarioClass => superType !== undefined);
}

/**
 * The features of a class: its own first, then inherited ones. A supertype reached twice (diamond)
 * or in a cycle is visited only once.
 */
export function allFeaturesOf(cls: ScenarioClass, metamodels: ScenarioMetamodel[]): ScenarioFeature[] {
  const visited: ScenarioClass[] = [cls];
  const features: ScenarioFeature[] = [];
  // Breadth first: `visited` grows while it is walked, and holds every class only once.
  for (let index = 0; index < visited.length; index++) {
    const current = visited[index];
    features.push(...current.features.filter(feature => !features.some(known => known.id === feature.id)));
    for (const superType of superTypesOf(current, metamodels)) {
      if (!visited.includes(superType)) visited.push(superType);
    }
  }
  return features;
}

export function findMetamodel(metamodels: ScenarioMetamodel[], nsUri: string): ScenarioMetamodel | undefined {
  return metamodels.find(metamodel => metamodel.nsUri === nsUri);
}

export function findClass(metamodel: ScenarioMetamodel | undefined, classId: string): ScenarioClass | undefined {
  return metamodel?.classes.find(cls => cls.id === classId);
}

/** Name of a class with its subpackages, e.g. `blocks.ports.Port`. */
export function qualifiedClassName(cls: ScenarioClass): string {
  return [...cls.packagePath, cls.name].join('.');
}
