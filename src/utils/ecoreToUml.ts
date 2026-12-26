import {
  formatEcoreMultiplicity,
  formatMultiplicity,
  parseMultiplicity,
} from './umlMultiplicity';
import { applyUmlDiagramLayout } from './umlClassLayout';
import { GENMODEL_ANNOTATION_SOURCE } from './ecoreXmlNamespaces';
import { collectClassElements, getElementType, parseEcoreDocument } from './ecoreDocument';
import { createUmlElementId } from './umlIds';

export interface UMLAttribute {
  id: string;
  name: string;
  type: string;
  visibility: '+' | '-' | '#';
  documentation?: string;
  /**
   * Id this attribute had in the loaded file. The editor id stays fixed when the class is
   * renamed; saving uses this to update the attribute's original Ecore element.
   */
  originId?: string;
  /** In a project: the attribute is deleted and shown greyed out until it is restored. */
  deleted?: boolean;
}

export type UMLVisibility = UMLAttribute['visibility'];

export const UML_VISIBILITY_OPTIONS: readonly UMLVisibility[] = ['+', '-', '#'];

/** Ecore annotation source for UML visibility (+ / - / #). */
export const UML_VISIBILITY_ANNOTATION = 'uml.visibility';
/**
 * Ecore annotation source for the UML multiplicity of an association end that the Ecore bounds
 * cannot express: the source end (Ecore only has the target bounds), or a target written
 * differently from its bounds (`*` for 0..*).
 */
export const UML_MULTIPLICITY_ANNOTATION = 'uml.multiplicity';
export const UML_MULTIPLICITY_SOURCE_KEY = 'source';
export const UML_MULTIPLICITY_TARGET_KEY = 'target';
/** Standard Ecore/GenModel annotation source for element documentation. */
export const ECORE_DOCUMENTATION_ANNOTATION = GENMODEL_ANNOTATION_SOURCE;

function directChildElements(element: Element, tagName: string): Element[] {
  return Array.from(element.children).filter(child => child.localName === tagName);
}

/** Read documentation directly attached to this Ecore element. */
export function parseEcoreDocumentation(element: Element): string | undefined {
  for (const annotation of directChildElements(element, 'eAnnotations')) {
    if (annotation.getAttribute('source') !== ECORE_DOCUMENTATION_ANNOTATION) continue;
    for (const detail of directChildElements(annotation, 'details')) {
      if (detail.getAttribute('key') === 'documentation') {
        return detail.getAttribute('value') ?? '';
      }
    }
  }
  return undefined;
}

/** UML multiplicities stored next to the Ecore bounds; a missing key means "derive from bounds". */
export interface StoredMultiplicity {
  source?: string;
  target?: string;
}

function parseStoredMultiplicity(element: Element): StoredMultiplicity {
  const stored: StoredMultiplicity = {};
  for (const annotation of directChildElements(element, 'eAnnotations')) {
    if (annotation.getAttribute('source') !== UML_MULTIPLICITY_ANNOTATION) continue;
    for (const detail of directChildElements(annotation, 'details')) {
      const value = detail.getAttribute('value') ?? '';
      if (detail.getAttribute('key') === UML_MULTIPLICITY_SOURCE_KEY) stored.source = value;
      if (detail.getAttribute('key') === UML_MULTIPLICITY_TARGET_KEY) stored.target = value;
    }
  }
  return stored;
}

export function parseUmlVisibility(element: Element): UMLVisibility {
  for (const ann of element.querySelectorAll('eAnnotations')) {
    if (ann.getAttribute('source') !== UML_VISIBILITY_ANNOTATION) continue;
    for (const det of ann.querySelectorAll('details')) {
      if (det.getAttribute('key') !== 'symbol') continue;
      const value = det.getAttribute('value');
      if (value === '+' || value === '-' || value === '#') return value;
    }
  }
  return '+';
}

export interface UMLOperation {
  id: string;
  name: string;
  returnType: string;
  visibility: UMLVisibility;
  documentation?: string;
  /** Id the operation had when its file was loaded; see {@link UMLAttribute.originId}. */
  originId?: string;
  /** In a project: the operation is deleted and shown greyed out until it is restored. */
  deleted?: boolean;
}

