/**
 * Save a UML model by changing the Ecore file it was loaded from, instead of writing a new one.
 *
 * Every class, attribute, operation and relationship is compared with what `ecoreToUml` read from
 * the file. Only the differences are written into the original elements; new parts are added and
 * removed parts deleted. Packages, enums, data types, annotations, self references and everything
 * else the UML editor does not show stay as they were.
 */
import {
  ECORE_DOCUMENTATION_ANNOTATION,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  parseEcoreUml,
  UML_MULTIPLICITY_ANNOTATION,
  UML_VISIBILITY_ANNOTATION,
  UMLAttribute,
  UMLClass,
  UMLModel,
  UMLOperation,
  UMLRelationship,
  UMLVisibility,
  UmlEcoreOrigins,
} from './ecoreToUml';
import { getElementType } from './ecoreDocument';
import {
  classFragment,
  directChildren,
  ensureEcoreNamespaces,
  firstRootPackage,
  insertChildElement,
  insertFirstChildElement,
  parseElements,
  type OwnResourceCheck,
  ownFragment,
  removeElement,
  removeOppositesTo,
  removeReferencesTo,
  replaceReferenceTokens,
  rootClassFragment,
  serializeEcoreDocument,
} from './ecoreXmlDom';
import {
  attributeEType,
  escapeXml,
  operationEType,
  referenceName,
  renderAttribute,
  renderClass,
  renderDocumentationAnnotation,
  renderMultiplicityAnnotation,
  renderOperation,
  renderReference,
  renderVisibilityAnnotation,
  UmlEcoreReferenceTarget,
} from './umlEcoreRender';
import { normalizeMultiplicityDisplay, parseMultiplicity } from './umlMultiplicity';

/** A class of the saved model that still has its element in the original file. */
interface MatchedClass {
  element: Element;
  loaded: UMLClass;
}

interface PatchContext {
  document: Document;
  rootPackage: Element;
  origins: UmlEcoreOrigins;
  loadedRelationships: Map<string, UMLRelationship>;
  modelClasses: Map<string, UMLClass>;
  /** Saved class id → its original element and how it was loaded. */
  matches: Map<string, MatchedClass>;
  /** Loaded relationship ids that are still in the model and patched in place. */
  keptRelationships: Set<string>;
  isOwnResource: OwnResourceCheck;
}

function sameText(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '') === (b ?? '');
}

/** Parse one new element; the file then needs the `xsi:` and `ecore:` prefixes it uses. */
function firstElement(document: Document, xml: string): Element {
  ensureEcoreNamespaces(document);
  return parseElements(document, xml)[0];
}

/** File identity of a part. Editor ids are new on every read, so saving matches on this. */
function originKey(item: { id: string; originId?: string }): string {
  return item.originId ?? item.id;
}

function matchClasses(model: UMLModel, loaded: UMLModel, origins: UmlEcoreOrigins): Map<string, MatchedClass> {
  const loadedByOrigin = new Map(loaded.classes.map(cls => [originKey(cls), cls]));
  const matches = new Map<string, MatchedClass>();
  const claimed = new Set<string>();
  for (const cls of model.classes) {
    const origin = originKey(cls);
    // A class added in the editor has an empty origin and must not take over a file element.
    if (!origin) continue;
    const element = origins.classes.get(origin);
    const loadedClass = loadedByOrigin.get(origin);
    // Two classes with one file id: only the first keeps the element.
    if (!element || !loadedClass || claimed.has(origin) || matches.has(cls.id)) continue;
    claimed.add(origin);
    matches.set(cls.id, { element, loaded: loadedClass });
  }
  return matches;
}

/** Reference from inside the file to a class of the saved model. */
function typeRefOf(context: PatchContext, classId: string): string {
  const match = context.matches.get(classId);
  if (match) return classFragment(match.element);
  return rootClassFragment(context.rootPackage, context.modelClasses.get(classId)?.name ?? classId);
}

function loadedIdOf(context: PatchContext, classId: string): string | undefined {
  return context.matches.get(classId)?.loaded.id;
}

