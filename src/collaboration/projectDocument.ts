import * as Y from 'yjs';
import { randomUniqueSuffix } from '../utils/secureRandom';
import {
  LAYOUT,
  LAYOUT_META_MODEL_GROUPS,
  LAYOUT_META_MODELS,
  LAYOUT_REACTIONS,
  LAYOUT_VSUM_CIRCLE,
  MODELS,
  NOT_DELETED,
  RELATIONS,
  VIEWS,
  type CopyFields,
  type ModelFields,
  type Position,
  type RelationFields,
  type VsumCircle,
} from './document';
import {
  canonicalJson,
  diffProjectState,
  hasChanges,
  isSameDeletedState,
  isSameVsumCircle,
  pairKey,
  readDeletedState,
  readProjectState,
  type DeletedState,
  type ProjectChanges,
  type ProjectState,
} from './projectState';
import { readViews as readViewList, sameViews, type ViewInput, type ViewState } from './viewState';
import type { MetaModelGroup } from '../utils/metaModelGroups';
import { metaModelGroupsEqual, sanitizeMetaModelGroups } from '../utils/metaModelGroupStorage';
import { readUmlEntries, type UmlEntries } from './umlEntries';
import {
  deleteUmlClassPermanently,
  deleteUmlMemberPermanently,
  restoreUmlClass,
  restoreUmlMember,
  writeUmlChanges,
} from './umlEntryChanges';
import { UML_ORIGIN, UmlHistory, type UmlStep, type UndoHistory } from './umlHistory';
import { layoutOf, readUmlLayout, type UmlLayoutPositions } from './umlLayout';
import type { UMLModel } from '../utils/ecoreToUml';

/**
 * Origin of the changes this client makes to the document. The canvas already shows them, so they
 * aren't reported as changes of other users.
 */
export const LOCAL_ORIGIN = Symbol('canvas');

/** Origin of this client's changes that are not the user's own step, so that undo leaves them alone. */
const UNTRACKED_ORIGIN = Symbol('canvas, not undoable');

export type { UndoHistory } from './umlHistory';

/**
 * Changes of one undo step are merged as long as the step isn't closed with `stopCapturing()`.
 * Yjs merges a change into the last step if it comes less than this long after it, and a closed
 * step counts as having been changed at time 0, so this must stay far below the current time.
 */
const MERGE_UNTIL_CLOSED_MS = 1e11;

/** The part of a relation that a user changes. */
export interface RelationInput {
  sourceId: number;
  targetId: number;
  reactionFileId: number | null;
  /** The mappings; the relation keeps its own if this is left out. */
  fineGranular?: Record<string, unknown>[];
}

/**
 * A project's shared document, read and changed in the terms of the canvas.
 *
 * Changes are operations of the user (add a metamodel, move it, delete it, ...), each one a single
 * Yjs transaction with {@link LOCAL_ORIGIN}. The canvas is never written into the document as a
 * whole: a state that lacks something another user just added would delete it.
 *
 * Deleting only marks elements as deleted (`softDeleted`); the server leaves those out when it
 * writes the project back. A deleted metamodel can be restored, with the relations deleted with it,
 * or deleted for good (`permanentlyDeleted`), which the server then does.
 */
export class ProjectDocument {
  /**
   * Undoes the user's own changes only: those made with {@link LOCAL_ORIGIN}. What others or the
   * server did, and what is in the document before the user joins, isn't on its stacks, and a value
   * that another user changed since is left as it is.
   */
  private readonly undoManager: Y.UndoManager;
  /** The last change was part of a drag that is still going on, so the next one belongs to it. */
  private stepOpen = false;
  private readonly historyListeners = new Set<(history: UndoHistory) => void>();
  /** Undo histories of the open UML panels, by `sourceId`. They are separate from the canvas's. */
  private readonly umlHistories = new Map<number, Set<UmlHistory>>();

