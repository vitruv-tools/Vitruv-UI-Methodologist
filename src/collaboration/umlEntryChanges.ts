import * as Y from 'yjs';
import { randomUniqueSuffix } from '../utils/secureRandom';
import {
  CLASSIFIERS,
  PACKAGE,
  UML_LAYOUT,
  type ElementRefValue,
  type ExtraElement,
} from './document';
import {
  UML_MULTIPLICITY_ANNOTATION,
  UML_MULTIPLICITY_SOURCE_KEY,
  UML_MULTIPLICITY_TARGET_KEY,
  UML_VISIBILITY_ANNOTATION,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  type UMLAttribute,
  type UMLClass,
  type UMLModel,
  type UMLOperation,
  type UMLRelationship,
  type UMLVisibility,
} from '../utils/ecoreToUml';
import { attributeEType, operationEType, referenceName } from '../utils/umlEcoreRender';
import {
  formatMultiplicity,
  impliedSourceMultiplicity,
  normalizeMultiplicityDisplay,
  parseMultiplicity,
} from '../utils/umlMultiplicity';

type Element = Y.Map<unknown>;

/**
 * Writes what the user changed in a metamodel's UML diagram into its entries, as small changes to
 * the affected entries, within the caller's transaction. `before` is what the panel showed when it
 * last matched the document (as {@link readUmlEntries} reads it), `after` what it shows now.
 *
 * Only what differs between the two is written, so a change another user made meanwhile to
 * something else (another class, another field of the same class) is kept. Names and other fields
 * are replaced as a whole: of two concurrent values, one wins. Descriptions are shared text, changed
 * only where the user changed them.
 *
 * Deleting a class or member only marks it as deleted (`softDeleted`). A class takes its members
 * with it (`softDeletedVia` is its ID), so restoring it brings them back.
 *
 * Nothing is written if the document has no entries for the metamodel, or if it isn't editable.
 */
export function writeUmlChanges(doc: Y.Doc, sourceId: number, before: UMLModel, after: UMLModel): void {
  const key = String(sourceId);
  const pkg = doc.getMap(PACKAGE).get(key);
  const classifiers = doc.getMap(CLASSIFIERS).get(key);
  if (!(pkg instanceof Y.Map) || pkg.get('editable') !== true || !(classifiers instanceof Y.Map)) {
    return;
  }
  new UmlEntryWriter(classifiers, before, after).write();
}

class UmlEntryWriter {
  private readonly beforeClasses: Map<string, UMLClass>;
  private readonly afterClasses: Map<string, UMLClass>;

  constructor(
    private readonly classifiers: Element,
    private readonly before: UMLModel,
    private readonly after: UMLModel,
  ) {
    this.beforeClasses = byId(before.classes);
    this.afterClasses = byId(after.classes);
  }

  write(): void {
    for (const cls of this.after.classes) this.writeClass(cls);
    this.writeRelationships();
    for (const cls of this.before.classes) {
      if (!this.afterClasses.has(cls.id) && cls.deleted !== true) this.deleteClass(cls.id);
    }
  }

  private writeClass(cls: UMLClass): void {
    const previous = this.beforeClasses.get(cls.id);
    const element = this.classElement(cls.id);
    if (cls.deleted === true) {
      this.writeDeletedClass(cls, previous, element);
      return;
    }
    if (previous === undefined || element === undefined) {
      this.addClass(cls);
      return;
    }
    // Restore only when the panel itself brings the class back. A concurrent delete stays,
    // and the edit is written onto the deleted class so Restore brings it back.
    if (previous.deleted === true) this.reviveClass(element, cls.id);
    this.patchClass(element, cls, previous.deleted === true ? undefined : previous);
  }

  private writeDeletedClass(cls: UMLClass, previous: UMLClass | undefined, element: Element | undefined): void {
    if (previous !== undefined && previous.deleted !== true) this.deleteClass(cls.id);
    else if (element !== undefined) this.patchClass(element, cls, previous);
  }