/** Rename class elements and every reference to them; returns old → new reference. */
function renameClasses(context: PatchContext): Map<string, string> {
  const renamed = new Map<string, string>();
  for (const [classId, { element, loaded }] of context.matches) {
    const name = context.modelClasses.get(classId)?.name ?? loaded.name;
    if (name === loaded.name) continue;
    const before = classFragment(element);
    element.setAttribute('name', name);
    renamed.set(before, classFragment(element));
  }
  replaceReferenceTokens(context.document, renamed, context.isOwnResource);
  return renamed;
}

function removeAnnotations(element: Element, source: string): void {
  for (const annotation of directChildren(element, 'eAnnotations')) {
    if (annotation.getAttribute('source') === source) removeElement(annotation);
  }
}

function insertAnnotation(element: Element, xml: string): void {
  if (!xml) return;
  const annotation = firstElement(element.ownerDocument, xml);
  if (directChildren(element, 'eAnnotations').length > 0) {
    insertChildElement(element, annotation, 'eAnnotations');
  } else {
    insertFirstChildElement(element, annotation);
  }
}

/** Change only the documentation detail; other GenModel details (an operation body) stay. */
function patchDocumentation(element: Element, value: string | undefined, loaded: string | undefined): void {
  if (sameText(value, loaded)) return;
  const annotation = directChildren(element, 'eAnnotations')
    .find(candidate => candidate.getAttribute('source') === ECORE_DOCUMENTATION_ANNOTATION);
  const detail = annotation && directChildren(annotation, 'details')
    .find(candidate => candidate.getAttribute('key') === 'documentation');
  if (!value) {
    if (detail) removeElement(detail);
    if (annotation?.children.length === 0) removeElement(annotation);
    return;
  }
  if (detail) {
    detail.setAttribute('value', value);
  } else if (annotation) {
    const xml = `<details key="documentation" value="${escapeXml(value)}"/>`;
    insertChildElement(annotation, firstElement(element.ownerDocument, xml), 'details');
  } else {
    insertAnnotation(element, renderDocumentationAnnotation(value, ''));
  }
}

function patchVisibility(element: Element, value: UMLVisibility, loaded: UMLVisibility): void {
  if (value === loaded) return;
  removeAnnotations(element, UML_VISIBILITY_ANNOTATION);
  insertAnnotation(element, renderVisibilityAnnotation(value, ''));
}

function patchFlag(element: Element, name: string, value: boolean, loaded: boolean): void {
  if (value === loaded) return;
  if (value) element.setAttribute(name, 'true');
  else element.removeAttribute(name);
}

function patchName(element: Element, value: string, loaded: string): void {
  if (value !== loaded) element.setAttribute('name', value);
}

/**
 * A built-in type written as `//EString` points into the file's own package, which EMF cannot
 * resolve. Point it into the Ecore package instead.
 */
function repairBuiltInType(element: Element): void {
  const builtIn = /^\/\/(E\w+)$/.exec(element.getAttribute('eType') ?? '')?.[1];
  if (!builtIn) return;
  const isAttribute = element.localName === 'eStructuralFeatures';
  const eType = isAttribute
    ? attributeEType(builtIn)
    : operationEType(builtIn);
  if (eType?.endsWith(`#//${builtIn}`)) element.setAttribute('eType', eType);
}

function patchAttribute(element: Element, attribute: UMLAttribute, loaded: UMLAttribute): void {
  patchName(element, attribute.name, loaded.name);
  const type = normalizeAttributeTypeDisplay(attribute.type);
  if (type !== normalizeAttributeTypeDisplay(loaded.type)) {
    element.setAttribute('eType', attributeEType(type));
  }
  repairBuiltInType(element);
  patchVisibility(element, attribute.visibility, loaded.visibility);
  patchDocumentation(element, attribute.documentation, loaded.documentation);
}

function patchOperation(element: Element, operation: UMLOperation, loaded: UMLOperation): void {
  patchName(element, operation.name, loaded.name);
  const returnType = normalizeOperationReturnType(operation.returnType);
  if (returnType !== normalizeOperationReturnType(loaded.returnType)) {
    const eType = operationEType(returnType);
    if (eType) element.setAttribute('eType', eType);
    else element.removeAttribute('eType');
  }
  repairBuiltInType(element);
  patchVisibility(element, operation.visibility, loaded.visibility);
  patchDocumentation(element, operation.documentation, loaded.documentation);
}

