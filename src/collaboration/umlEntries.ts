import * as Y from 'yjs';
import {
  CLASSIFIERS,
  PACKAGE,
  type ElementRefValue,
  type ExtraElement,
} from './document';
import {
  buildReferenceMultiplicities,
  isPrimitiveAttributeType,
  missingTypeName,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  parseTypeName,
  UML_MULTIPLICITY_ANNOTATION,
  UML_MULTIPLICITY_SOURCE_KEY,
  UML_MULTIPLICITY_TARGET_KEY,
  UML_VISIBILITY_ANNOTATION,
  type StoredMultiplicity,
  type UMLAttribute,
  type UMLBrokenReference,
  type UMLClass,
  type UMLModel,
  type UMLOperation,
  type UMLRelationship,
  type UMLVisibility,
} from '../utils/ecoreToUml';
import { parseMultiplicity } from '../utils/umlMultiplicity';

/** A metamodel's entries in the shared document, as the UML panel shows them. */
export interface UmlEntries {
  /**
   * The classes and what the panel shows of them, with the document's IDs: a class's ID is its
   * classifier ID, a member's ID is the member's, and an association's ID is that of the reference
   * (or class-typed attribute) it stands for. Inheritance arrows get {@link supertypeRelationshipId}.
   * Classes are at `0, 0`: the panel places them from the document's `umlLayout`. Deleted classes
   * and members are included and marked `deleted`.
   */
  model: UMLModel;
  /** Whether users may edit the metamodel; `false` if the entries can't represent all of it. */
  editable: boolean;
  /** Why the metamodel isn't editable; empty if it is. */
  problems: string[];
}

/** ID of the inheritance arrow from a class to one of its supertypes. */
export function supertypeRelationshipId(classId: string, supertypeId: string): string {
  return `${classId}/supertype/${supertypeId}`;
}

/**
 * Reads a metamodel's entries (`package` and `classifiers`) as the UML panel's model.
 * Returns `undefined` while the document has no entries for it, e.g. right after it was added.
 *
 * The panel shows what the ecore file the server would write shows when it is opened: classes
 * (enums and data types aren't shown), attributes of a built-in type, operations, and references
 * and class-typed attributes to another class as arrows. Deleted classes and members stay in the
 * model, marked `deleted`, so the panel can grey them out until they are restored.
 */
export function readUmlEntries(doc: Y.Doc, sourceId: number): UmlEntries | undefined {
  const key = String(sourceId);
  const pkg = doc.getMap(PACKAGE).get(key);
  if (!(pkg instanceof Y.Map)) {
    return undefined;
  }
  const classifiers = mapOf(doc.getMap(CLASSIFIERS).get(key));

  const classes = [...classifiers].filter(
    (entry): entry is [string, Y.Map<unknown>] =>
      entry[1] instanceof Y.Map && entry[1].get('kind') === 'class',
  );
  const classIds = new Set(classes.map(([id]) => id));
  // Inheritance first, then references, then class-typed attributes, as when an ecore is opened.
  const relationships: UMLRelationship[] = [
    ...classes.flatMap(([id, classifier]) => readSupertypes(id, classifier, classIds)),
    ...classes.flatMap(([id, classifier]) => readAssociations(id, classifier, 'references', classIds)),
    ...classes.flatMap(([id, classifier]) => readAssociations(id, classifier, 'attributes', classIds)),
  ];

  return {
    model: { classes: classes.map(([id, classifier]) => readClass(id, classifier, classifiers)), relationships },
    editable: pkg.get('editable') === true,
    problems: strings(pkg.get('problems')),
  };
}

function readClass(id: string, classifier: Y.Map<unknown>, classifiers: Y.Map<unknown>): UMLClass {
  const description = text(classifier.get('description'));
  const deleted = isDeleted(classifier);
  const brokenReferences = deleted ? [] : readBrokenReferences(classifier, classifiers);
  return {
    id,
    name: text(classifier.get('name')),
    isAbstract: classifier.get('abstract') === true,
    isInterface: classifier.get('interface') === true,
    ...(description ? { documentation: description } : {}),
    attributes: shownMembers(classifier.get('attributes')).flatMap(member => readAttribute(member, deleted)),
    operations: shownMembers(classifier.get('operations')).map(member => readOperation(member, deleted)),
    x: 0,
    y: 0,
    ...(brokenReferences.length > 0 ? { brokenReferences } : {}),
    ...(deleted ? { deleted: true } : {}),
  };
}