  // ── classes ────────────────────────────────────────────────────────────────

  private addClass(cls: UMLClass): void {
    const existing = this.classElement(cls.id);
    if (existing !== undefined) {
      // A class that is in the document comes back, e.g. one deleted before: its members too.
      this.reviveClass(existing, cls.id);
      this.patchClass(existing, cls, undefined);
      return;
    }
    const element = newElement({
      kind: 'class',
      name: cls.name,
      description: new Y.Text(cls.documentation ?? ''),
      abstract: cls.isAbstract,
      interface: cls.isInterface,
      supertypes: [],
      attributes: new Y.Array<Element>(),
      references: new Y.Array<Element>(),
      operations: new Y.Array<Element>(),
      literals: new Y.Array<Element>(),
      softDeleted: false,
      softDeletedVia: null,
      extraAttributes: [],
      extraChildren: [],
    });
    this.classifiers.set(cls.id, element);
    pushMembers(element, 'attributes', cls.attributes.map(newAttribute));
    pushMembers(element, 'operations', cls.operations.map(newOperation));
  }

  /** Writes the fields of a class that changed since `previous`; all of them without `previous`. */
  private patchClass(element: Element, cls: UMLClass, previous: UMLClass | undefined): void {
    if (cls.name !== previous?.name) setIfChanged(element, 'name', cls.name);
    if (cls.isAbstract !== previous?.isAbstract) setIfChanged(element, 'abstract', cls.isAbstract);
    if (cls.isInterface !== previous?.isInterface) setIfChanged(element, 'interface', cls.isInterface);
    patchText(element, 'description', cls.documentation, previous === undefined ? null : previous.documentation);
    this.patchMembers(element, 'attributes', cls.attributes, previous?.attributes, newAttribute, patchAttribute);
    this.patchMembers(element, 'operations', cls.operations, previous?.operations, newOperation, patchOperation);
  }

  private patchMembers<T extends { id: string; deleted?: boolean }>(
    element: Element,
    field: 'attributes' | 'operations',
    members: readonly T[],
    previousMembers: readonly T[] | undefined,
    create: (member: T) => Element,
    patch: (member: Element, next: T, previous: T | undefined) => void,
  ): void {
    const previousById = byId(previousMembers ?? []);
    for (const member of members) {
      this.writeMember(element, field, member, previousById.get(member.id), create, patch);
    }
    if (previousMembers === undefined) return;
    const kept = new Set(members.map(member => member.id));
    for (const member of previousMembers) {
      if (!kept.has(member.id) && member.deleted !== true) {
        softDelete(findMember(element, field, member.id), null);
      }
    }
  }

  private writeMember<T extends { id: string; deleted?: boolean }>(
    element: Element,
    field: 'attributes' | 'operations',
    member: T,
    previous: T | undefined,
    create: (member: T) => Element,
    patch: (member: Element, next: T, previous: T | undefined) => void,
  ): void {
    const existing = findMember(element, field, member.id);
    if (member.deleted === true) {
      if (previous?.deleted !== true) softDelete(existing, null);
      else if (existing !== undefined) patch(existing, member, previous);
      return;
    }
    if (existing === undefined) {
      pushMembers(element, field, [create(member)]);
      return;
    }
    if (existing.get('softDeleted') === true && previous?.deleted === true) {
      existing.set('softDeleted', false);
      existing.set('softDeletedVia', null);
    }
    patch(existing, member, previous);
  }

  private deleteClass(classId: string): void {
    const element = this.classElement(classId);
    if (element === undefined || element.get('softDeleted') === true) return;
    element.set('softDeleted', true);
    element.set('softDeletedVia', null);
    for (const field of MEMBER_FIELDS) {
      for (const member of members(element, field)) {
        if (member.get('softDeleted') !== true) softDelete(member, classId);
      }
    }
  }

