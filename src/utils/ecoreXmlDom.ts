/**
 * Helpers to change an Ecore document in place and write it back. Edits keep the file's
 * indentation, and the writer keeps everything it does not touch as it was.
 */
import { ECORE_XML_NAMESPACE, XSI_XML_NAMESPACE } from './ecoreXmlNamespaces';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const PROCESSING_INSTRUCTION_NODE = 7;
const COMMENT_NODE = 8;
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';
const DEFAULT_INDENT_UNIT = '  ';

export function directChildren(element: Element, localName: string): Element[] {
  return Array.from(element.children).filter(child => child.localName === localName);
}

function isBlankText(node: Node | null): node is Text {
  return node?.nodeType === TEXT_NODE && !node.textContent?.trim();
}

/** The whitespace in front of an element on its own line, or '' if it does not start a line. */
function indentOf(element: Element): string {
  const previous = element.previousSibling;
  if (!isBlankText(previous)) return '';
  const text = previous.textContent ?? '';
  const lineStart = text.lastIndexOf('\n');
  return lineStart === -1 ? '' : text.slice(lineStart + 1);
}

function childIndent(parent: Element): string {
  const sibling = Array.from(parent.children).find(child => indentOf(child) !== '');
  return sibling ? indentOf(sibling) : indentOf(parent) + DEFAULT_INDENT_UNIT;
}

/** Put every child element of `element` on its own line, indented one step more than its parent. */
function formatSubtree(element: Element, indent: string, unit: string): void {
  if (element.children.length === 0) return;
  for (const node of Array.from(element.childNodes)) {
    if (isBlankText(node)) node.remove();
  }
  const document = element.ownerDocument;
  for (const child of Array.from(element.children)) {
    element.insertBefore(document.createTextNode(`\n${indent}${unit}`), child);
    formatSubtree(child, indent + unit, unit);
  }
  element.appendChild(document.createTextNode(`\n${indent}`));
}

function prepareChild(parent: Element, child: Element): string {
  const indent = childIndent(parent);
  const unit = indent.slice(indentOf(parent).length) || DEFAULT_INDENT_UNIT;
  formatSubtree(child, indent, unit);
  return indent;
}

function appendToEmpty(parent: Element, child: Element, indent: string): void {
  for (const node of Array.from(parent.childNodes)) {
    if (isBlankText(node)) node.remove();
  }
  const document = parent.ownerDocument;
  parent.append(
    document.createTextNode(`\n${indent}`),
    child,
    document.createTextNode(`\n${indentOf(parent)}`),
  );
}

/**
 * Add `child` behind the last child element named `afterLocalName`, or behind the last child
 * element if there is none.
 */
export function insertChildElement(parent: Element, child: Element, afterLocalName?: string): void {
  const indent = prepareChild(parent, child);
  const named = afterLocalName ? directChildren(parent, afterLocalName) : [];
  const anchor = named.at(-1) ?? parent.lastElementChild;
  if (!anchor) {
    appendToEmpty(parent, child, indent);
    return;
  }
  anchor.after(parent.ownerDocument.createTextNode(`\n${indent}`), child);
}

/** Add `child` in front of all other child elements. */
export function insertFirstChildElement(parent: Element, child: Element): void {
  const indent = prepareChild(parent, child);
  const first = parent.firstElementChild;
  if (!first) {
    appendToEmpty(parent, child, indent);
    return;
  }
  first.before(child, parent.ownerDocument.createTextNode(`\n${indent}`));
}

/** Remove an element together with the line break in front of it. */
export function removeElement(element: Element): void {
  const parent = element.parentElement;
  if (isBlankText(element.previousSibling)) element.previousSibling.remove();
  element.remove();
  if (parent && parent.children.length === 0) {
    for (const node of Array.from(parent.childNodes)) {
      if (isBlankText(node)) node.remove();
    }
  }
}

/** Parse Ecore XML elements (with `xsi:` and `ecore:` prefixes) for use in `document`. */
export function parseElements(document: Document, xml: string): Element[] {
  const wrapped =
    `<fragment xmlns:xsi="${XSI_XML_NAMESPACE}" xmlns:ecore="${ECORE_XML_NAMESPACE}">${xml}</fragment>`;
  const parsed = new DOMParser().parseFromString(wrapped, 'text/xml');
  return Array.from(parsed.documentElement.children).map(
    child => document.importNode(child, true),
  );
}

