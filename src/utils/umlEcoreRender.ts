/** Ecore XML for single UML elements, shared by writing a new file and patching an existing one. */
import {
  isPrimitiveAttributeType,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  ECORE_DOCUMENTATION_ANNOTATION,
  UML_MULTIPLICITY_ANNOTATION,
  UML_MULTIPLICITY_SOURCE_KEY,
  UML_MULTIPLICITY_TARGET_KEY,
  UML_VISIBILITY_ANNOTATION,
  UMLAttribute,
  UMLClass,
  UMLOperation,
  UMLRelationship,
  UMLVisibility,
} from './ecoreToUml';
import { ECORE_XML_NAMESPACE } from './ecoreXmlNamespaces';
import {
  formatMultiplicity,
  impliedSourceMultiplicity,
  normalizeMultiplicityDisplay,
  parseMultiplicity,
} from './umlMultiplicity';

const ECORE_NS = ECORE_XML_NAMESPACE;

/** Reference to a built-in Ecore data type, e.g. `ecore:EDataType http://…/Ecore#//EString`. */
function ecoreDataType(name: string): string {
  return `ecore:EDataType ${ECORE_NS}#//${name}`;
}

// Built-in types must point into the Ecore package. A bare `//EString` would be resolved
// inside the user's own package, which EMF rejects as an unresolved reference.
const PRIMITIVE_ETYPE: Record<string, string> = {
  EString: ecoreDataType('EString'),
  String: ecoreDataType('EString'),
  EInt: ecoreDataType('EInt'),
  Int: ecoreDataType('EInt'),
  EBoolean: ecoreDataType('EBoolean'),
  Boolean: ecoreDataType('EBoolean'),
  EFloat: ecoreDataType('EFloat'),
  Float: ecoreDataType('EFloat'),
  EDouble: ecoreDataType('EDouble'),
  Double: ecoreDataType('EDouble'),
  ELong: ecoreDataType('ELong'),
  Long: ecoreDataType('ELong'),
  EShort: ecoreDataType('EShort'),
  Short: ecoreDataType('EShort'),
  EChar: ecoreDataType('EChar'),
  Char: ecoreDataType('EChar'),
  EByte: ecoreDataType('EByte'),
  Byte: ecoreDataType('EByte'),
  EDate: ecoreDataType('EDate'),
  Date: ecoreDataType('EDate'),
  EBigDecimal: ecoreDataType('EBigDecimal'),
  EBigInteger: ecoreDataType('EBigInteger'),
  EObject: `ecore:EClass ${ECORE_NS}#//EObject`,
};

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    // A raw line break in an attribute would be read back as a space.
    .replaceAll('\n', '&#xA;')
    .replaceAll('\r', '&#xD;')
    .replaceAll('\t', '&#x9;');
}

export function attributeEType(typeName: string): string {
  const normalized = normalizeAttributeTypeDisplay(typeName);
  if (PRIMITIVE_ETYPE[normalized]) return PRIMITIVE_ETYPE[normalized];
  if (PRIMITIVE_ETYPE[typeName]) return PRIMITIVE_ETYPE[typeName];
  return PRIMITIVE_ETYPE.EString;
}

export function renderVisibilityAnnotation(visibility: UMLVisibility, indent: string): string {
  if (visibility === '+') return '';
  return (
    `${indent}<eAnnotations source="${UML_VISIBILITY_ANNOTATION}">` +
    `\n${indent}  <details key="symbol" value="${escapeXml(visibility)}"/>` +
    `\n${indent}</eAnnotations>`
  );
}

export function renderDocumentationAnnotation(documentation: string | undefined, indent: string): string {
  if (documentation === undefined || documentation === '') return '';
  return (
    `${indent}<eAnnotations source="${ECORE_DOCUMENTATION_ANNOTATION}">` +
    `\n${indent}  <details key="documentation" value="${escapeXml(documentation)}"/>` +
    `\n${indent}</eAnnotations>`
  );
}

export function renderAttribute(attr: UMLAttribute): string {
  const typeName = normalizeAttributeTypeDisplay(attr.type);
  if (!isPrimitiveAttributeType(typeName)) return '';
  const eType = attributeEType(typeName);
  const annotations = [
    renderDocumentationAnnotation(attr.documentation, '      '),
    renderVisibilityAnnotation(attr.visibility, '      '),
  ].filter(Boolean).join('\n');
  const openTag =
    `    <eStructuralFeatures xsi:type="ecore:EAttribute" name="${escapeXml(attr.name)}"` +
    ` eType="${escapeXml(eType)}" lowerBound="0" upperBound="1"`;
  // UML attributes are scalar; Ecore stores them as optional single values.
  if (!annotations) {
    return `${openTag}/>`;
  }
  return `${openTag}>\n${annotations}\n    </eStructuralFeatures>`;
}

/** Returns the operation's eType, or undefined for void operations (Ecore omits eType). */
export function operationEType(typeName: string): string | undefined {
  const normalized = normalizeOperationReturnType(typeName);
  return PRIMITIVE_ETYPE[normalized];
}