  private reviveClass(element: Element, classId: string): void {
    setIfChanged(element, 'softDeleted', false);
    setIfChanged(element, 'softDeletedVia', null);
    for (const field of MEMBER_FIELDS) {
      for (const member of members(element, field)) {
        if (member.get('softDeleted') === true && member.get('softDeletedVia') === classId) {
          member.set('softDeleted', false);
          member.set('softDeletedVia', null);
        }
      }
    }
  }

  // ── relationships ──────────────────────────────────────────────────────────

  private writeRelationships(): void {
    const beforeById = byId(this.before.relationships);
    const afterById = byId(this.after.relationships);
    for (const rel of this.before.relationships) {
      const next = afterById.get(rel.id);
      if (next === undefined || !this.isSameElement(rel, next) || (next.deleted === true && rel.deleted !== true)) {
        this.removeRelationship(rel);
      }
    }
    for (const rel of this.after.relationships) {
      if (rel.deleted === true) continue;
      const previous = beforeById.get(rel.id);
      if (previous === undefined || !this.isSameElement(previous, rel)) {
        this.addRelationship(rel);
      } else if (previous.deleted === true) {
        this.reviveRelationship(rel);
        this.patchRelationship(rel, previous);
      } else {
        this.patchRelationship(rel, previous);
      }
    }
  }

  /**
   * Whether a relationship is still written in the same entry: an inheritance arrow is an entry of
   * its class's supertypes, an association a member of its source class, and a class-typed attribute
   * can't contain anything. Otherwise the old entry is deleted and a new one added.
   */
  private isSameElement(previous: UMLRelationship, next: UMLRelationship): boolean {
    if (previous.sourceId !== next.sourceId) return false;
    if (previous.type === 'inheritance' || next.type === 'inheritance') {
      return previous.type === next.type && previous.targetId === next.targetId;
    }
    const isAttribute = this.findAssociationMember(previous)?.field === 'attributes';
    return !(isAttribute && next.type === 'composition');
  }

  private addRelationship(rel: UMLRelationship): void {
    const source = this.classElement(rel.sourceId);
    const target = this.afterClasses.get(rel.targetId);
    if (source === undefined || target === undefined) return;
    if (rel.type === 'inheritance') {
      const supertypes = refs(source.get('supertypes'));
      if (!supertypes.some(ref => ref.kind === 'local' && ref.id === rel.targetId)) {
        source.set('supertypes', [...supertypes, localRef(rel.targetId, target.name)]);
      }
      return;
    }
    // An entry that is in the document already (the same arrow in its old form) isn't reused.
    const id = findMember(source, 'references', rel.id) || findMember(source, 'attributes', rel.id)
      ? randomUniqueSuffix()
      : rel.id;
    pushMembers(source, 'references', [newElement({
      id,
      name: referenceName(rel, target.name),
      target: localRef(rel.targetId, target.name),
      containment: rel.type === 'composition',
      opposite: null,
      ...bounds(rel.targetMultiplicity),
      description: new Y.Text(rel.documentation ?? ''),
      softDeleted: false,
      softDeletedVia: null,
      extraAttributes: [],
      extraChildren: withAnnotation([], UML_MULTIPLICITY_ANNOTATION, multiplicityDetails(rel)),
    })]);
  }

  private patchRelationship(rel: UMLRelationship, previous: UMLRelationship): void {
    if (rel.type === 'inheritance') return;
    const found = this.findAssociationMember(rel);
    const target = this.afterClasses.get(rel.targetId);
    if (found === undefined || target === undefined) return;
    const { member } = found;
    if (rel.targetId !== previous.targetId) member.set(found.field === 'attributes' ? 'type' : 'target', localRef(rel.targetId, target.name));
    if (rel.type !== previous.type && found.field === 'references') {
      setIfChanged(member, 'containment', rel.type === 'composition');
    }
    if (rel.label !== previous.label) setIfChanged(member, 'name', referenceName(rel, target.name));
    patchText(member, 'description', rel.documentation, previous.documentation);
    const targetChanged = normalizeMultiplicityDisplay(rel.targetMultiplicity) !== normalizeMultiplicityDisplay(previous.targetMultiplicity);
    const sourceChanged = normalizeMultiplicityDisplay(rel.sourceMultiplicity) !== normalizeMultiplicityDisplay(previous.sourceMultiplicity);
    if (targetChanged) {
      const { lower, upper } = bounds(rel.targetMultiplicity);
      setIfChanged(member, 'lower', lower);
      setIfChanged(member, 'upper', upper);
    }
    if (targetChanged || sourceChanged) {
      member.set('extraChildren', withAnnotation(extraChildren(member), UML_MULTIPLICITY_ANNOTATION, multiplicityDetails(rel)));
    }
  }