interface MemberPatch<T extends { id: string; originId?: string }> {
  members: readonly T[];
  loaded: readonly T[];
  elements: Map<string, Element>;
  patch: (element: Element, member: T, loaded: T) => void;
  render: (member: T) => string;
  localName: string;
}

/** Patch the attributes or operations of one class element: update, add and remove. */
function patchMembers<T extends { id: string; originId?: string }>(
  classElement: Element,
  { members, loaded, elements, patch, render, localName }: MemberPatch<T>,
): void {
  const loadedByOrigin = new Map(loaded.map(member => [originKey(member), member]));
  const kept = new Set<string>();
  for (const member of members) {
    const origin = originKey(member);
    const element = elements.get(origin);
    const loadedMember = loadedByOrigin.get(origin);
    if (element && loadedMember && element.parentElement === classElement && !kept.has(origin)) {
      kept.add(origin);
      patch(element, member, loadedMember);
      continue;
    }
    const xml = render(member);
    if (xml) insertChildElement(classElement, firstElement(classElement.ownerDocument, xml), localName);
  }
  for (const member of loaded) {
    const key = originKey(member);
    const element = elements.get(key);
    if (!kept.has(key) && element?.isConnected) removeElement(element);
  }
}

function patchMultiplicity(element: Element, rel: UMLRelationship, loaded: UMLRelationship): void {
  const target = normalizeMultiplicityDisplay(rel.targetMultiplicity);
  const targetChanged = target !== normalizeMultiplicityDisplay(loaded.targetMultiplicity);
  const sourceChanged = normalizeMultiplicityDisplay(rel.sourceMultiplicity)
    !== normalizeMultiplicityDisplay(loaded.sourceMultiplicity);
  if (targetChanged) {
    if (target) {
      const { lower, upper } = parseMultiplicity(target);
      element.setAttribute('lowerBound', String(lower));
      element.setAttribute('upperBound', String(upper));
    } else {
      element.removeAttribute('lowerBound');
      element.removeAttribute('upperBound');
    }
  }
  if (targetChanged || sourceChanged) {
    removeAnnotations(element, UML_MULTIPLICITY_ANNOTATION);
    insertAnnotation(element, renderMultiplicityAnnotation(rel, ''));
  }
}

function patchContainment(element: Element, rel: UMLRelationship, loaded: UMLRelationship): void {
  if (rel.type === loaded.type) return;
  if (rel.type === 'composition') {
    // A class-typed EAttribute cannot contain anything; it becomes the reference it stands for.
    if (!getElementType(element).includes('EReference')) {
      element.setAttribute('xsi:type', 'ecore:EReference');
      for (const attributeOnly of ['iD', 'defaultValueLiteral']) element.removeAttribute(attributeOnly);
    }
    element.setAttribute('containment', 'true');
  } else if (element.hasAttribute('containment')) {
    element.removeAttribute('containment');
  }
}

function patchReference(context: PatchContext, element: Element, rel: UMLRelationship, loaded: UMLRelationship): void {
  const targetName = context.modelClasses.get(rel.targetId)?.name ?? rel.targetId;
  if (!sameText(rel.label, loaded.label)) {
    const before = featurePath(element);
    element.setAttribute('name', referenceName(rel, targetName));
    // The opposite reference points at this one by name.
    replaceReferenceTokens(context.document, new Map([[before, featurePath(element)]]), context.isOwnResource);
  }
  if (loadedIdOf(context, rel.targetId) !== loaded.targetId) {
    element.setAttribute('eType', typeRefOf(context, rel.targetId));
  }
  patchContainment(element, rel, loaded);
  patchMultiplicity(element, rel, loaded);
  patchDocumentation(element, rel.documentation, loaded.documentation);
}

/** The loaded relationship `rel` still stands for, if it keeps its source class. */
function loadedCounterpart(context: PatchContext, rel: UMLRelationship): UMLRelationship | undefined {
  const key = originKey(rel);
  const loaded = context.loadedRelationships.get(key);
  if (!loaded || context.keptRelationships.has(key)) return undefined;
  if ((loaded.type === 'inheritance') !== (rel.type === 'inheritance')) return undefined;
  return loadedIdOf(context, rel.sourceId) === loaded.sourceId ? loaded : undefined;
}