export function renderOperation(op: UMLOperation): string {
  const eType = operationEType(op.returnType);
  const annotations = [
    renderDocumentationAnnotation(op.documentation, '      '),
    renderVisibilityAnnotation(op.visibility, '      '),
  ].filter(Boolean).join('\n');
  const eTypeAttr = eType ? ` eType="${escapeXml(eType)}"` : '';
  const openTag = `    <eOperations name="${escapeXml(op.name)}"${eTypeAttr}`;
  if (!annotations) {
    return `${openTag}/>`;
  }
  return `${openTag}>\n${annotations}\n    </eOperations>`;
}

/**
 * Ecore only stores the target bounds. The source end, and a target spelled differently from its
 * bounds (`*`), go into an annotation so they survive saving and reloading.
 */
export function renderMultiplicityAnnotation(rel: UMLRelationship, indent: string): string {
  const target = normalizeMultiplicityDisplay(rel.targetMultiplicity);
  const source = normalizeMultiplicityDisplay(rel.sourceMultiplicity);
  const details: string[] = [];
  if (target) {
    const { lower, upper } = parseMultiplicity(target);
    if (formatMultiplicity(lower, upper) !== target) {
      details.push(`${indent}  <details key="${UML_MULTIPLICITY_TARGET_KEY}" value="${escapeXml(target)}"/>`);
    }
  }
  if (source !== impliedSourceMultiplicity(target)) {
    details.push(`${indent}  <details key="${UML_MULTIPLICITY_SOURCE_KEY}" value="${escapeXml(source)}"/>`);
  }
  if (details.length === 0) return '';
  return (
    `${indent}<eAnnotations source="${UML_MULTIPLICITY_ANNOTATION}">` +
    `\n${details.join('\n')}` +
    `\n${indent}</eAnnotations>`
  );
}

/** An outgoing reference of a class and how the file points to its target class. */
export interface UmlEcoreReferenceTarget {
  rel: UMLRelationship;
  targetName: string;
  /** `eType` value pointing at the target class, e.g. `#//blocks/Block`. */
  typeRef: string;
}

export function referenceName(rel: UMLRelationship, targetName: string): string {
  return rel.label?.trim() || `${rel.type}_${targetName}`.toLowerCase();
}

export function renderReference({ rel, targetName, typeRef }: UmlEcoreReferenceTarget): string {
  const refName = referenceName(rel, targetName);
  const targetMultiplicity = normalizeMultiplicityDisplay(rel.targetMultiplicity);
  // No target multiplicity: leave the bounds out (Ecore then defaults to 0..1) so it reads back as
  // "none" instead of becoming an explicit 0..1.
  let boundsAttrs = '';
  if (targetMultiplicity) {
    const { lower, upper } = parseMultiplicity(targetMultiplicity);
    boundsAttrs = ` lowerBound="${lower}" upperBound="${upper}"`;
  }
  const containment = rel.type === 'composition';
  const openTag =
    `    <eStructuralFeatures xsi:type="ecore:EReference" name="${escapeXml(refName)}"` +
    ` eType="${escapeXml(typeRef)}" containment="${containment}"${boundsAttrs}`;
  const annotations = [
    renderDocumentationAnnotation(rel.documentation, '      '),
    renderMultiplicityAnnotation(rel, '      '),
  ].filter(Boolean).join('\n');
  return annotations
    ? `${openTag}>\n${annotations}\n    </eStructuralFeatures>`
    : `${openTag}/>`;
}

/** One `<eClassifiers>` element; `superTypeRefs` and the references' `typeRef` point at classes. */
export function renderClass(
  cls: UMLClass,
  superTypeRefs: string[],
  outgoingRefs: UmlEcoreReferenceTarget[],
): string {
  const attrs: string[] = [];
  if (cls.isAbstract) attrs.push('abstract="true"');
  if (cls.isInterface) attrs.push('interface="true"');
  if (superTypeRefs.length > 0) {
    attrs.push(`eSuperTypes="${escapeXml(superTypeRefs.join(' '))}"`);
  }

  const attrLines = cls.attributes.map(a => renderAttribute(a)).filter(Boolean);
  const opLines = (cls.operations ?? []).map(o => renderOperation(o));
  const refLines = outgoingRefs.map(renderReference);

  const body = [
    renderDocumentationAnnotation(cls.documentation, '    '),
    ...attrLines,
    ...opLines,
    ...refLines,
  ].filter(Boolean).join('\n');
  const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';

  if (body) {
    return (
      `  <eClassifiers xsi:type="ecore:EClass" name="${escapeXml(cls.name)}"${attrStr}>\n` +
      `${body}\n` +
      `  </eClassifiers>`
    );
  }
  return `  <eClassifiers xsi:type="ecore:EClass" name="${escapeXml(cls.name)}"${attrStr}/>`;
}