  private reviveRelationship(rel: UMLRelationship): void {
    if (rel.type === 'inheritance') return;
    const member = this.findAssociationMember(rel)?.member;
    if (member?.get('softDeleted') !== true) return;
    member.set('softDeleted', false);
    member.set('softDeletedVia', null);
  }

  private removeRelationship(rel: UMLRelationship): void {
    // A deleted class keeps its arrows, so that restoring it brings them back.
    // An arrow to a deleted class stays too, shown as a problem.
    if (this.isDeletedClass(rel.sourceId) || this.isDeletedClass(rel.targetId)) return;
    if (!this.afterClasses.has(rel.sourceId) || this.afterClasses.get(rel.sourceId)?.deleted === true) return;
    const source = this.classElement(rel.sourceId);
    if (source === undefined) return;
    if (rel.type === 'inheritance') {
      const supertypes = refs(source.get('supertypes'));
      const kept = supertypes.filter(ref => !(ref.kind === 'local' && ref.id === rel.targetId));
      if (kept.length !== supertypes.length) source.set('supertypes', kept);
      return;
    }
    softDelete(this.findAssociationMember(rel)?.member, null);
  }

  /** The reference, or class-typed attribute, an association is written in. */
  private findAssociationMember(rel: UMLRelationship): { member: Element; field: 'references' | 'attributes' } | undefined {
    const source = this.classElement(rel.sourceId);
    if (source === undefined) return undefined;
    for (const field of ['references', 'attributes'] as const) {
      const member = findMember(source, field, rel.id);
      if (member !== undefined) return { member, field };
    }
    return undefined;
  }

  private classElement(id: string): Element | undefined {
    const element = this.classifiers.get(id);
    return element instanceof Y.Map ? element : undefined;
  }

  private isDeletedClass(id: string): boolean {
    return this.afterClasses.get(id)?.deleted === true || this.classElement(id)?.get('softDeleted') === true;
  }
}

const MEMBER_FIELDS = ['attributes', 'references', 'operations', 'literals'] as const;

// ── members ──────────────────────────────────────────────────────────────────

function newAttribute(attribute: UMLAttribute): Element {
  return newElement({
    id: attribute.id,
    name: attribute.name,
    type: externalRef(attributeEType(attribute.type)),
    lower: 0,
    upper: 1,
    description: new Y.Text(attribute.documentation ?? ''),
    softDeleted: false,
    softDeletedVia: null,
    extraAttributes: [],
    extraChildren: withAnnotation([], UML_VISIBILITY_ANNOTATION, visibilityDetails(attribute.visibility)),
  });
}

function patchAttribute(member: Element, attribute: UMLAttribute, previous: UMLAttribute | undefined): void {
  if (attribute.name !== previous?.name) setIfChanged(member, 'name', attribute.name);
  const type = normalizeAttributeTypeDisplay(attribute.type);
  if (previous === undefined || type !== normalizeAttributeTypeDisplay(previous.type)) {
    setRefIfChanged(member, 'type', externalRef(attributeEType(type)));
  }
  patchVisibility(member, attribute.visibility, previous?.visibility);
  patchText(member, 'description', attribute.documentation, previous === undefined ? null : previous.documentation);
}

