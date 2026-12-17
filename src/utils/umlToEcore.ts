import { UMLModel } from './ecoreToUml';
import { ECORE_XML_NAMESPACE, XSI_XML_NAMESPACE } from './ecoreXmlNamespaces';
import { escapeXml, renderClass, UmlEcoreReferenceTarget } from './umlEcoreRender';
import { patchUmlEcore } from './umlEcorePatch';

const ECORE_NS = ECORE_XML_NAMESPACE;
const XSI_NS = XSI_XML_NAMESPACE;

function extractPackageOpening(originalEcore?: string): {
  name: string;
  nsURI?: string;
  nsPrefix?: string;
} {
  const fallback = { name: 'model' };
  if (!originalEcore?.trim()) return fallback;

  const nameMatch = /<(?:ecore:)?EPackage[^>]*\bname="([^"]+)"/i.exec(originalEcore);
  const nsUriMatch = /\bnsURI="([^"]+)"/.exec(originalEcore);
  const nsPrefixMatch = /\bnsPrefix="([^"]+)"/.exec(originalEcore);

  return {
    name: nameMatch?.[1] || fallback.name,
    nsURI: nsUriMatch?.[1],
    nsPrefix: nsPrefixMatch?.[1],
  };
}

/**
 * Serialize a UML model back to Ecore XML.
 *
 * With the file the model was loaded from, only the parts edited in the UML editor change:
 * packages, enums, data types, annotations and everything else the editor does not show are kept.
 * Without one (or if it cannot be read), a new file with a single package is written; it keeps the
 * package name / nsURI / nsPrefix of `originalEcore` when given.
 */
export function umlToEcore(
  model: UMLModel,
  originalEcore?: string,
  options: { fileName?: string } = {},
): string {
  if (originalEcore?.trim()) {
    const patched = patchUmlEcore(model, originalEcore, options.fileName);
    if (patched !== null) return patched;
  }
  return generateEcore(model, originalEcore);
}

/** Write a new file with one package that holds every class. */
function generateEcore(model: UMLModel, originalEcore?: string): string {
  const pkg = extractPackageOpening(originalEcore);
  const classById = new Map(model.classes.map(c => [c.id, c]));

  const inheritanceBySource = new Map<string, string[]>();
  const refsBySource = new Map<string, UmlEcoreReferenceTarget[]>();

  for (const rel of model.relationships) {
    const target = classById.get(rel.targetId);
    if (!target) continue;
    const typeRef = `#//${target.name}`;
    if (rel.type === 'inheritance') {
      const list = inheritanceBySource.get(rel.sourceId) ?? [];
      list.push(typeRef);
      inheritanceBySource.set(rel.sourceId, list);
    } else {
      const list = refsBySource.get(rel.sourceId) ?? [];
      list.push({ rel, targetName: target.name, typeRef });
      refsBySource.set(rel.sourceId, list);
    }
  }

  const classBlocks = model.classes.map(cls =>
    renderClass(
      cls,
      inheritanceBySource.get(cls.id) ?? [],
      refsBySource.get(cls.id) ?? [],
    ),
  );

  const pkgAttrs = [
    `xmlns:xsi="${XSI_NS}"`,
    `xmlns:ecore="${ECORE_NS}"`,
    `name="${escapeXml(pkg.name)}"`,
  ];
  if (pkg.nsURI) pkgAttrs.push(`nsURI="${escapeXml(pkg.nsURI)}"`);
  if (pkg.nsPrefix) pkgAttrs.push(`nsPrefix="${escapeXml(pkg.nsPrefix)}"`);

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<ecore:EPackage ${pkgAttrs.join(' ')}>\n` +
    `${classBlocks.join('\n')}\n` +
    `</ecore:EPackage>\n`
  );
}

/**
 * Stable JSON snapshot of semantic UML content. Ignores layout coordinates and `originId`, which
 * only records where a part came from: renaming a class back leaves no change.
 */
export function umlSemanticSnapshot(model: UMLModel): string {
  return JSON.stringify({
    classes: model.classes.map(({ x, y, originId, ...rest }) => ({
      ...rest,
      attributes: rest.attributes.map(({ originId: _origin, ...attribute }) => attribute),
      operations: (rest.operations ?? []).map(({ originId: _origin, ...operation }) => operation),
    })),
    relationships: model.relationships.map(({ originId: _origin, ...relationship }) => relationship),
  });
}