  constructor(readonly doc: Y.Doc) {
    this.undoManager = new Y.UndoManager([doc.getMap(MODELS), doc.getMap(RELATIONS), doc.getMap(LAYOUT), doc.getMap(VIEWS)], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: MERGE_UNTIL_CLOSED_MS,
    });
    const notify = () => {
      const history = this.history();
      for (const listener of this.historyListeners) {
        listener(history);
      }
    };
    this.undoManager.on('stack-item-added', notify);
    this.undoManager.on('stack-item-popped', notify);
    this.undoManager.on('stack-cleared', notify);
  }

  /** Whether there is something to undo or redo. */
  history(): UndoHistory {
    return { canUndo: this.undoManager.undoStack.length > 0, canRedo: this.undoManager.redoStack.length > 0 };
  }

  /** Calls the listener when what can be undone or redone changes. Returns a function that stops it. */
  onHistoryChange(listener: (history: UndoHistory) => void): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  /**
   * Takes back the user's last step. Others see it like any other change. Returns `false` if
   * there is nothing left to undo.
   */
  undo(): boolean {
    this.stepOpen = false;
    return this.undoManager.undo() !== null;
  }

  /** Brings back the step that was undone last; `false` if there is none. */
  redo(): boolean {
    this.stepOpen = false;
    return this.undoManager.redo() !== null;
  }

  /**
   * Whether the server has filled the document. Its maps for the layout are created then, never by
   * a client: two clients creating them at the same time would lose the positions of one of them.
   */
  isLoaded(): boolean {
    const layout = this.doc.getMap(LAYOUT);
    return layout.get(LAYOUT_META_MODELS) instanceof Y.Map && layout.get(LAYOUT_REACTIONS) instanceof Y.Map;
  }

  read(): ProjectState {
    return readProjectState(this.doc);
  }

  /** What is deleted but can be restored. */
  readDeleted(): DeletedState {
    return readDeletedState(this.doc);
  }

  /**
   * Calls the listener when what is deleted changes, whoever changed it (also this user, and the
   * server when it removes a metamodel deleted for good). Returns what is deleted at this moment and
   * a function that stops listening.
   */
  onDeletedChange(listener: (deleted: DeletedState) => void): { deleted: DeletedState; stop: () => void } {
    let previous = this.readDeleted();
    const onUpdate = () => {
      const next = this.readDeleted();
      if (!isSameDeletedState(previous, next)) {
        previous = next;
        listener(next);
      }
    };
    this.doc.on('update', onUpdate);
    return { deleted: previous, stop: () => this.doc.off('update', onUpdate) };
  }

  addModel(model: { sourceId: number; name: string; position: Position }): void {
    this.write('add a metamodel', () => {
      const models = this.doc.getMap(MODELS);
      const key = String(model.sourceId);
      const existing = models.get(key);
      if (existing instanceof Y.Map) {
        // Deleted before: it comes back, with the name and position it is added with now, and with
        // its relations, as if it was restored.
        setIfChanged(existing, 'name', model.name);
        if (isDeletedModel(existing)) {
          this.reviveModel(existing, model.sourceId);
        }
      } else {
        // Without the copy's IDs: only the server writes them, once the backend made the copy.
        models.set(key, element<Omit<ModelFields, keyof CopyFields>>({ name: model.name, ...NOT_DELETED }));
      }
      this.setPosition(key, model.position);
    });
  }

  /** Deletes a metamodel, and with it its relations, which remember that this is why. */
  removeModel(sourceId: number): void {
    this.removeModels([sourceId]);
  }

  /**
   * Deletes metamodels, and with them their relations, which remember that this is why. It is one
   * step for undo, however many metamodels there are.
   */
  removeModels(sourceIds: number[]): void {
    this.write('delete metamodels', () => {
      for (const sourceId of sourceIds) {
        this.softDeleteModel(sourceId);
      }
    });
  }

  private softDeleteModel(sourceId: number): void {
    const key = String(sourceId);
    const existing = this.doc.getMap(MODELS).get(key);
    if (!(existing instanceof Y.Map) || existing.get('softDeleted') === true) {
      return;
    }
    existing.set('softDeleted', true);
    existing.set('softDeletedVia', null);
    for (const [, relation] of this.relationElements()) {
      const isTouched = relation.get('sourceId') === sourceId || relation.get('targetId') === sourceId;
      if (isTouched && relation.get('softDeleted') !== true) {
        relation.set('softDeleted', true);
        relation.set('softDeletedVia', key);
      }
    }
  }

  /**
   * Brings back a deleted metamodel, in one step for undo, together with the relations that were
   * deleted together with a metamodel and whose other metamodel is live: those deleted with this one,
   * and those deleted with another one that was restored before. So two metamodels deleted together
   * can be restored in either order. A relation that was deleted itself stays deleted.
   */
  restoreModel(sourceId: number): void {
    this.write('restore a metamodel', () => {
      const existing = this.doc.getMap(MODELS).get(String(sourceId));
      if (existing instanceof Y.Map && isDeletedModel(existing)) {
        this.reviveModel(existing, sourceId);
      }
    });
  }

  /**
   * Deletes a deleted metamodel for good: the server deletes it in the backend, with its copy and
   * its relations, and then removes it from the document. A metamodel that isn't deleted is left
   * as it is.
   */
  deleteModelPermanently(sourceId: number): void {
    this.write('delete a metamodel permanently', () => {
      const existing = this.doc.getMap(MODELS).get(String(sourceId));
      if (existing instanceof Y.Map && existing.get('softDeleted') === true) {
        setIfChanged(existing, 'permanentlyDeleted', true);
      }
    });
  }

  /** Makes a deleted metamodel live again, with its relations (see {@link restoreModel}). */
  private reviveModel(existing: Y.Map<unknown>, sourceId: number): void {
    setIfChanged(existing, 'softDeleted', false);
    setIfChanged(existing, 'softDeletedVia', null);
    if (existing.has('permanentlyDeleted')) {
      existing.delete('permanentlyDeleted');
    }
    const models = this.doc.getMap(MODELS);
    const isLive = (id: unknown): boolean => {
      const model = typeof id === 'number' ? models.get(String(id)) : undefined;
      return model instanceof Y.Map && !isDeletedModel(model);
    };
    for (const [, relation] of this.relationElements()) {
      const sourceOfRelation = relation.get('sourceId');
      const targetOfRelation = relation.get('targetId');
      const other = sourceOfRelation === sourceId ? targetOfRelation : sourceOfRelation;
      const isTouched = sourceOfRelation === sourceId || targetOfRelation === sourceId;
      const deletedWithMetaModel = relation.get('softDeleted') === true && typeof relation.get('softDeletedVia') === 'string';
      if (isTouched && deletedWithMetaModel && isLive(other)) {
        relation.set('softDeleted', false);
        relation.set('softDeletedVia', null);
      }
    }
  }

  renameModel(sourceId: number, name: string): void {
    this.write('rename a metamodel', () => {
      const existing = this.doc.getMap(MODELS).get(String(sourceId));
      if (existing instanceof Y.Map) {
        setIfChanged(existing, 'name', name);
      }
    });
  }

  /**
   * Moves metamodels; only positions that differ are written. While `dragging`, the moves are
   * written as the box moves, and the move that follows them, when the box is let go, is part of
   * the same undo step.
   */
  moveModels(positions: ReadonlyMap<number, Position>, { dragging = false }: { dragging?: boolean } = {}): void {
    this.write(
      'move metamodels',
      () => {
        for (const [sourceId, position] of positions) {
          this.setPosition(String(sourceId), position);
        }
      },
      { joinsStep: this.stepOpen, keepsStepOpen: dragging },
    );
  }

  /**
   * Sets the reaction file and mappings of the relation between two metamodels, adding the relation
   * if there is none. A relation that was deleted isn't brought back: the pair gets a new one.
   */
  upsertRelation(input: RelationInput): void {
    this.write('change a relation', () => {
      const existing = this.liveRelation(input.sourceId, input.targetId);
      if (existing === undefined) {
        this.doc.getMap(RELATIONS).set(
          randomUniqueSuffix(),
          element<RelationFields>({
            backendId: null,
            sourceId: input.sourceId,
            targetId: input.targetId,
            reactionFileId: input.reactionFileId,
            fineGranular: input.fineGranular ?? [],
            ...NOT_DELETED,
          }),
        );
        return;
      }
      setIfChanged(existing, 'reactionFileId', input.reactionFileId);
      if (input.fineGranular !== undefined && canonicalJson(existing.get('fineGranular')) !== canonicalJson(input.fineGranular)) {
        existing.set('fineGranular', input.fineGranular);
      }
    });
  }

  /** The views the document shows. Soft-deleted ones are left out. */
  readViews(): ViewState[] {
    return readViewList(this.doc);
  }

  /**
   * Calls the listener when the views change, whoever changed them (also this user, and the server
   * when it fills in a backend ID). Returns a function that stops listening.
   */
  onViewsChange(listener: (views: ViewState[]) => void): () => void {
    let previous = readViewList(this.doc);
    const onUpdate = () => {
      const next = readViewList(this.doc);
      if (!sameViews(previous, next)) {
        previous = next;
        listener(next);
      }
    };
    this.doc.on('update', onUpdate);
    return () => this.doc.off('update', onUpdate);
  }

  /**
   * Adds a view. The NeoJoin file already exists; the server creates the view in the backend and
   * fills in its ID. Returns the view's key, or `null` if the project isn't loaded yet.
   */
  addView(input: ViewInput): string | null {
    const key = randomUniqueSuffix();
    this.write('add a view', () => {
      const view = new Y.Map<unknown>();
      this.doc.getMap(VIEWS).set(key, view);
      view.set('backendId', null);
      view.set('name', input.name);
      view.set('description', new Y.Text(input.description ?? ''));
      view.set('fileStorageId', input.fileStorageId);
      view.set('metaModelIds', [...input.metaModelIds]);
      view.set('softDeleted', NOT_DELETED.softDeleted);
      view.set('softDeletedVia', NOT_DELETED.softDeletedVia);
    });
    return this.doc.getMap(VIEWS).get(key) instanceof Y.Map ? key : null;
  }

  /** Deletes a view. The server leaves it out of the next writeback, so the backend deletes it. */
  removeView(key: string): void {
    this.write('delete a view', () => {
      const existing = this.doc.getMap(VIEWS).get(key);
      if (existing instanceof Y.Map && existing.get('softDeleted') !== true) {
        existing.set('softDeleted', true);
        existing.set('softDeletedVia', null);
      }
    });
  }

  /** Deletes the relation between two metamodels. */
  removeRelation(sourceId: number, targetId: number): void {
    this.write('delete a relation', () => {
      for (const [, relation] of this.relationElements()) {
        const isPair = relation.get('sourceId') === sourceId && relation.get('targetId') === targetId;
        if (isPair && relation.get('softDeleted') !== true) {
          relation.set('softDeleted', true);
          relation.set('softDeletedVia', null);
        }
      }
    });
  }

  /**
   * A metamodel's entries as the UML panel shows them; `undefined` while the document has none for
   * it, e.g. right after it was added.
   */
  readUmlModel(sourceId: number): UmlEntries | undefined {
    return readUmlEntries(this.doc, sourceId);
  }

  /**
   * Starts an undo history of the user's own changes in a metamodel's UML diagram, for as long as
   * its panel is open; {@link closeUmlHistory} ends it.
   */
  openUmlHistory(sourceId: number, onChange: (history: UndoHistory) => void): UmlHistory {
    const history = new UmlHistory(this.doc, sourceId, onChange);
    const open = this.umlHistories.get(sourceId) ?? new Set();
    this.umlHistories.set(sourceId, open.add(history));
    return history;
  }

  closeUmlHistory(sourceId: number, history: UmlHistory): void {
    history.destroy();
    this.umlHistories.get(sourceId)?.delete(history);
  }

  /**
   * Writes what the user changed in a metamodel's UML diagram: what differs between `before`, what
   * the panel showed when it last matched the document, and `after`, what it shows now (see
   * {@link writeUmlChanges}). One transaction, together with the positions of new classes, and one
   * step for the panel's undo unless it continues `step`. Nothing is written if the metamodel isn't
   * editable.
   */
  changeUmlModel(sourceId: number, before: UMLModel, after: UMLModel, step?: UmlStep): void {
    this.writeUml('change a metamodel', sourceId, () => {
      writeUmlChanges(this.doc, sourceId, before, after);
      const known = new Set(before.classes.map(cls => cls.id));
      const added = after.classes.filter(cls => !known.has(cls.id));
      if (added.length > 0 && layoutOf(this.doc, sourceId) !== undefined) {
        this.writeUmlPositions(sourceId, new Map(added.map(cls => [cls.id, { x: cls.x, y: cls.y }])), true);
      }
    }, step);
  }

  /** Restores a deleted class and the members that were deleted with it. */
  restoreUmlClass(sourceId: number, classId: string): void {
    this.writeUml('restore a class', sourceId, () => restoreUmlClass(this.doc, sourceId, classId));
  }

  /** Restores a deleted attribute, reference or operation while its class is not deleted. */
  restoreUmlMember(sourceId: number, classId: string, memberId: string): void {
    this.writeUml('restore a member', sourceId, () => restoreUmlMember(this.doc, sourceId, classId, memberId));
  }

  /** Removes a deleted class and its members from the document. Undo doesn't bring them back. */
  deleteUmlClassPermanently(sourceId: number, classId: string): void {
    this.write('delete a class permanently', () => deleteUmlClassPermanently(this.doc, sourceId, classId), { undoable: false });
  }

  /** Removes a deleted attribute, reference or operation from the document. Undo doesn't bring it back. */
  deleteUmlMemberPermanently(sourceId: number, classId: string, memberId: string): void {
    this.write(
      'delete a member permanently',
      () => deleteUmlMemberPermanently(this.doc, sourceId, classId, memberId),
      { undoable: false },
    );
  }

  /** A metamodel's class positions in the UML diagram, by classifier ID. */
  readUmlLayout(sourceId: number): UmlLayoutPositions {
    return readUmlLayout(this.doc, sourceId);
  }

  /**
   * Moves classes in a metamodel's UML diagram; only positions that differ are written. Nothing is
   * written while the server hasn't loaded the metamodel's layout. One step for the panel's undo,
   * unless it continues `step`.
   */
  moveUmlClasses(sourceId: number, positions: ReadonlyMap<string, Position>, step?: UmlStep): void {
    this.writeUml('move classes', sourceId, () => this.writeUmlPositions(sourceId, positions, false), step);
  }

  /**
   * Stores positions of classes that have none yet, e.g. after the first automatic layout. Classes
   * that already have a position keep it, so a layout another user stored meanwhile isn't replaced.
   * It is not a step of the user, so no undo takes it back. Returns whether anything was written.
   */
  seedUmlLayout(sourceId: number, positions: ReadonlyMap<string, Position>): boolean {
    let written = false;
    this.write(
      'store class positions',
      () => {
        written = this.writeUmlPositions(sourceId, positions, true);
      },
      { undoable: false },
    );
    return written;
  }

  /**
   * Writes class positions into the metamodel's layout. With `onlyMissing`, a class that already
   * has a position is left as it is. Returns whether anything was written.
   */
  private writeUmlPositions(
    sourceId: number,
    positions: ReadonlyMap<string, Position>,
    onlyMissing: boolean,
  ): boolean {
    const layout = layoutOf(this.doc, sourceId);
    if (layout === undefined) {
      console.warn(`Not able to move classes: the metamodel's layout is not in the shared document yet.`);
      return false;
    }
    let written = false;
    for (const [classId, position] of positions) {
      if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
      const current = layout.get(classId) as Position | undefined;
      if (onlyMissing && current !== undefined && Number.isFinite(current.x) && Number.isFinite(current.y)) {
        continue;
      }
      if (current?.x !== position.x || current?.y !== position.y) {
        layout.set(classId, { x: position.x, y: position.y });
        written = true;
      }
    }
    return written;
  }

  /** Sets entries of the reaction layout; an entry given as `undefined` is removed. */
  setReactionLayout(entries: Record<string, unknown>): void {
    this.write('change the reaction layout', () => {
      const reactions = this.doc.getMap(LAYOUT).get(LAYOUT_REACTIONS) as Y.Map<unknown>;
      for (const [key, value] of Object.entries(entries)) {
        if (value === undefined) {
          reactions.delete(key);
        } else if (canonicalJson(reactions.get(key)) !== canonicalJson(value)) {
          reactions.set(key, value);
        }
      }
    });
  }

  /** Sets the shared VSUM circle; only written if it differs. */
  setVsumCircle(circle: VsumCircle): void {
    this.write('change the VSUM circle', () => this.writeVsumCircle(circle));
  }

  /**
   * Gives the document a VSUM circle if it has none, e.g. for a project from before the circle was
   * shared. It is not a step of the user, so undo doesn't take it back. Returns whether it was written.
   */
  seedVsumCircle(circle: VsumCircle): boolean {
    let written = false;
    this.write(
      'seed the VSUM circle',
      () => {
        if (readProjectState(this.doc).vsumCircle === null) {
          this.writeVsumCircle(circle);
          written = true;
        }
      },
      { undoable: false },
    );
    return written;
  }

  /**
   * Sets the shared meta model groups; only written if they differ. Grouping is how the canvas is
   * looked at, not a change of the project, so undo doesn't take it back.
   */
  setMetaModelGroups(groups: MetaModelGroup[]): void {
    this.write('change the meta model groups', () => this.writeMetaModelGroups(groups), { undoable: false });
  }

  /**
   * Reports what other users (and the server) change, as what differs from before, together with
   * the whole state it leads to. The user's own changes aren't reported. Returns the state at this
   * moment, which the first changes are relative to, and a function that stops listening.
   */
  onRemoteChange(
    listener: (changes: ProjectChanges, state: ProjectState) => void,
  ): { state: ProjectState; stop: () => void } {
    let previous = this.read();
    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      const next = this.read();
      const changes = diffProjectState(previous, next);
      previous = next;
      if (origin !== LOCAL_ORIGIN && origin !== UNTRACKED_ORIGIN && origin !== UML_ORIGIN && hasChanges(changes)) {
        listener(changes, next);
      }
    };
    this.doc.on('update', onUpdate);
    return { state: previous, stop: () => this.doc.off('update', onUpdate) };
  }

  /**
   * Runs a change as one transaction, unless the document isn't loaded yet. It is a step of its own
   * for undo, unless it continues the drag before it (`joinsStep`).
   */
  private write(
    what: string,
    change: () => void,
    {
      joinsStep = false,
      keepsStepOpen = false,
      undoable = true,
      origin = undoable ? LOCAL_ORIGIN : UNTRACKED_ORIGIN,
    }: { joinsStep?: boolean; keepsStepOpen?: boolean; undoable?: boolean; origin?: symbol } = {},
  ): void {
    if (!this.isLoaded()) {
      console.warn(`Not able to ${what}: the project is not loaded into the shared document yet.`);
      return;
    }
    if (!joinsStep) {
      this.undoManager.stopCapturing();
    }
    this.doc.transact(change, origin);
    this.stepOpen = keepsStepOpen;
  }

  /** Runs a user's change of a UML diagram: a step for the undo of its panel, not of the canvas. */
  private writeUml(what: string, sourceId: number, change: () => void, step?: UmlStep): void {
    for (const history of this.umlHistories.get(sourceId) ?? []) {
      history.beginChange(step);
    }
    this.write(what, change, { origin: UML_ORIGIN });
  }

  private setPosition(key: string, position: Position): void {
    const positions = this.doc.getMap(LAYOUT).get(LAYOUT_META_MODELS) as Y.Map<unknown>;
    const current = positions.get(key) as Position | undefined;
    if (current?.x !== position.x || current?.y !== position.y) {
      positions.set(key, { x: position.x, y: position.y });
    }
  }

  private writeMetaModelGroups(groups: MetaModelGroup[]): void {
    const current = readProjectState(this.doc).metaModelGroups;
    if (current === undefined || !metaModelGroupsEqual(current, groups)) {
      this.doc.getMap(LAYOUT).set(LAYOUT_META_MODEL_GROUPS, sanitizeMetaModelGroups(groups));
    }
  }

  private writeVsumCircle(circle: VsumCircle): void {
    if (!isSameVsumCircle(readProjectState(this.doc).vsumCircle, circle)) {
      this.doc.getMap(LAYOUT).set(LAYOUT_VSUM_CIRCLE, { cx: circle.cx, cy: circle.cy, r: circle.r });
    }
  }

  private relationElements(): [string, Y.Map<unknown>][] {
    return [...this.doc.getMap(RELATIONS).entries()].filter(
      (entry): entry is [string, Y.Map<unknown>] => entry[1] instanceof Y.Map,
    );
  }

  /** The element of the relation the document shows for a pair: the one the canvas shows. */
  private liveRelation(sourceId: number, targetId: number): Y.Map<unknown> | undefined {
    const key = readProjectState(this.doc).relations.get(pairKey(sourceId, targetId))?.key;
    return key === undefined ? undefined : this.relationElements().find(([k]) => k === key)?.[1];
  }
}

/** Whether a metamodel element is deleted: soft-deleted, or to be deleted for good. */
function isDeletedModel(model: Y.Map<unknown>): boolean {
  return model.get('softDeleted') === true || model.get('permanentlyDeleted') === true;
}

function element<T>(fields: T): Y.Map<unknown> {
  return new Y.Map<unknown>(Object.entries(fields as Record<string, unknown>));
}

function setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (map.get(key) !== value) {
    map.set(key, value);
  }
}