function newOperation(operation: UMLOperation): Element {
  return newElement({
    id: operation.id,
    name: operation.name,
    returnType: returnTypeRef(operation.returnType),
    parameters: [],
    lower: 0,
    upper: 1,
    description: new Y.Text(operation.documentation ?? ''),
    softDeleted: false,
    softDeletedVia: null,
    extraAttributes: [],
    extraChildren: withAnnotation([], UML_VISIBILITY_ANNOTATION, visibilityDetails(operation.visibility)),
  });
}

function patchOperation(member: Element, operation: UMLOperation, previous: UMLOperation | undefined): void {
  if (operation.name !== previous?.name) setIfChanged(member, 'name', operation.name);
  const returnType = normalizeOperationReturnType(operation.returnType);
  if (previous === undefined || returnType !== normalizeOperationReturnType(previous.returnType)) {
    setRefIfChanged(member, 'returnType', returnTypeRef(returnType));
  }
  patchVisibility(member, operation.visibility, previous?.visibility);
  patchText(member, 'description', operation.documentation, previous === undefined ? null : previous.documentation);
}

function returnTypeRef(returnType: string): ElementRefValue | null {
  const eType = operationEType(returnType);
  return eType === undefined ? null : externalRef(eType);
}

function patchVisibility(member: Element, visibility: UMLVisibility, previous: UMLVisibility | undefined): void {
  if (visibility === previous) return;
  const current = extraChildren(member);
  const next = withAnnotation(current, UML_VISIBILITY_ANNOTATION, visibilityDetails(visibility));
  if (JSON.stringify(next) !== JSON.stringify(current)) member.set('extraChildren', next);
}

function visibilityDetails(visibility: UMLVisibility): [string, string][] {
  return visibility === '+' ? [] : [['symbol', visibility]];
}

/**
 * The details of the multiplicity annotation, as the panel writes it into an ecore file: the
 * target if its bounds don't spell it (`*`), and the source if it isn't the one a reader assumes.
 * A chosen `0..1` is stored too, since its bounds are the defaults, which read as no multiplicity.
 */
function multiplicityDetails(rel: UMLRelationship): [string, string][] {
  const target = normalizeMultiplicityDisplay(rel.targetMultiplicity);
  const source = normalizeMultiplicityDisplay(rel.sourceMultiplicity);
  const details: [string, string][] = [];
  if (target) {
    const { lower, upper } = parseMultiplicity(target);
    if (formatMultiplicity(lower, upper) !== target || (lower === '0' && upper === '1')) {
      details.push([UML_MULTIPLICITY_TARGET_KEY, target]);
    }
  }
  if (source !== impliedSourceMultiplicity(target)) {
    details.push([UML_MULTIPLICITY_SOURCE_KEY, source]);
  }
  return details;
}