/** The supertypes and live members of a class whose type is no longer (or never was) in the metamodel. */
function readBrokenReferences(classifier: Y.Map<unknown>, classifiers: Y.Map<unknown>): UMLBrokenReference[] {
  const supertypes = classifier.get('supertypes');
  const liveMembers = (field: string) => shownMembers(classifier.get(field)).filter(member => !isDeleted(member));
  const candidates = [
    ...(Array.isArray(supertypes) ? supertypes : []).map(type => ({ kind: 'supertype' as const, name: '', type })),
    ...liveMembers('attributes').map(member => ({ kind: 'attribute' as const, name: text(member.get('name')), type: member.get('type') })),
    ...liveMembers('references').map(member => ({ kind: 'reference' as const, name: text(member.get('name')), type: member.get('target') })),
  ];
  return candidates.flatMap(({ kind, name, type }) => {
    const targetName = missingClassifierName(type, classifiers);
    return targetName === undefined ? [] : [{ kind, name, targetName }];
  });
}

function missingClassifierName(value: unknown, classifiers: Y.Map<unknown>): string | undefined {
  const ref = value as ElementRefValue | null | undefined;
  if (ref?.kind === 'local') return classifiers.has(ref.id) ? undefined : parseTypeName(ref.fallback);
  if (!isExternal(ref)) return undefined;
  return missingTypeName(ref.href, name => (
    [...classifiers.values()].some(other => other instanceof Y.Map && text(other.get('name')) === name)
  ));
}

/**
 * The arrows of a class's references, or of its class-typed attributes, to other live classes. An
 * attribute can't contain anything, so its arrow is always an association.
 */
function readAssociations(
  classId: string,
  classifier: Y.Map<unknown>,
  field: 'references' | 'attributes',
  classIds: Set<string>,
): UMLRelationship[] {
  return shownMembers(classifier.get(field)).flatMap((member) => {
    const association = readAssociation(classId, member, member.get(field === 'references' ? 'target' : 'type'), classIds);
    if (association === undefined) return [];
    const deleted = isDeleted(classifier) || isDeleted(member);
    const shown = field === 'attributes' ? { ...association, type: 'association' as const } : association;
    return [deleted ? { ...shown, deleted: true } : shown];
  });
}

function readSupertypes(classId: string, classifier: Y.Map<unknown>, classIds: Set<string>): UMLRelationship[] {
  const supertypes = classifier.get('supertypes');
  if (!Array.isArray(supertypes)) return [];
  const seen = new Set<string>();
  const relationships: UMLRelationship[] = [];
  for (const supertype of supertypes) {
    const targetId = localId(supertype);
    if (targetId === undefined || targetId === classId || !classIds.has(targetId) || seen.has(targetId)) continue;
    seen.add(targetId);
    relationships.push({
      id: supertypeRelationshipId(classId, targetId),
      sourceId: classId,
      targetId,
      type: 'inheritance',
      ...(isDeleted(classifier) ? { deleted: true } : {}),
    });
  }
  return relationships;
}

/** An attribute of a built-in type; others (class-typed ones are arrows, enums) aren't shown. */
function readAttribute(attribute: Y.Map<unknown>, classDeleted: boolean): UMLAttribute[] {
  const type = attribute.get('type');
  const typeName = isExternal(type) ? parseTypeName(type.href) : undefined;
  if (typeName === undefined || !isPrimitiveAttributeType(typeName)) return [];
  const description = text(attribute.get('description'));
  const deleted = classDeleted || isDeleted(attribute);
  return [{
    id: text(attribute.get('id')),
    name: text(attribute.get('name')),
    type: normalizeAttributeTypeDisplay(typeName),
    visibility: readVisibility(attribute.get('extraChildren')),
    ...(description ? { documentation: description } : {}),
    ...(deleted ? { deleted: true } : {}),
  }];
}

function readOperation(operation: Y.Map<unknown>, classDeleted: boolean): UMLOperation {
  const returnType = operation.get('returnType');
  const description = text(operation.get('description'));
  const deleted = classDeleted || isDeleted(operation);
  return {
    id: text(operation.get('id')),
    name: text(operation.get('name')),
    returnType: normalizeOperationReturnType(isExternal(returnType) ? parseTypeName(returnType.href) : 'EVoid'),
    visibility: readVisibility(operation.get('extraChildren')),
    ...(description ? { documentation: description } : {}),
    ...(deleted ? { deleted: true } : {}),
  };
}

