import * as Y from 'yjs';
import { CLASSIFIERS, PACKAGE, UML_LAYOUT, type ElementRefValue, type ExtraElement } from '../../collaboration/document';

/** Builders for a metamodel's entries in the shared document, as the server's `setContents` fills them. */

export const ECORE = 'http://www.eclipse.org/emf/2002/Ecore';
export const builtIn = (name: string): ElementRefValue => ({ kind: 'external', href: `ecore:EDataType ${ECORE}#//${name}` });
export const local = (id: string, fallback = id): ElementRefValue => ({ kind: 'local', id, fallback });

export function annotation(source: string, details: Record<string, string>): ExtraElement {
  return {
    name: 'eAnnotations',
    attributes: [{ name: 'source', value: source }],
    children: Object.entries(details).map(([key, value]) => ({
      name: 'details',
      attributes: [{ name: 'key', value: key }, { name: 'value', value }],
      children: [],
    })),
  };
}

export const visibility = (symbol: string) => annotation('uml.visibility', { symbol });

export type Fields = Record<string, unknown>;

/** A member as the server writes it, with the given fields over the defaults. */
export function member(fields: Fields): Y.Map<unknown> {
  const { description = '', ...rest } = fields;
  return new Y.Map<unknown>(Object.entries({
    name: '',
    lower: 0,
    upper: 1,
    softDeleted: false,
    softDeletedVia: null,
    extraAttributes: [],
    extraChildren: [],
    ...rest,
    description: new Y.Text(String(description)),
  }));
}

export function members(items: Fields[] = []): Y.Array<Y.Map<unknown>> {
  const array = new Y.Array<Y.Map<unknown>>();
  array.push(items.map(member));
  return array;
}

export interface ClassifierInput {
  id: string;
  kind?: 'class' | 'enum' | 'dataType';
  name: string;
  description?: string;
  abstract?: boolean;
  interface?: boolean;
  supertypes?: ElementRefValue[];
  attributes?: Fields[];
  references?: Fields[];
  operations?: Fields[];
  softDeleted?: boolean;
}

/** A document with the entries of metamodel 12. */
export function entries(classifiers: ClassifierInput[], pkg: { editable?: boolean; problems?: string[] } = {}): Y.Doc {
  const doc = new Y.Doc();
  addEntries(doc, classifiers, pkg);
  return doc;
}

/** Adds the entries of metamodel 12 to a document, as the server does when it loads them. */
export function addEntries(
  doc: Y.Doc,
  classifiers: ClassifierInput[],
  pkg: { editable?: boolean; problems?: string[]; positions?: Record<string, { x: number; y: number }> } = {},
): void {
  doc.transact(() => {
    doc.getMap(PACKAGE).set('12', new Y.Map<unknown>(Object.entries({
      name: 'cars',
      nsURI: 'http://cars',
      nsPrefix: 'cars',
      editable: pkg.editable ?? true,
      problems: pkg.problems ?? [],
      extraAttributes: [],
      extraChildren: [],
    })));
    const byId = new Y.Map<unknown>();
    for (const input of classifiers) {
      byId.set(input.id, new Y.Map<unknown>(Object.entries({
        kind: input.kind ?? 'class',
        name: input.name,
        description: new Y.Text(input.description ?? ''),
        abstract: input.abstract ?? false,
        interface: input.interface ?? false,
        supertypes: input.supertypes ?? [],
        attributes: members(input.attributes),
        references: members(input.references),
        operations: members(input.operations),
        literals: members(),
        softDeleted: input.softDeleted ?? false,
        softDeletedVia: null,
        extraAttributes: [],
        extraChildren: [],
      })));
    }
    doc.getMap(CLASSIFIERS).set('12', byId);
    const layout = new Y.Map<unknown>();
    for (const [id, position] of Object.entries(pkg.positions ?? {})) {
      layout.set(id, { x: position.x, y: position.y });
    }
    doc.getMap(UML_LAYOUT).set('12', layout);
  }, 'server');
}