/** The bounds of a target multiplicity; lower 0 and upper 1 (the defaults) without one. */
function bounds(multiplicity: string | undefined): { lower: number; upper: number } {
  const target = normalizeMultiplicityDisplay(multiplicity);
  if (!target) return { lower: 0, upper: 1 };
  const { lower, upper } = parseMultiplicity(target);
  const lowerNumber = Number.parseInt(lower, 10);
  const upperNumber = Number.parseInt(upper, 10);
  return {
    lower: Number.isFinite(lowerNumber) ? lowerNumber : 0,
    upper: Number.isFinite(upperNumber) ? upperNumber : 1,
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────

/**
 * The extra children with the annotation of `source` replaced by one with `details`, where the old
 * one was; without it if there are no details. Other children stay as they are.
 */
function withAnnotation(children: ExtraElement[], source: string, details: [string, string][]): ExtraElement[] {
  const index = children.findIndex(child => isAnnotation(child, source));
  const rest = children.filter(child => !isAnnotation(child, source));
  if (details.length === 0) return rest;
  const annotation: ExtraElement = {
    name: 'eAnnotations',
    attributes: [{ name: 'source', value: source }],
    children: details.map(([key, value]) => ({
      name: 'details',
      attributes: [{ name: 'key', value: key }, { name: 'value', value }],
      children: [],
    })),
  };
  const at = index === -1 ? rest.length : index;
  return [...rest.slice(0, at), annotation, ...rest.slice(at)];
}

function isAnnotation(child: ExtraElement, source: string): boolean {
  return child?.name === 'eAnnotations'
    && Array.isArray(child.attributes)
    && child.attributes.some(attribute => attribute?.name === 'source' && attribute.value === source);
}

function extraChildren(member: Element): ExtraElement[] {
  const value = member.get('extraChildren');
  return Array.isArray(value) ? (value as ExtraElement[]) : [];
}

/**
 * Changes a description where the user changed it, so that another user's concurrent change of
 * other characters is kept. `previous` is what the panel showed before (`null` if it showed nothing
 * of the element). The change is found as the part between the common start and end of `previous`
 * and `next`, and made at the same place in the document's text.
 */
function patchText(element: Element, field: string, next: string | undefined, previous: string | undefined | null): void {
  const nextText = next ?? '';
  const value = element.get(field);
  if (!(value instanceof Y.Text)) {
    element.set(field, new Y.Text(nextText));
    return;
  }
  const current: Y.Text = value;
  const before = previous === null ? current.toJSON() : previous ?? '';
  if (before === nextText) return;
  let start = 0;
  while (start < before.length && start < nextText.length && before[start] === nextText[start]) start++;
  let end = 0;
  while (
    end < before.length - start
    && end < nextText.length - start
    && before[before.length - 1 - end] === nextText[nextText.length - 1 - end]
  ) end++;
  const length = current.length;
  const at = Math.min(start, length);
  const removed = Math.min(before.length - start - end, length - at);
  if (removed > 0) current.delete(at, removed);
  const inserted = nextText.slice(start, nextText.length - end);
  if (inserted) current.insert(at, inserted);
}

function members(element: Element, field: string): Element[] {
  const value = element.get(field);
  if (!(value instanceof Y.Array)) return [];
  return value.toArray().filter((member): member is Element => member instanceof Y.Map);
}

function findMember(element: Element, field: string, id: string): Element | undefined {
  return members(element, field).find(member => member.get('id') === id);
}

function pushMembers(element: Element, field: string, items: Element[]): void {
  if (items.length === 0) return;
  let array = element.get(field);
  if (!(array instanceof Y.Array)) {
    array = new Y.Array<Element>();
    element.set(field, array);
  }
  (array as Y.Array<Element>).push(items);
}

function softDelete(member: Element | undefined, via: string | null): void {
  if (member === undefined || member.get('softDeleted') === true) return;
  member.set('softDeleted', true);
  member.set('softDeletedVia', via);
}

function refs(value: unknown): ElementRefValue[] {
  return Array.isArray(value) ? (value as ElementRefValue[]) : [];
}

function localRef(id: string, fallback: string): ElementRefValue {
  return { kind: 'local', id, fallback };
}

function externalRef(href: string): ElementRefValue {
  return { kind: 'external', href };
}

function setRefIfChanged(element: Element, field: string, value: ElementRefValue | null): void {
  if (JSON.stringify(element.get(field) ?? null) !== JSON.stringify(value)) element.set(field, value);
}

function setIfChanged(element: Element, field: string, value: unknown): void {
  if (element.get(field) !== value) element.set(field, value);
}

function newElement(fields: Record<string, unknown>): Element {
  return new Y.Map<unknown>(Object.entries(fields));
}

function byId<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map(item => [item.id, item]));
}

function classifiersOf(doc: Y.Doc, sourceId: number): Y.Map<unknown> | undefined {
  const pkg = doc.getMap(PACKAGE).get(String(sourceId));
  const classifiers = doc.getMap(CLASSIFIERS).get(String(sourceId));
  if (!(pkg instanceof Y.Map) || pkg.get('editable') !== true || !(classifiers instanceof Y.Map)) {
    return undefined;
  }
  return classifiers;
}

function classOf(classifiers: Y.Map<unknown>, classId: string): Element | undefined {
  const element = classifiers.get(classId);
  return element instanceof Y.Map ? element : undefined;
}