/**
 * A supertype, or the type of an attribute or reference, that names a class the metamodel does not
 * have. There is no class to draw an arrow to, so it is only listed as a problem.
 */
export interface UMLBrokenReference {
  kind: 'attribute' | 'reference' | 'supertype';
  /** Name of the attribute or reference; empty for a supertype. */
  name: string;
  /** Name of the missing class. */
  targetName: string;
}

export interface UMLClass {
  id: string;       // fixed id; renaming the class does not change it
  name: string;     // display name (editable)
  isAbstract: boolean;
  isInterface: boolean;
  documentation?: string;
  attributes: UMLAttribute[];
  operations: UMLOperation[];
  x: number;
  y: number;
  /**
   * Names of the (sub-)packages that contain the class, outermost first. The single root
   * package of a file is left out, so classes directly in it have no path.
   */
  packagePath?: string[];
  /** What the class refers to that does not exist; left out if there is nothing. */
  brokenReferences?: UMLBrokenReference[];
  /**
   * Id the class had in the loaded file (its sanitized name). Saving uses it to update that
   * class's original Ecore element. A rename does not change `id` or `originId`.
   */
  originId?: string;
  /** In a project: the class is deleted and shown greyed out until it is restored. */
  deleted?: boolean;
}

/**
 * `originId` of a class added in the editor (new or pasted). It never takes over the element of a
 * deleted class of the same name when saving.
 */
export const UML_NEW_CLASS_ORIGIN = '';

export type UMLRelType = 'inheritance' | 'composition' | 'association';

export interface UMLRelationship {
  id: string;
  /**
   * Id this relationship had in the loaded file (`rel-0`, …). The editor id is a new fixed id.
   * Saving uses this to update the original Ecore reference or super type.
   */
  originId?: string;
  sourceId: string;
  targetId: string;
  type: UMLRelType;
  label?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  documentation?: string;
  /** In a project: the reference is deleted and shown greyed out until it is restored. */
  deleted?: boolean;
}

export interface UMLModel {
  classes: UMLClass[];
  relationships: UMLRelationship[];
}

/** Primitive attribute types shown in the UML editor dropdown. */
export const UML_PRIMITIVE_ATTRIBUTE_TYPES = [
  'String',
  'Int',
  'Boolean',
  'Float',
  'Double',
  'Long',
  'Short',
  'Char',
  'Byte',
  'Date',
] as const;

export const UML_OPERATION_RETURN_TYPES = [...UML_PRIMITIVE_ATTRIBUTE_TYPES, 'Void'] as const;

const ETYPE_TO_DISPLAY: Record<string, string> = {
  EString: 'String',
  EInt: 'Int',
  EBoolean: 'Boolean',
  EFloat: 'Float',
  EDouble: 'Double',
  ELong: 'Long',
  EShort: 'Short',
  EChar: 'Char',
  EByte: 'Byte',
  EDate: 'Date',
};

/** Map ecore type names (EString) to editor labels (String). */
export function normalizeAttributeTypeDisplay(type: string): string {
  const display = ETYPE_TO_DISPLAY[type] ?? type;
  return isPrimitiveAttributeType(display) ? display : 'String';
}

/** UML attributes may only use built-in primitive types — not class names. */
export function isPrimitiveAttributeType(type: string): boolean {
  const normalized = ETYPE_TO_DISPLAY[type] ?? type;
  return (UML_PRIMITIVE_ATTRIBUTE_TYPES as readonly string[]).includes(normalized);
}

/** Primitive types only — class names are modeled as associations, not attribute types. */
export function buildAttributeTypeOptions(currentType?: string): string[] {
  const options = [...UML_PRIMITIVE_ATTRIBUTE_TYPES];
  const normalized = currentType ? normalizeAttributeTypeDisplay(currentType) : undefined;
  if (normalized && !options.includes(normalized as typeof options[number])) {
    options.push(normalized as typeof options[number]);
  }
  return options;
}

export function normalizeOperationReturnType(type: string): string {
  if (type === 'EVoid' || type === 'Void') return 'Void';
  const display = normalizeAttributeTypeDisplay(type);
  return (UML_OPERATION_RETURN_TYPES as readonly string[]).includes(display) ? display : 'Void';
}

