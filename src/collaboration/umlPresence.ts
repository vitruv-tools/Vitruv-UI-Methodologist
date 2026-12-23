import type { Awareness } from 'y-protocols/awareness';
import {
  CURSOR_THROTTLE_MS,
  cursorInitials,
  pickCursorColor,
  type CursorPoint,
} from './cursorPresence';

/**
 * Live UML-panel presence. Like canvas cursors, it travels as Yjs awareness and is never saved.
 *
 * Next to `user` and `cursor`, a client may publish:
 * - `umlCursor`: `{ metaModelId, x, y }` in diagram coordinates, or `null` outside the panel
 * - `umlEditing`: `{ metaModelId, classifierId, memberId?, field }`, or `null` when nothing is selected
 *
 * Only users in the same metamodel's panel are shown there.
 */

/** A class is selected and no field is being edited. */
export const UML_SELECTION_FIELD = 'class';

export interface UmlCursor extends CursorPoint {
  metaModelId: number;
}

export interface UmlEditing {
  metaModelId: number;
  classifierId: string;
  memberId?: string;
  field: string;
}

export interface RemoteUmlUser {
  clientId: number;
  name: string;
  initials: string;
  color: string;
}

export interface RemoteUmlCursor extends RemoteUmlUser, CursorPoint {}

export interface RemoteUmlEditing extends RemoteUmlUser, UmlEditing {}

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMetaModelId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function readUser(state: unknown, clientId: number): RemoteUmlUser | undefined {
  if (typeof state !== 'object' || state === null) return undefined;
  const user = (state as { user?: Record<string, unknown> }).user;
  const name = typeof user?.name === 'string' && user.name.trim() !== '' ? user.name : 'User';
  const color =
    typeof user?.color === 'string' && COLOR_PATTERN.test(user.color)
      ? user.color
      : pickCursorColor([], clientId);
  return { clientId, name, initials: cursorInitials(name), color };
}

function readCursor(value: unknown, metaModelId: number): UmlCursor | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const cursor = value as Record<string, unknown>;
  if (cursor.metaModelId !== metaModelId || !isCoordinate(cursor.x) || !isCoordinate(cursor.y)) {
    return undefined;
  }
  return { metaModelId, x: cursor.x, y: cursor.y };
}

function readEditing(value: unknown, metaModelId: number): UmlEditing | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const editing = value as Record<string, unknown>;
  if (
    editing.metaModelId !== metaModelId
    || typeof editing.classifierId !== 'string'
    || editing.classifierId === ''
    || typeof editing.field !== 'string'
    || editing.field === ''
  ) {
    return undefined;
  }
  const memberId = typeof editing.memberId === 'string' && editing.memberId !== ''
    ? editing.memberId
    : undefined;
  return {
    metaModelId,
    classifierId: editing.classifierId,
    field: editing.field,
    ...(memberId === undefined ? {} : { memberId }),
  };
}

function remoteStates(awareness: Awareness): [number, unknown][] {
  return [...awareness.getStates()].filter(([clientId]) => clientId !== awareness.clientID);
}

/** The UML cursors of other users in this metamodel's panel. */
export function readRemoteUmlCursors(awareness: Awareness, metaModelId: number): RemoteUmlCursor[] {
  const cursors: RemoteUmlCursor[] = [];
  for (const [clientId, state] of remoteStates(awareness)) {
    const user = readUser(state, clientId);
    const cursor = readCursor((state as { umlCursor?: unknown } | null)?.umlCursor, metaModelId);
    if (user === undefined || cursor === undefined) continue;
    cursors.push({ ...user, x: cursor.x, y: cursor.y });
  }
  return cursors;
}

/** What other users in this metamodel's panel have selected or are editing. */
export function readRemoteUmlEditing(awareness: Awareness, metaModelId: number): RemoteUmlEditing[] {
  const editing: RemoteUmlEditing[] = [];
  for (const [clientId, state] of remoteStates(awareness)) {
    const user = readUser(state, clientId);
    const current = readEditing((state as { umlEditing?: unknown } | null)?.umlEditing, metaModelId);
    if (user === undefined || current === undefined) continue;
    editing.push({ ...user, ...current });
  }
  return editing;
}

function takenColors(awareness: Awareness): string[] {
  const colors: string[] = [];
  for (const [clientId, state] of awareness.getStates()) {
    const color = (state as { user?: { color?: unknown } } | null)?.user?.color;
    if (clientId !== awareness.clientID && typeof color === 'string') {
      colors.push(color);
    }
  }
  return colors;
}

export interface UmlPresenceOptions {
  name: string;
  metaModelId: number;
  throttleMs?: number;
}

/**
 * Publishes this user's UML cursor and what they have selected or are editing in one metamodel.
 * Cursor positions are throttled like the canvas. Canvas `cursor` is left alone.
 */
export class UmlPresence {
  private pending: CursorPoint | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSent = Number.NEGATIVE_INFINITY;
  private readonly throttleMs: number;
  private readonly metaModelId: number;

  constructor(
    private readonly awareness: Awareness,
    options: UmlPresenceOptions,
  ) {
    this.throttleMs = options.throttleMs ?? CURSOR_THROTTLE_MS;
    this.metaModelId = options.metaModelId;
    const existing = awareness.getLocalState() as { user?: { name?: unknown; color?: unknown } } | null;
    if (typeof existing?.user?.name !== 'string' || typeof existing.user.color !== 'string') {
      const color =
        typeof existing?.user?.color === 'string'
          ? existing.user.color
          : pickCursorColor(takenColors(awareness), awareness.clientID);
      awareness.setLocalStateField('user', { name: options.name, color });
    }
    awareness.setLocalStateField('umlCursor', null);
    awareness.setLocalStateField('umlEditing', null);
  }

  /** The cursor is at this place of the diagram (diagram coordinates). */
  move(point: CursorPoint): void {
    if (!isCoordinate(point.x) || !isCoordinate(point.y)) return;
    this.pending = { x: point.x, y: point.y };
    const wait = this.lastSent + this.throttleMs - Date.now();
    if (wait <= 0) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), wait);
  }

  /** The cursor left the panel: the others stop seeing it at once. */
  leave(): void {
    this.cancel();
    this.awareness.setLocalStateField('umlCursor', null);
  }

  /** What this user has selected or is editing; `null` when nothing is selected. */
  setEditing(editing: Omit<UmlEditing, 'metaModelId'> | null): void {
    if (editing === null) {
      this.awareness.setLocalStateField('umlEditing', null);
      return;
    }
    if (editing.classifierId === '' || editing.field === '') return;
    const next: UmlEditing = {
      metaModelId: this.metaModelId,
      classifierId: editing.classifierId,
      field: editing.field,
      ...(editing.memberId ? { memberId: editing.memberId } : {}),
    };
    this.awareness.setLocalStateField('umlEditing', next);
  }

  /** Stops publishing and takes the UML cursor and editing mark away. */
  destroy(): void {
    this.leave();
    this.awareness.setLocalStateField('umlEditing', null);
  }

  private flush(): void {
    const point = this.pending;
    this.cancel();
    if (point === null) return;
    this.lastSent = Date.now();
    this.awareness.setLocalStateField('umlCursor', {
      metaModelId: this.metaModelId,
      x: point.x,
      y: point.y,
    });
  }

  private cancel(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.pending = null;
  }
}

export function isUmlMetaModelId(value: unknown): value is number {
  return isMetaModelId(value);
}