function reviveMember(member: Element): void {
  member.set('softDeleted', false);
  member.set('softDeletedVia', null);
}

/** Restores a deleted class and the members that were deleted with it. */
export function restoreUmlClass(doc: Y.Doc, sourceId: number, classId: string): void {
  const classifiers = classifiersOf(doc, sourceId);
  const element = classifiers === undefined ? undefined : classOf(classifiers, classId);
  if (element?.get('softDeleted') !== true) return;
  element.set('softDeleted', false);
  element.set('softDeletedVia', null);
  for (const field of MEMBER_FIELDS) {
    for (const member of members(element, field)) {
      if (member.get('softDeleted') === true && member.get('softDeletedVia') === classId) {
        reviveMember(member);
      }
    }
  }
}

/**
 * Restores a deleted attribute, reference or operation. Nothing is done while its class is deleted:
 * restoring the class brings back the members that were deleted with it.
 */
export function restoreUmlMember(doc: Y.Doc, sourceId: number, classId: string, memberId: string): void {
  const classifiers = classifiersOf(doc, sourceId);
  const element = classifiers === undefined ? undefined : classOf(classifiers, classId);
  if (element === undefined || element.get('softDeleted') === true) return;
  for (const field of MEMBER_FIELDS) {
    const member = findMember(element, field, memberId);
    if (member?.get('softDeleted') !== true) continue;
    reviveMember(member);
    return;
  }
}

/** Removes a deleted class and its members from the document. Incoming arrows to it are removed too. */
export function deleteUmlClassPermanently(doc: Y.Doc, sourceId: number, classId: string): void {
  const classifiers = classifiersOf(doc, sourceId);
  const element = classifiers === undefined ? undefined : classOf(classifiers, classId);
  if (classifiers === undefined || element?.get('softDeleted') !== true) return;
  classifiers.delete(classId);
  dropIncomingArrows(classifiers, classId, element);
  const layout = doc.getMap(UML_LAYOUT).get(String(sourceId));
  if (layout instanceof Y.Map) layout.delete(classId);
}

function dropIncomingArrows(classifiers: Y.Map<unknown>, classId: string, deleted: Element): void {
  for (const [, other] of classifiers) {
    if (!(other instanceof Y.Map) || other === deleted) continue;
    dropSupertype(other, classId);
    dropMembersPointingTo(other, classId);
  }
}

function dropSupertype(other: Element, classId: string): void {
  const supertypes = refs(other.get('supertypes'));
  const kept = supertypes.filter(ref => !(ref.kind === 'local' && ref.id === classId));
  if (kept.length !== supertypes.length) other.set('supertypes', kept);
}

function dropMembersPointingTo(other: Element, classId: string): void {
  for (const field of ['attributes', 'references'] as const) {
    const array = other.get(field);
    if (!(array instanceof Y.Array)) continue;
    for (let index = array.length - 1; index >= 0; index--) {
      const member = array.get(index);
      if (!(member instanceof Y.Map)) continue;
      const target = member.get(field === 'references' ? 'target' : 'type') as ElementRefValue | null;
      if (target?.kind === 'local' && target.id === classId) array.delete(index, 1);
    }
  }
}

/** Removes a deleted attribute, reference or operation from the document. */
export function deleteUmlMemberPermanently(doc: Y.Doc, sourceId: number, classId: string, memberId: string): void {
  const classifiers = classifiersOf(doc, sourceId);
  const element = classifiers === undefined ? undefined : classOf(classifiers, classId);
  if (element === undefined) return;
  for (const field of MEMBER_FIELDS) {
    const array = element.get(field);
    if (!(array instanceof Y.Array)) continue;
    const index = array.toArray().findIndex(member => member instanceof Y.Map && member.get('id') === memberId);
    if (index < 0) continue;
    const member = array.get(index);
    if (!(member instanceof Y.Map) || member.get('softDeleted') !== true) return;
    array.delete(index, 1);
    return;
  }
}
