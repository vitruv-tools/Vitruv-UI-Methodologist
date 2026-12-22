import * as Y from 'yjs';
import {
  CLASSIFIERS,
  PACKAGE,
  UML_LAYOUT,
  type ElementRefValue,
  type ExtraElement,
  type Position,
} from './document';
import {
  buildReferenceMultiplicities,
  isPrimitiveAttributeType,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  parseTypeName,
  UML_MULTIPLICITY_ANNOTATION,
  UML_MULTIPLICITY_SOURCE_KEY,
  UML_MULTIPLICITY_TARGET_KEY,
  UML_VISIBILITY_ANNOTATION,
  type StoredMultiplicity,
  type UMLAttribute,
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
   * The live classes and what the panel shows of them, with the document's IDs: a class's ID is its
   * classifier ID, a member's ID is the member's, and an association's ID is that of the reference
   * (or class-typed attribute) it stands for. Inheritance arrows get {@link supertypeRelationshipId}.
   */
  model: UMLModel;
  /** Whether users may edit the metamodel; `false` if the entries can't represent all of it. */
  editable: boolean;
  /** Why the metamodel isn't editable; empty if it is. */
  problems: string[];
  /** IDs of the classes without a position in the document; they are at `0, 0` in {@link model}. */
  unplaced: string[];
}

/** ID of the inheritance arrow from a class to one of its supertypes. */
export function supertypeRelationshipId(classId: string, supertypeId: string): string {
  return `${classId}/supertype/${supertypeId}`;
}

/**
 * Reads a metamodel's entries (`package`, `classifiers` and `umlLayout`) as the UML panel's model.
 * Returns `undefined` while the document has no entries for it, e.g. right after it was added.
 *
 * The panel shows what the ecore file the server would write shows when it is opened: classes
 * (enums and data types aren't shown), attributes of a built-in type, operations, and references
 * and class-typed attributes to another live class as arrows. Deleted elements are left out.
 */
export function readUmlEntries(doc: Y.Doc, sourceId: number): UmlEntries | undefined {
  const key = String(sourceId);
  const pkg = doc.getMap(PACKAGE).get(key);
  if (!(pkg instanceof Y.Map)) {
    return undefined;
  }
  const classifiers = mapOf(doc.getMap(CLASSIFIERS).get(key));
  const layout = mapOf(doc.getMap(UML_LAYOUT).get(key));

  const live = [...classifiers].filter(
    (entry): entry is [string, Y.Map<unknown>] =>
      entry[1] instanceof Y.Map && entry[1].get('kind') === 'class' && entry[1].get('softDeleted') !== true,
  );
  const classIds = new Set(live.map(([id]) => id));
  const unplaced: string[] = [];
  const classes: UMLClass[] = [];
  const relationships: UMLRelationship[] = [];

  for (const [id, classifier] of live) {
    const position = layout.get(id);
    if (!isPosition(position)) {
      unplaced.push(id);
    }
    const description = text(classifier.get('description'));
    classes.push({
      id,
      name: text(classifier.get('name')),
      isAbstract: classifier.get('abstract') === true,
      isInterface: classifier.get('interface') === true,
      ...(description ? { documentation: description } : {}),
      attributes: liveMembers(classifier.get('attributes')).flatMap(readAttribute),
      operations: liveMembers(classifier.get('operations')).map(readOperation),
      x: isPosition(position) ? position.x : 0,
      y: isPosition(position) ? position.y : 0,
    });
    relationships.push(...readSupertypes(id, classifier, classIds));
  }
  // Inheritance first, then references, then class-typed attributes, as when an ecore is opened.
  for (const [id, classifier] of live) {
    for (const reference of liveMembers(classifier.get('references'))) {
      const association = readAssociation(id, reference, reference.get('target'), classIds);
      if (association) relationships.push(association);
    }
  }
  for (const [id, classifier] of live) {
    for (const attribute of liveMembers(classifier.get('attributes'))) {
      const association = readAssociation(id, attribute, attribute.get('type'), classIds);
      if (association) relationships.push({ ...association, type: 'association' });
    }
  }

  return {
    model: { classes, relationships },
    editable: pkg.get('editable') === true,
    problems: Array.isArray(pkg.get('problems')) ? (pkg.get('problems') as unknown[]).map(String) : [],
    unplaced,
  };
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
    });
  }
  return relationships;
}

/** An attribute of a built-in type; others (class-typed ones are arrows, enums) aren't shown. */
function readAttribute(attribute: Y.Map<unknown>): UMLAttribute[] {
  const type = attribute.get('type');
  const typeName = isExternal(type) ? parseTypeName(type.href) : undefined;
  if (typeName === undefined || !isPrimitiveAttributeType(typeName)) return [];
  const description = text(attribute.get('description'));
  return [{
    id: text(attribute.get('id')),
    name: text(attribute.get('name')),
    type: normalizeAttributeTypeDisplay(typeName),
    visibility: readVisibility(attribute.get('extraChildren')),
    ...(description ? { documentation: description } : {}),
  }];
}

function readOperation(operation: Y.Map<unknown>): UMLOperation {
  const returnType = operation.get('returnType');
  const description = text(operation.get('description'));
  return {
    id: text(operation.get('id')),
    name: text(operation.get('name')),
    returnType: normalizeOperationReturnType(isExternal(returnType) ? parseTypeName(returnType.href) : 'EVoid'),
    visibility: readVisibility(operation.get('extraChildren')),
    ...(description ? { documentation: description } : {}),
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

/** The members of a classifier (a `Y.Array` of `Y.Map`s) that aren't deleted. */
function liveMembers(value: unknown): Y.Map<unknown>[] {
  if (!(value instanceof Y.Array)) return [];
  return value.toArray().filter(
    (member): member is Y.Map<unknown> => member instanceof Y.Map && member.get('softDeleted') !== true,
  );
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

function isPosition(value: unknown): value is Position {
  const position = value as Position | null | undefined;
  return typeof position?.x === 'number' && typeof position.y === 'number';
}

/** A string field or `Y.Text`, read as a string. */
function text(value: unknown): string {
  if (value instanceof Y.Text) return value.toString();
  return typeof value === 'string' ? value : '';
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