function referenceTarget(context: PatchContext, rel: UMLRelationship): UmlEcoreReferenceTarget {
  return {
    rel,
    targetName: context.modelClasses.get(rel.targetId)?.name ?? rel.targetId,
    typeRef: typeRefOf(context, rel.targetId),
  };
}

function featurePath(feature: Element): string {
  const owner = feature.parentElement;
  const name = feature.getAttribute('name') ?? '';
  return owner ? `${classFragment(owner)}/${name}` : name;
}

function patchReferences(context: PatchContext, classElement: Element, outgoing: UMLRelationship[]): void {
  for (const rel of outgoing) {
    const loaded = loadedCounterpart(context, rel);
    const key = originKey(rel);
    const element = loaded && context.origins.references.get(key);
    if (loaded && element?.parentElement === classElement) {
      context.keptRelationships.add(key);
      patchReference(context, element, rel, loaded);
      continue;
    }
    if (loaded && element) {
      // Read from another class of the same name (in another package), which the diagram shows
      // as one class: leave it where it is.
      context.keptRelationships.add(key);
      continue;
    }
    const xml = renderReference(referenceTarget(context, rel));
    insertChildElement(classElement, firstElement(context.document, xml), 'eStructuralFeatures');
  }
}

/**
 * Keep the `eSuperTypes` entries the model still has (and those the editor does not show, like
 * classes of other files), drop removed ones and add new ones at the end.
 */
function patchSuperTypes(
  context: PatchContext,
  classElement: Element,
  inheritance: UMLRelationship[],
  renamed: Map<string, string>,
): void {
  // Entries into this file are compared by fragment, so `model.ecore#//A` matches `#//A`.
  const keyOf = (token: string) => ownFragment(token, context.isOwnResource) ?? token;
  const relIdByToken = new Map<string, string>();
  for (const [relId, origin] of context.origins.superTypes) {
    if (origin.owner !== classElement) continue;
    const key = keyOf(origin.token);
    relIdByToken.set(renamed.get(key) ?? key, relId);
  }
  const kept = new Set<string>();
  const added: string[] = [];
  for (const rel of inheritance) {
    const loaded = loadedCounterpart(context, rel);
    if (loaded && loadedIdOf(context, rel.targetId) === loaded.targetId) {
      const key = originKey(rel);
      kept.add(key);
      context.keptRelationships.add(key);
    } else {
      added.push(typeRefOf(context, rel.targetId));
    }
  }
  const before = (classElement.getAttribute('eSuperTypes') ?? '').split(/\s+/).filter(Boolean);
  const after = before.filter(token => {
    const relId = relIdByToken.get(keyOf(token));
    return relId === undefined || kept.has(relId);
  });
  for (const token of added) {
    if (!after.some(existing => keyOf(existing) === token)) after.push(token);
  }
  if (after.join(' ') === before.join(' ')) return;
  if (after.length > 0) classElement.setAttribute('eSuperTypes', after.join(' '));
  else classElement.removeAttribute('eSuperTypes');
}

function patchClass(
  context: PatchContext,
  cls: UMLClass,
  { element, loaded }: MatchedClass,
  outgoing: UMLRelationship[],
  renamed: Map<string, string>,
): void {
  patchFlag(element, 'abstract', cls.isAbstract, loaded.isAbstract);
  patchFlag(element, 'interface', cls.isInterface, loaded.isInterface);
  patchDocumentation(element, cls.documentation, loaded.documentation);
  patchMembers(element, {
    members: cls.attributes,
    loaded: loaded.attributes,
    elements: context.origins.attributes,
    patch: patchAttribute,
    render: renderAttribute,
    localName: 'eStructuralFeatures',
  });
  patchMembers(element, {
    members: cls.operations ?? [],
    loaded: loaded.operations,
    elements: context.origins.operations,
    patch: patchOperation,
    render: renderOperation,
    localName: 'eOperations',
  });
  patchSuperTypes(context, element, outgoing.filter(rel => rel.type === 'inheritance'), renamed);
  patchReferences(context, element, outgoing.filter(rel => rel.type !== 'inheritance'));
}