/** Declare the `xsi:` and `ecore:` prefixes on the root element if the file does not yet. */
export function ensureEcoreNamespaces(document: Document): void {
  const root = document.documentElement;
  if (!root.hasAttribute('xmlns:xsi')) {
    root.setAttributeNS(XMLNS_NAMESPACE, 'xmlns:xsi', XSI_XML_NAMESPACE);
  }
  if (!root.hasAttribute('xmlns:ecore')) {
    root.setAttributeNS(XMLNS_NAMESPACE, 'xmlns:ecore', ECORE_XML_NAMESPACE);
  }
}

function isPackageElement(element: Element): boolean {
  return element.localName === 'EPackage' || element.localName === 'eSubpackages';
}

/** The top-level packages of the file: the root element itself, or the packages of an XMI root. */
function rootPackages(document: Document): Element[] {
  const root = document.documentElement;
  if (isPackageElement(root)) return [root];
  return Array.from(root.children).filter(isPackageElement);
}

export function firstRootPackage(document: Document): Element | null {
  return rootPackages(document)[0] ?? null;
}

/** `#//`, or `#/<n>/` for the n-th of several top-level packages (EMF's URI fragment rule). */
function rootFragmentPrefix(rootPackage: Element): string {
  const roots = rootPackages(rootPackage.ownerDocument);
  return roots.length > 1 ? `#/${roots.indexOf(rootPackage)}/` : '#//';
}

/** The reference to a class element from inside its file, e.g. `#//blocks/ports/Port`. */
export function classFragment(classElement: Element, name = classElement.getAttribute('name') ?? ''): string {
  const packages: Element[] = [];
  for (let parent = classElement.parentElement; parent; parent = parent.parentElement) {
    if (isPackageElement(parent)) packages.unshift(parent);
  }
  const [rootPackage, ...subPackages] = packages;
  if (!rootPackage) return `#//${name}`;
  const path = [...subPackages.map(pkg => pkg.getAttribute('name') ?? ''), name];
  return rootFragmentPrefix(rootPackage) + path.join('/');
}

/** The reference a new class gets once it is added to `rootPackage`. */
export function rootClassFragment(rootPackage: Element, name: string): string {
  return rootFragmentPrefix(rootPackage) + name;
}

/** Whether the part of a reference in front of `#` names this file (it is empty for most). */
export type OwnResourceCheck = (resource: string) => boolean;

export const ONLY_LOCAL_REFERENCES: OwnResourceCheck = resource => resource === '';

/**
 * The `#//…` fragment of a reference into this file, or `null` for a reference into another
 * one. `model.ecore#//A` and `http://own-ns-uri#//A` point into this file as well as `#//A`.
 */
export function ownFragment(token: string, isOwnResource: OwnResourceCheck): string | null {
  const hash = token.indexOf('#');
  if (hash === -1) return null;
  return isOwnResource(token.slice(0, hash)) ? token.slice(hash) : null;
}

function fragmentIsBelow(fragment: string, target: string): boolean {
  return fragment === target || fragment.startsWith(`${target}/`);
}

function replaceToken(
  token: string,
  replacements: Map<string, string>,
  isOwnResource: OwnResourceCheck,
): string {
  const fragment = ownFragment(token, isOwnResource);
  if (fragment === null) return token;
  const resource = token.slice(0, token.length - fragment.length);
  // Paths into the element, like `#//A/items` in an eOpposite, move along with it.
  for (const [before, after] of replacements) {
    if (fragmentIsBelow(fragment, before)) return resource + after + fragment.slice(before.length);
  }
  return token;
}

function eachReferenceAttribute(document: Document, visit: (element: Element, attribute: Attr) => void): void {
  for (const element of Array.from(document.getElementsByTagName('*'))) {
    if (!element.isConnected) continue;
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.value.includes('#')) visit(element, attribute);
    }
  }
}

/**
 * Replace `eType` / `eSuperTypes` / `eOpposite` style entries that point into this file: entries
 * equal to a key (`#//A`), and paths below it (`#//A/items`).
 */
export function replaceReferenceTokens(
  document: Document,
  replacements: Map<string, string>,
  isOwnResource: OwnResourceCheck = ONLY_LOCAL_REFERENCES,
): void {
  if (replacements.size === 0) return;
  eachReferenceAttribute(document, (_element, attribute) => {
    const replaced = attribute.value.split(/(\s+)/)
      .map(part => replaceToken(part, replacements, isOwnResource))
      .join('');
    if (replaced !== attribute.value) attribute.value = replaced;
  });
}