/** The arrow of a reference or class-typed attribute whose type is another live class. */
function readAssociation(
  sourceId: string,
  member: Y.Map<unknown>,
  type: unknown,
  classIds: Set<string>,
): UMLRelationship | undefined {
  const targetId = localId(type);
  if (targetId === undefined || targetId === sourceId || !classIds.has(targetId)) return undefined;
  const name = text(member.get('name'));
  const description = text(member.get('description'));
  return {
    id: text(member.get('id')),
    sourceId,
    targetId,
    type: member.get('containment') === true ? 'composition' : 'association',
    ...(name ? { label: name } : {}),
    ...(description ? { documentation: description } : {}),
    ...writtenMultiplicities(member),
  };
}

/**
 * The multiplicities as the panel reads them from the file the server writes, which leaves out
 * bounds with their default value (lower 0, upper 1). Default bounds are read as `0..1` instead of
 * as no multiplicity only if the annotation says so, as the panel writes it for a chosen `0..1`.
 */
function writtenMultiplicities(member: Y.Map<unknown>): Pick<UMLRelationship, 'sourceMultiplicity' | 'targetMultiplicity'> {
  const lower = numberOr(member.get('lower'), 0);
  const upper = numberOr(member.get('upper'), 1);
  const stored = readStoredMultiplicity(member.get('extraChildren'));
  const storedBounds = stored.target === undefined ? undefined : parseMultiplicity(stored.target);
  const explicitDefault = storedBounds?.lower === '0' && storedBounds.upper === '1';
  const multiplicities = buildReferenceMultiplicities(
    lower === 0 && !explicitDefault ? null : String(lower),
    upper === 1 && !explicitDefault ? null : String(upper),
    stored,
  );
  return {
    ...(multiplicities.sourceMultiplicity === undefined ? {} : { sourceMultiplicity: multiplicities.sourceMultiplicity }),
    ...(multiplicities.targetMultiplicity === undefined ? {} : { targetMultiplicity: multiplicities.targetMultiplicity }),
  };
}

function readVisibility(extraChildren: unknown): UMLVisibility {
  const symbol = annotationDetails(extraChildren, UML_VISIBILITY_ANNOTATION).get('symbol');
  return symbol === '-' || symbol === '#' ? symbol : '+';
}

function readStoredMultiplicity(extraChildren: unknown): StoredMultiplicity {
  const details = annotationDetails(extraChildren, UML_MULTIPLICITY_ANNOTATION);
  const stored: StoredMultiplicity = {};
  const source = details.get(UML_MULTIPLICITY_SOURCE_KEY);
  const target = details.get(UML_MULTIPLICITY_TARGET_KEY);
  if (source !== undefined) stored.source = source;
  if (target !== undefined) stored.target = target;
  return stored;
}

/** The details (key → value) of an element's annotations with the given source. */
function annotationDetails(extraChildren: unknown, source: string): Map<string, string> {
  const details = new Map<string, string>();
  if (!Array.isArray(extraChildren)) return details;
  for (const annotation of extraChildren as ExtraElement[]) {
    if (annotation?.name !== 'eAnnotations' || attributeOf(annotation, 'source') !== source) continue;
    for (const detail of annotation.children ?? []) {
      const detailKey = detail?.name === 'details' ? attributeOf(detail, 'key') : undefined;
      if (detailKey !== undefined) details.set(detailKey, attributeOf(detail, 'value') ?? '');
    }
  }
  return details;
}

function attributeOf(element: ExtraElement, name: string): string | undefined {
  return Array.isArray(element.attributes) ? element.attributes.find(attribute => attribute?.name === name)?.value : undefined;
}

/** The members of a classifier (a `Y.Array` of `Y.Map`s), including deleted ones. */
function shownMembers(value: unknown): Y.Map<unknown>[] {
  if (!(value instanceof Y.Array)) return [];
  return value.toArray().filter((member): member is Y.Map<unknown> => member instanceof Y.Map);
}

function isDeleted(element: Y.Map<unknown>): boolean {
  return element.get('softDeleted') === true;
}

function mapOf(value: unknown): Y.Map<unknown> {
  return value instanceof Y.Map ? value : new Y.Map<unknown>();
}

function localId(value: unknown): string | undefined {
  const ref = value as ElementRefValue | null | undefined;
  return ref?.kind === 'local' && typeof ref.id === 'string' ? ref.id : undefined;
}

function isExternal(value: unknown): value is { kind: 'external'; href: string } {
  const ref = value as ElementRefValue | null | undefined;
  return ref?.kind === 'external' && typeof ref.href === 'string';
}

/** A string field or `Y.Text`, read as a string. */
function text(value: unknown): string {
  if (value instanceof Y.Text) return value.toJSON();
  return typeof value === 'string' ? value : '';
}

/** The strings of a list; anything else in it is left out. */
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