function addClass(context: PatchContext, cls: UMLClass, outgoing: UMLRelationship[]): void {
  const superTypeRefs = outgoing
    .filter(rel => rel.type === 'inheritance')
    .map(rel => typeRefOf(context, rel.targetId));
  const references = outgoing
    .filter(rel => rel.type !== 'inheritance')
    .map(rel => referenceTarget(context, rel));
  const element = firstElement(context.document, renderClass(cls, superTypeRefs, references));
  insertChildElement(context.rootPackage, element, 'eClassifiers');
}

/**
 * Remove the classes the model no longer has, and what the editor does not show that still points
 * at them (operation types, parameters, opposites). Runs before renaming, which may give another
 * class the deleted name.
 */
function removeDeletedClasses(context: PatchContext, loaded: UMLModel): void {
  const keptClasses = new Set(Array.from(context.matches.values(), match => match.loaded.id));
  const deleted: Element[] = loaded.classes
    .filter(cls => !keptClasses.has(cls.id))
    .map(cls => context.origins.classes.get(originKey(cls)))
    .filter((element): element is Element => Boolean(element?.isConnected));
  const fragments = deleted.map(element => classFragment(element));
  deleted.forEach(removeElement);
  removeReferencesTo(context.document, fragments, context.isOwnResource);
}

/** Remove the references the model no longer has, with the opposites pointing back at them. */
function removeDeletedReferences(context: PatchContext, loaded: UMLModel): void {
  for (const rel of loaded.relationships) {
    if (rel.type === 'inheritance' || context.keptRelationships.has(originKey(rel))) continue;
    const element = context.origins.references.get(originKey(rel));
    if (!element?.isConnected) continue;
    removeOppositesTo(context.document, featurePath(element), context.isOwnResource);
    removeElement(element);
  }
}

/** References into this file may also name it by file name or by the root package's nsURI. */
function ownResourceCheck(document: Document, fileName?: string): OwnResourceCheck {
  const nsUris = new Set(Array.from(document.getElementsByTagName('*'))
    .filter(element => element.localName === 'EPackage')
    .map(element => element.getAttribute('nsURI'))
    .filter((uri): uri is string => Boolean(uri)));
  const baseName = fileName?.split(/[\\/]/).at(-1);
  return resource => resource === ''
    || nsUris.has(resource)
    || (Boolean(baseName) && resource.split(/[\\/]/).at(-1) === baseName);
}

function outgoingBySource(model: UMLModel): Map<string, UMLRelationship[]> {
  const classIds = new Set(model.classes.map(cls => cls.id));
  const bySource = new Map<string, UMLRelationship[]>();
  for (const rel of model.relationships) {
    if (!classIds.has(rel.sourceId) || !classIds.has(rel.targetId)) continue;
    bySource.set(rel.sourceId, [...(bySource.get(rel.sourceId) ?? []), rel]);
  }
  return bySource;
}

/**
 * Write `model` into `originalEcore`, the file it was loaded from. Returns `null` if the file cannot
 * be read or has no package to add classes to; the caller then writes a new file.
 */
export function patchUmlEcore(model: UMLModel, originalEcore: string, fileName?: string): string | null {
  const parsed = parseEcoreUml(originalEcore);
  const rootPackage = parsed && firstRootPackage(parsed.document);
  if (!parsed || !rootPackage) return null;

  const context: PatchContext = {
    document: parsed.document,
    rootPackage,
    origins: parsed.origins,
    loadedRelationships: new Map(parsed.model.relationships.map(rel => [originKey(rel), rel])),
    modelClasses: new Map(model.classes.map(cls => [cls.id, cls])),
    matches: matchClasses(model, parsed.model, parsed.origins),
    keptRelationships: new Set(),
    isOwnResource: ownResourceCheck(parsed.document, fileName),
  };
  removeDeletedClasses(context, parsed.model);
  const renamed = renameClasses(context);
  const outgoing = outgoingBySource(model);
  for (const cls of model.classes) {
    const match = context.matches.get(cls.id);
    if (match) patchClass(context, cls, match, outgoing.get(cls.id) ?? [], renamed);
  }
  removeDeletedReferences(context, parsed.model);
  for (const cls of model.classes) {
    if (!context.matches.has(cls.id)) addClass(context, cls, outgoing.get(cls.id) ?? []);
  }
  return serializeEcoreDocument(context.document, originalEcore);
}