export function buildOperationReturnTypeOptions(currentType?: string): string[] {
  const options = [...UML_OPERATION_RETURN_TYPES];
  const normalized = currentType ? normalizeOperationReturnType(currentType) : undefined;
  if (normalized && !options.includes(normalized as typeof options[number])) {
    options.push(normalized as typeof options[number]);
  }
  return options;
}

/** Pick a name not already in `existingNames` (case-insensitive), adding 2, 3, … if needed. */
function nextUniqueName(existingNames: Iterable<string>, base: string, fallback: string): string {
  const taken = new Set(
    Array.from(existingNames, n => n.trim().toLowerCase()).filter(Boolean),
  );
  const root = base.trim() || fallback;
  if (!taken.has(root.toLowerCase())) return root;
  let suffix = 2;
  while (taken.has(`${root}${suffix}`.toLowerCase())) suffix++;
  return `${root}${suffix}`;
}

/** Pick a name that is not already used among class attributes (case-insensitive). */
export function nextUniqueAttributeName(
  existingNames: Iterable<string>,
  base = 'attribute',
): string {
  return nextUniqueName(existingNames, base, 'attribute');
}

/** Pick a unique operation name within a class (case-insensitive). */
export function nextUniqueOperationName(
  existingNames: Iterable<string>,
  base = 'operation',
): string {
  return nextUniqueName(existingNames, base, 'operation');
}

function sanitize(name: string) {
  return name.replace(/\W/g, '_');
}