/** Remove `eOpposite` entries that point at a feature that no longer exists. */
export function removeOppositesTo(
  document: Document,
  featurePath: string,
  isOwnResource: OwnResourceCheck = ONLY_LOCAL_REFERENCES,
): void {
  eachReferenceAttribute(document, (element, attribute) => {
    if (attribute.name === 'eOpposite' && ownFragment(attribute.value, isOwnResource) === featurePath) {
      element.removeAttribute('eOpposite');
    }
  });
}

/** Attributes that list several classes; a deleted one is just left out. */
const REFERENCE_LIST_ATTRIBUTES = new Set(['eSuperTypes', 'eExceptions', 'eKeys']);
/** Elements that cannot exist without their type. */
const TYPED_ELEMENTS = new Set(['eStructuralFeatures', 'eParameters']);

function removeTypedElement(element: Element): void {
  const typed = TYPED_ELEMENTS.has(element.localName) ? element : element.parentElement;
  removeElement(typed && TYPED_ELEMENTS.has(typed.localName) ? typed : element);
}

/**
 * Clean up what still points at deleted classes (`deleted` holds their `#//…` fragments): list
 * entries go, an operation becomes void, and a feature or parameter of that type goes.
 */
export function removeReferencesTo(
  document: Document,
  deleted: readonly string[],
  isOwnResource: OwnResourceCheck = ONLY_LOCAL_REFERENCES,
): void {
  if (deleted.length === 0) return;
  const pointsAtDeleted = (token: string) => {
    const fragment = ownFragment(token, isOwnResource);
    return fragment !== null && deleted.some(target => fragmentIsBelow(fragment, target));
  };
  eachReferenceAttribute(document, (element, attribute) => {
    if (!element.isConnected || !element.hasAttribute(attribute.name)) return;
    if (REFERENCE_LIST_ATTRIBUTES.has(attribute.name)) {
      const kept = attribute.value.split(/\s+/).filter(token => token && !pointsAtDeleted(token));
      if (kept.length > 0) attribute.value = kept.join(' ');
      else element.removeAttribute(attribute.name);
      return;
    }
    if (!pointsAtDeleted(attribute.value.trim().split(/\s+/).at(-1) ?? '')) return;
    if (attribute.name === 'eOpposite') element.removeAttribute('eOpposite');
    else if (element.localName === 'eOperations') element.removeAttribute(attribute.name);
    else if (attribute.name === 'eType' || attribute.name === 'eClassifier') removeTypedElement(element);
  });
}

function escapeText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Line breaks and tabs stay character references, so reading the file again keeps them. */
function escapeAttribute(value: string): string {
  return escapeText(value)
    .replaceAll('"', '&quot;')
    .replaceAll('\n', '&#xA;')
    .replaceAll('\r', '&#xD;')
    .replaceAll('\t', '&#x9;');
}

function serializeElement(element: Element): string {
  const attributes = Array.from(element.attributes)
    .map(attribute => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`)
    .join('');
  const content = Array.from(element.childNodes).map(serializeNode).join('');
  return content
    ? `<${element.tagName}${attributes}>${content}</${element.tagName}>`
    : `<${element.tagName}${attributes}/>`;
}

function serializeNode(node: Node): string {
  switch (node.nodeType) {
    case ELEMENT_NODE:
      return serializeElement(node as Element);
    case TEXT_NODE:
      return escapeText(node.textContent ?? '');
    case CDATA_SECTION_NODE:
      return `<![CDATA[${node.textContent ?? ''}]]>`;
    case COMMENT_NODE:
      return `<!--${node.textContent ?? ''}-->`;
    case PROCESSING_INSTRUCTION_NODE: {
      const instruction = node as ProcessingInstruction;
      return `<?${instruction.target} ${instruction.data}?>`;
    }
    default:
      return '';
  }
}

/** Write the document back, with the XML declaration of the file it was read from. */
export function serializeEcoreDocument(document: Document, originalXml: string): string {
  const declaration = /^﻿?\s*(<\?xml[^?]*\?>)/.exec(originalXml)?.[1]
    ?? '<?xml version="1.0" encoding="UTF-8"?>';
  const body = Array.from(document.childNodes).map(serializeNode).filter(Boolean).join('\n');
  return `${declaration}\n${body}\n`;
}
