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
interface StoredMultiplicity {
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
}

export type UMLRelType = 'inheritance' | 'composition' | 'association';

export interface UMLRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: UMLRelType;
  label?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  documentation?: string;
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

function parseTypeName(eType: string): string {
  const cleaned = eType.split('#').pop() || eType;
  const parts = cleaned.replace(/^\/\//, '').split('/');
  return parts.at(-1) || 'Unknown';
}

function isClassTypeReference(eType: string, classNameKeys: Set<string>): boolean {
  if (!eType.includes('#')) return false;
  return classNameKeys.has(sanitize(parseTypeName(eType)));
}

interface DeferredClassRef {
  sourceId: string;
  targetKey: string;
  name: string;
  lower: string | null;
  upper: string | null;
  documentation?: string;
  storedMultiplicity: StoredMultiplicity;
}

const EMPTY_UML_MODEL: UMLModel = { classes: [], relationships: [] };

/** Sanitized class names, used only to resolve ecore type references while parsing. */
function buildClassNameKeys(classElems: Element[]): Set<string> {
  return new Set(classElems.map(cls => sanitize(cls.getAttribute('name') || 'Unknown')));
}

function parseClassAttributes(
  cls: Element,
  classId: string,
  classNameKeys: Set<string>,
  deferredClassRefs: DeferredClassRef[],
): UMLAttribute[] {
  const attributes: UMLAttribute[] = [];

  for (const feat of cls.querySelectorAll('eStructuralFeatures')) {
    if (getElementType(feat).includes('EReference')) continue;

    const attrName = feat.getAttribute('name') || 'attr';
    const eType = feat.getAttribute('eType') || 'EString';
    const typeName = parseTypeName(eType);

    if (isClassTypeReference(eType, classNameKeys)) {
      deferredClassRefs.push({
        sourceId: classId,
        targetKey: sanitize(typeName),
        name: attrName,
        lower: feat.getAttribute('lowerBound'),
        upper: feat.getAttribute('upperBound'),
        documentation: parseEcoreDocumentation(feat),
        storedMultiplicity: parseStoredMultiplicity(feat),
      });
      continue;
    }

    if (!isPrimitiveAttributeType(typeName)) continue;

    attributes.push({
      id: createUmlElementId(),
      name: nextUniqueAttributeName(attributes.map(a => a.name), attrName),
      type: normalizeAttributeTypeDisplay(typeName),
      visibility: parseUmlVisibility(feat),
      documentation: parseEcoreDocumentation(feat),
    });
  }

  return attributes;
}

function parseClassOperations(cls: Element): UMLOperation[] {
  const operations: UMLOperation[] = [];

  for (const op of cls.querySelectorAll('eOperations')) {
    const opName = op.getAttribute('name') || 'operation';
    const typeName = parseTypeName(op.getAttribute('eType') || '//EVoid');
    operations.push({
      id: createUmlElementId(),
      name: nextUniqueOperationName(operations.map(o => o.name), opName),
      returnType: normalizeOperationReturnType(typeName),
      visibility: parseUmlVisibility(op),
      documentation: parseEcoreDocumentation(op),
    });
  }

  return operations;
}

function buildUmlClass(
  cls: Element,
  classNameKeys: Set<string>,
  deferredClassRefs: DeferredClassRef[],
): UMLClass {
  const rawName = cls.getAttribute('name') || 'Unknown';
  const id = createUmlElementId();

  return {
    id,
    name: rawName,
    isAbstract: cls.getAttribute('abstract') === 'true',
    isInterface: cls.getAttribute('interface') === 'true',
    documentation: parseEcoreDocumentation(cls),
    attributes: parseClassAttributes(cls, id, classNameKeys, deferredClassRefs),
    operations: parseClassOperations(cls),
    x: 0,
    y: 0,
  };
}

/** Classes keyed by sanitized name so ecore type references can be resolved to fixed ids. */
function buildClassMap(
  classElems: Element[],
  classNameKeys: Set<string>,
): { classMap: Map<string, UMLClass>; deferredClassRefs: DeferredClassRef[] } {
  const classMap = new Map<string, UMLClass>();
  const deferredClassRefs: DeferredClassRef[] = [];

  classElems.forEach(cls => {
    const umlClass = buildUmlClass(cls, classNameKeys, deferredClassRefs);
    classMap.set(sanitize(umlClass.name), umlClass);
  });

  return { classMap, deferredClassRefs };
}

function buildReferenceMultiplicities(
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

function appendInheritanceRelationships(
  relationships: UMLRelationship[],
  cls: Element,
  source: UMLClass,
  classMap: Map<string, UMLClass>,
): void {
  const superTypes = cls.getAttribute('eSuperTypes');
  if (!superTypes) return;

  for (const superType of superTypes.trim().split(/\s+/)) {
    const parent = classByNameKey(classMap, sanitize(parseTypeName(superType)));
    if (!parent || parent.id === source.id) continue;

    relationships.push({
      id: createUmlElementId(),
      sourceId: source.id,
      targetId: parent.id,
      type: 'inheritance',
    });
  }
}

function appendReferenceRelationships(
  relationships: UMLRelationship[],
  cls: Element,
  source: UMLClass,
  classMap: Map<string, UMLClass>,
): void {
  for (const feat of cls.querySelectorAll('eStructuralFeatures')) {
    if (!getElementType(feat).includes('EReference')) continue;

    const target = classByNameKey(
      classMap,
      sanitize(parseTypeName(feat.getAttribute('eType') || '')),
    );
    if (!target || target.id === source.id) continue;

    const multiplicities = buildReferenceMultiplicities(
      feat.getAttribute('lowerBound'),
      feat.getAttribute('upperBound'),
      parseStoredMultiplicity(feat),
    );

    relationships.push({
      id: createUmlElementId(),
      sourceId: source.id,
      targetId: target.id,
      type: feat.getAttribute('containment') === 'true' ? 'composition' : 'association',
      label: feat.getAttribute('name') || undefined,
      documentation: parseEcoreDocumentation(feat),
      ...multiplicities,
    });
  }
}

function appendDeferredRelationships(
  relationships: UMLRelationship[],
  deferredClassRefs: DeferredClassRef[],
  classMap: Map<string, UMLClass>,
): void {
  for (const ref of deferredClassRefs) {
    const target = classByNameKey(classMap, ref.targetKey);
    if (!target || ref.sourceId === target.id) continue;

    const multiplicities = buildReferenceMultiplicities(
      ref.lower,
      ref.upper,
      ref.storedMultiplicity,
    );
    relationships.push({
      id: createUmlElementId(),
      sourceId: ref.sourceId,
      targetId: target.id,
      type: 'association',
      label: ref.name || undefined,
      documentation: ref.documentation,
      ...multiplicities,
    });
  }
}

function buildRelationships(
  classElems: Element[],
  classMap: Map<string, UMLClass>,
  deferredClassRefs: DeferredClassRef[],
): UMLRelationship[] {
  const relationships: UMLRelationship[] = [];

  classElems.forEach(cls => {
    const source = classByNameKey(classMap, sanitize(cls.getAttribute('name') || 'Unknown'));
    if (!source) return;
    appendInheritanceRelationships(relationships, cls, source, classMap);
    appendReferenceRelationships(relationships, cls, source, classMap);
  });

  appendDeferredRelationships(relationships, deferredClassRefs, classMap);
  return relationships;
}

export function ecoreToUml(ecoreContent: string): UMLModel {
  try {
    const xmlDoc = parseEcoreDocument(ecoreContent);
    if (!xmlDoc) return EMPTY_UML_MODEL;

    const classElems = collectClassElements(xmlDoc);
    if (classElems.length === 0) return EMPTY_UML_MODEL;

    const classNameKeys = buildClassNameKeys(classElems);
    const { classMap, deferredClassRefs } = buildClassMap(classElems, classNameKeys);
    const relationships = buildRelationships(classElems, classMap, deferredClassRefs);
    const classes = Array.from(classMap.values());

    applyUmlDiagramLayout(classes, relationships);
    return { classes, relationships };
  } catch {
    return EMPTY_UML_MODEL;
  }
}
