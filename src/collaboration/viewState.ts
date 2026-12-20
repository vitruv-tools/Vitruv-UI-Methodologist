import * as Y from 'yjs';
import { VIEWS } from './document';

/** A view the document shows on the VSUM circle. Soft-deleted views are left out. */
export interface ViewState {
  /** Key of the view in the document. */
  key: string;
  /** ID of the view in the backend; `null` until the server wrote a new view back. */
  backendId: number | null;
  name: string;
  description: string;
  /** ID of the NeoJoin file; `null` until that file exists. */
  fileStorageId: number | null;
  /** Library IDs of the metamodels the view uses. */
  metaModelIds: number[];
}

/** What a client writes for a new view. The file already exists; the server creates the view. */
export interface ViewInput {
  name: string;
  description?: string;
  fileStorageId: number;
  metaModelIds: number[];
}

/**
 * The views of the document that are not soft-deleted, sorted by key. A view that can't be read
 * is left out. Reading never changes the document.
 */
export function readViews(doc: Y.Doc): ViewState[] {
  const views: ViewState[] = [];
  for (const [key, element] of [...doc.getMap(VIEWS).entries()].sort(([a], [b]) => compareKeys(a, b))) {
    const view = readView(key, element);
    if (view !== null) views.push(view);
  }
  return views;
}

function compareKeys(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** Whether two lists from {@link readViews} show the same views. */
export function sameViews(a: readonly ViewState[], b: readonly ViewState[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((view, index) => sameView(view, b[index]));
}

function readView(key: string, element: unknown): ViewState | null {
  if (!(element instanceof Y.Map) || element.get('softDeleted') === true) return null;
  const name = element.get('name');
  const backendId = optionalId(element.get('backendId'));
  const fileStorageId = optionalId(element.get('fileStorageId'));
  const metaModelIds = readIds(element.get('metaModelIds'));
  if (typeof name !== 'string' || backendId === undefined || fileStorageId === undefined || metaModelIds === null) {
    return null;
  }
  return {
    key,
    backendId,
    name,
    description: readText(element.get('description')),
    fileStorageId,
    metaModelIds,
  };
}

function sameView(a: ViewState, b: ViewState | undefined): boolean {
  if (b === undefined) return false;
  return a.key === b.key
    && a.backendId === b.backendId
    && a.name === b.name
    && a.description === b.description
    && a.fileStorageId === b.fileStorageId
    && a.metaModelIds.length === b.metaModelIds.length
    && a.metaModelIds.every((id, index) => id === b.metaModelIds[index]);
}

/** `null` for an empty id, the id itself when it is one, and `undefined` when the value isn't an id. */
function optionalId(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return Number.isSafeInteger(value) && (value as number) > 0 ? value as number : undefined;
}

function readIds(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const ids: number[] = [];
  for (const id of value) {
    if (!Number.isSafeInteger(id) || (id as number) <= 0) return null;
    if (!ids.includes(id as number)) ids.push(id as number);
  }
  return ids;
}

function readText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!(value instanceof Y.Text)) return '';
  return value.toJSON();
}