/** The name of the type an `eType` points to: `EString` for `ecore:EDataType …Ecore#//EString`. */
export function parseTypeName(eType: string): string {
  const cleaned = eType.split('#').pop() || eType;
  const parts = cleaned.replace(/^\/\//, '').split('/');
  return parts.at(-1) || 'Unknown';
}

/**
 * The name of the missing type a reference such as `#//Person` points to, or `undefined` if the type
 * exists or can't be checked: built-in types, types of other files and references by position.
 */
export function missingTypeName(href: string, hasType: (name: string) => boolean): string | undefined {
  const reference = href.trim();
  if (!reference.startsWith('#//') || reference.includes('@')) return undefined;
  const name = parseTypeName(reference);
  return isPrimitiveAttributeType(name) || hasType(name) ? undefined : name;
}

function isClassTypeReference(eType: string, classIds: Set<string>): boolean {
  if (!eType.includes('#')) return false;
  const targetId = sanitize(parseTypeName(eType));
  return classIds.has(targetId);
}

/**
 * The Ecore elements the parts of a loaded UML model come from, by each part's `originId`.
 * Saving patches these elements, so everything the UML editor does not show survives.
 * Editor ids are new on every read and are not these keys.
 */
export interface UmlEcoreOrigins {
  classes: Map<string, Element>;
  attributes: Map<string, Element>;
  operations: Map<string, Element>;
  /** Relationship id → the EReference (or class-typed EAttribute) it was read from. */
  references: Map<string, Element>;
  /** Inheritance relationship id → the class and the `eSuperTypes` entry it was read from. */
  superTypes: Map<string, { owner: Element; token: string }>;
}

function createOrigins(): UmlEcoreOrigins {
  return {
    classes: new Map(),
    attributes: new Map(),
    operations: new Map(),
    references: new Map(),
    superTypes: new Map(),
  };
}

interface DeferredClassRef {
  element: Element;
  sourceId: string;
  targetId: string;
  name: string;
  lower: string | null;
  upper: string | null;
  documentation?: string;
  storedMultiplicity: StoredMultiplicity;
}

const EMPTY_UML_MODEL: UMLModel = { classes: [], relationships: [] };

function buildClassIdSet(classElems: Element[]): Set<string> {
  return new Set(classElems.map(cls => sanitize(cls.getAttribute('name') || 'Unknown')));
}

function parseClassAttributes(
  cls: Element,
  id: string,
  classIds: Set<string>,
  deferredClassRefs: DeferredClassRef[],
  origins: UmlEcoreOrigins,
): UMLAttribute[] {
  const attributes: UMLAttribute[] = [];
  let attrIdx = 0;

  for (const feat of cls.querySelectorAll('eStructuralFeatures')) {
    if (getElementType(feat).includes('EReference')) continue;

    const attrName = feat.getAttribute('name') || 'attr';
    const eType = feat.getAttribute('eType') || 'EString';
    const typeName = parseTypeName(eType);

    if (isClassTypeReference(eType, classIds)) {
      deferredClassRefs.push({
        element: feat,
        sourceId: id,
        targetId: sanitize(typeName),
        name: attrName,
        lower: feat.getAttribute('lowerBound'),
        upper: feat.getAttribute('upperBound'),
        documentation: parseEcoreDocumentation(feat),
        storedMultiplicity: parseStoredMultiplicity(feat),
      });
      continue;
    }

    if (!isPrimitiveAttributeType(typeName)) continue;

    const originId = `${id}-${attrIdx++}`;
    origins.attributes.set(originId, feat);
    attributes.push({
      id: createUmlElementId(),
      originId,
      name: nextUniqueAttributeName(attributes.map(a => a.name), attrName),
      type: normalizeAttributeTypeDisplay(typeName),
      visibility: parseUmlVisibility(feat),
      documentation: parseEcoreDocumentation(feat),
    });
  }

  return attributes;
}

function parseClassOperations(cls: Element, id: string, origins: UmlEcoreOrigins): UMLOperation[] {
  const operations: UMLOperation[] = [];
  let opIdx = 0;

  for (const op of cls.querySelectorAll('eOperations')) {
    const opName = op.getAttribute('name') || 'operation';
    const typeName = parseTypeName(op.getAttribute('eType') || '//EVoid');
    const originId = `${id}-op-${opIdx++}`;
    origins.operations.set(originId, op);
    operations.push({
      id: createUmlElementId(),
      originId,
      name: nextUniqueOperationName(operations.map(o => o.name), opName),
      returnType: normalizeOperationReturnType(typeName),
      visibility: parseUmlVisibility(op),
      documentation: parseEcoreDocumentation(op),
    });
  }

  return operations;
}

function findBrokenReferences(cls: Element, hasType: (name: string) => boolean): UMLBrokenReference[] {
  const broken: UMLBrokenReference[] = [];
  const check = (kind: UMLBrokenReference['kind'], name: string, href: string) => {
    const targetName = missingTypeName(href, hasType);
    if (targetName !== undefined) broken.push({ kind, name, targetName });
  };
  for (const superType of (cls.getAttribute('eSuperTypes') ?? '').split(/\s+/)) {
    check('supertype', '', superType);
  }
  for (const feature of cls.querySelectorAll('eStructuralFeatures')) {
    const kind = getElementType(feature).includes('EReference') ? 'reference' : 'attribute';
    check(kind, feature.getAttribute('name') ?? '', feature.getAttribute('eType') ?? '');
  }
  return broken;
}

function isPackageElement(element: Element): boolean {
  return element.localName === 'EPackage' || element.localName === 'eSubpackages';
}

/** Names of the packages around a class, without the single root package of the document. */
export function parseEcorePackagePath(cls: Element): string[] {
  const packages: Element[] = [];
  for (let parent = cls.parentElement; parent; parent = parent.parentElement) {
    if (isPackageElement(parent)) packages.unshift(parent);
  }
  const root = packages[0];
  const rootIsOnlyPackage = root?.ownerDocument.documentElement === root;
  return (rootIsOnlyPackage ? packages.slice(1) : packages)
    .map(pkg => pkg.getAttribute('name') || 'package');
}

function buildUmlClass(
  cls: Element,
  classIds: Set<string>,
  deferredClassRefs: DeferredClassRef[],
  origins: UmlEcoreOrigins,
): UMLClass {
  const rawName = cls.getAttribute('name') || 'Unknown';
  // File identity stays the sanitized name. The editor id is new on every read and does not
  // change when the class is renamed.
  const originId = sanitize(rawName);
  const packagePath = parseEcorePackagePath(cls);

  return {
    id: createUmlElementId(),
    name: rawName,
    originId,
    isAbstract: cls.getAttribute('abstract') === 'true',
    isInterface: cls.getAttribute('interface') === 'true',
    documentation: parseEcoreDocumentation(cls),
    attributes: parseClassAttributes(cls, originId, classIds, deferredClassRefs, origins),
    operations: parseClassOperations(cls, originId, origins),
    x: 0,
    y: 0,
    ...(packagePath.length > 0 ? { packagePath } : {}),
  };
}

function buildClassMap(
  classElems: Element[],
  classIds: Set<string>,
  origins: UmlEcoreOrigins,
): { classMap: Map<string, UMLClass>; deferredClassRefs: DeferredClassRef[] } {
  const classMap = new Map<string, UMLClass>();
  const deferredClassRefs: DeferredClassRef[] = [];

  classElems.forEach(cls => {
    const umlClass = buildUmlClass(cls, classIds, deferredClassRefs, origins);
    const key = umlClass.originId ?? umlClass.id;
    classMap.set(key, umlClass);
    origins.classes.set(key, cls);
  });

  return { classMap, deferredClassRefs };
}

/**
 * The multiplicities of an association from the bounds of its reference as written in the file
 * (`null` if left out) and the multiplicities stored in its annotation.
 */
export function buildReferenceMultiplicities(
  lower: string | null,
  upper: string | null,
  stored: StoredMultiplicity,
): {
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
} {
  const boundsMultiplicity = formatEcoreMultiplicity(lower, upper);
  // Keep the stored spelling (`*`) only while it still matches the bounds, so editing the
  // bounds in another tool wins over a stale annotation.
  const storedBounds = stored.target ? parseMultiplicity(stored.target) : undefined;
  const storedTargetMatchesBounds = storedBounds !== undefined
    && formatMultiplicity(storedBounds.lower, storedBounds.upper) === boundsMultiplicity;
  const targetMultiplicity = storedTargetMatchesBounds ? stored.target : boundsMultiplicity;

  let sourceMultiplicity: string | undefined;
  if (stored.source !== undefined) {
    sourceMultiplicity = stored.source || undefined;
  } else if (targetMultiplicity !== undefined) {
    sourceMultiplicity = '1';
  }
  return { sourceMultiplicity, targetMultiplicity };
}

function classByNameKey(
  classMap: Map<string, UMLClass>,
  nameKey: string,
): UMLClass | undefined {
  return nameKey ? classMap.get(nameKey) : undefined;
}

function nextRelationship(
  relIdx: { value: number },
  fields: Omit<UMLRelationship, 'id' | 'originId'>,
): UMLRelationship {
  return {
    ...fields,
    id: createUmlElementId(),
    originId: `rel-${relIdx.value++}`,
  };
}

function appendInheritanceRelationships(
  relationships: UMLRelationship[],
  relIdx: { value: number },
  cls: Element,
  sourceId: string,
  classMap: Map<string, UMLClass>,
  origins: UmlEcoreOrigins,
): void {
  const superTypes = cls.getAttribute('eSuperTypes');
  if (!superTypes) return;

  for (const superType of superTypes.trim().split(/\s+/)) {
    const parent = classByNameKey(classMap, sanitize(parseTypeName(superType)));
    if (!parent || parent.id === sourceId) continue;

    const relationship = nextRelationship(relIdx, {
      sourceId,
      targetId: parent.id,
      type: 'inheritance',
    });
    origins.superTypes.set(relationship.originId!, { owner: cls, token: superType });
    relationships.push(relationship);
  }
}

function appendReferenceRelationships(
  relationships: UMLRelationship[],
  relIdx: { value: number },
  cls: Element,
  sourceId: string,
  classMap: Map<string, UMLClass>,
  origins: UmlEcoreOrigins,
): void {
  for (const feat of cls.querySelectorAll('eStructuralFeatures')) {
    if (!getElementType(feat).includes('EReference')) continue;

    const target = classByNameKey(
      classMap,
      sanitize(parseTypeName(feat.getAttribute('eType') || '')),
    );
    if (!target || target.id === sourceId) continue;

    const multiplicities = buildReferenceMultiplicities(
      feat.getAttribute('lowerBound'),
      feat.getAttribute('upperBound'),
      parseStoredMultiplicity(feat),
    );

    const relationship = nextRelationship(relIdx, {
      sourceId,
      targetId: target.id,
      type: feat.getAttribute('containment') === 'true' ? 'composition' : 'association',
      label: feat.getAttribute('name') || undefined,
      documentation: parseEcoreDocumentation(feat),
      ...multiplicities,
    });
    origins.references.set(relationship.originId!, feat);
    relationships.push(relationship);
  }
}

function appendDeferredRelationships(
  relationships: UMLRelationship[],
  relIdx: { value: number },
  deferredClassRefs: DeferredClassRef[],
  classMap: Map<string, UMLClass>,
  origins: UmlEcoreOrigins,
): void {
  for (const ref of deferredClassRefs) {
    const source = classByNameKey(classMap, ref.sourceId);
    const target = classByNameKey(classMap, ref.targetId);
    if (!source || !target || source.id === target.id) continue;

    const multiplicities = buildReferenceMultiplicities(
      ref.lower,
      ref.upper,
      ref.storedMultiplicity,
    );
    const relationship = nextRelationship(relIdx, {
      sourceId: source.id,
      targetId: target.id,
      type: 'association',
      label: ref.name || undefined,
      documentation: ref.documentation,
      ...multiplicities,
    });
    origins.references.set(relationship.originId!, ref.element);
    relationships.push(relationship);
  }
}

function buildRelationships(
  classElems: Element[],
  classMap: Map<string, UMLClass>,
  deferredClassRefs: DeferredClassRef[],
  origins: UmlEcoreOrigins,
): UMLRelationship[] {
  const relationships: UMLRelationship[] = [];
  const relIdx = { value: 0 };

  classElems.forEach(cls => {
    const source = classByNameKey(classMap, sanitize(cls.getAttribute('name') || 'Unknown'));
    if (!source) return;
    appendInheritanceRelationships(relationships, relIdx, cls, source.id, classMap, origins);
    appendReferenceRelationships(relationships, relIdx, cls, source.id, classMap, origins);
  });

  appendDeferredRelationships(relationships, relIdx, deferredClassRefs, classMap, origins);
  return relationships;
}

function addBrokenReferences(
  document: Document,
  classMap: Map<string, UMLClass>,
  origins: UmlEcoreOrigins,
): void {
  const typeNames = new Set(
    Array.from(document.querySelectorAll('eClassifiers'), element => element.getAttribute('name')),
  );
  for (const [key, element] of origins.classes) {
    const broken = findBrokenReferences(element, name => typeNames.has(name));
    const umlClass = classMap.get(key);
    if (umlClass && broken.length > 0) umlClass.brokenReferences = broken;
  }
}

/** A parsed Ecore file: its document, the UML model read from it, and where each part came from. */
export interface ParsedEcoreUml {
  document: Document;
  /** The model as `ecoreToUml` reads it, without diagram positions. */
  model: UMLModel;
  origins: UmlEcoreOrigins;
}

/** Read an Ecore file into a UML model and remember the element each part came from. */
export function parseEcoreUml(ecoreContent: string): ParsedEcoreUml | null {
  try {
    const document = parseEcoreDocument(ecoreContent);
    if (!document) return null;

    const origins = createOrigins();
    const classElems = collectClassElements(document);
    const classIds = buildClassIdSet(classElems);
    const { classMap, deferredClassRefs } = buildClassMap(classElems, classIds, origins);
    const relationships = buildRelationships(classElems, classMap, deferredClassRefs, origins);
    addBrokenReferences(document, classMap, origins);
    return {
      document,
      model: { classes: Array.from(classMap.values()), relationships },
      origins,
    };
  } catch {
    return null;
  }
}

export function ecoreToUml(ecoreContent: string): UMLModel {
  const parsed = parseEcoreUml(ecoreContent);
  if (!parsed || parsed.model.classes.length === 0) return EMPTY_UML_MODEL;
  try {
    const { classes, relationships } = parsed.model;
    applyUmlDiagramLayout(classes, relationships);
    return { classes, relationships };
  } catch {
    return EMPTY_UML_MODEL;
  }
}
