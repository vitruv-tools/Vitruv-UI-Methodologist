import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CanvasSync, SEED_CONFIRM_MS, type CanvasPort } from '../../collaboration/canvasSync';
import { LAYOUT, LAYOUT_META_MODEL_GROUPS, LAYOUT_VSUM_CIRCLE, type VsumCircle } from '../../collaboration/document';
import type { MetaModelGroup } from '../../utils/metaModelGroups';
import { ProjectDocument } from '../../collaboration/projectDocument';
import { pairKey, type DeletedState, type ProjectChanges, type ProjectState } from '../../collaboration/projectState';
import { buildDocument, copyOf, saveCopy, sync } from './testDocuments';

const LOW_CODE = { id: 5, sourceId: 'a', targetId: 'b', lowCodeReactionRequestBase: { name: 'x' } };

/** An in-memory canvas: it applies what it is told, and the "user" changes it directly. */
class FakeCanvas implements CanvasPort {
  state: ProjectState = { models: new Map(), relations: new Map(), reactionLayout: {}, vsumCircle: null };
  applied: ProjectChanges[] = [];
  /** The VSUM circles it was told to show, and whether each was confirmed. */
  circles: [VsumCircle, boolean][] = [];
  /** Resolves a pending {@link apply} when called, if {@link hold} was used. */
  private release: (() => void) | undefined;
  private held: Promise<void> | undefined;

  read(): ProjectState {
    return structuredClone(this.state);
  }

  async apply(changes: ProjectChanges): Promise<void> {
    await this.held;
    this.applied.push(changes);
    this.events.push('apply');
    // Like the real canvas, it doesn't know the project's copy of a metamodel.
    for (const { copy: _copy, ...model } of changes.addedModels) this.state.models.set(model.sourceId, model);
    for (const id of changes.removedModels) this.state.models.delete(id);
    for (const { sourceId, name } of changes.renamedModels) this.state.models.get(sourceId)!.name = name;
    for (const { sourceId, position } of changes.movedModels) this.state.models.get(sourceId)!.position = position;
    for (const relation of changes.upsertedRelations) {
      // Like the real canvas: a relation needs the boxes of both metamodels.
      if (this.state.models.has(relation.sourceId) && this.state.models.has(relation.targetId)) {
        this.state.relations.set(pairKey(relation.sourceId, relation.targetId), { ...relation });
      }
    }
    for (const { sourceId, targetId } of changes.removedRelations) this.state.relations.delete(pairKey(sourceId, targetId));
    if (changes.reactionLayout) this.state.reactionLayout = changes.reactionLayout;
    if (changes.vsumCircle) this.circles.push([changes.vsumCircle, true]);
    if (changes.metaModelGroups) this.groups.push(changes.metaModelGroups);
  }

  /** The meta model groups it was told to show. */
  groups: MetaModelGroup[][] = [];

  showVsumCircle(circle: VsumCircle, confirmed: boolean): void {
    this.circles.push([circle, confirmed]);
  }

  /** What it was told to show as deleted, each time, as `models | relations`; and every call in order with the applies. */
  deleted: DeletedState[] = [];
  events: string[] = [];
  showDeleted(deleted: DeletedState): void {
    this.deleted.push(deleted);
    this.events.push('deleted');
  }

  /** What it shows as deleted now. */
  shownDeleted(): { models: number[]; relations: string[] } {
    const last = this.deleted.at(-1);
    return { models: [...(last?.models.keys() ?? [])], relations: [...(last?.relations.keys() ?? [])] };
  }

  /** Makes the next applies wait until {@link unhold}. */
  hold(): void {
    this.held = new Promise((resolve) => (this.release = resolve));
  }

  unhold(): void {
    this.release?.();
    this.held = undefined;
  }

  // What the user does:
  addModel(sourceId: number, name: string, x = 0, y = 0): void {
    this.state.models.set(sourceId, { sourceId, name, position: { x, y } });
  }
  addRelation(sourceId: number, targetId: number, reactionFileId: number | null = null, fineGranular: Record<string, unknown>[] = []): void {
    this.state.relations.set(pairKey(sourceId, targetId), { key: '', sourceId, targetId, reactionFileId, fineGranular });
  }
}

/** A project with models 1-3 and a relation 1->2, as the server loads it. */
function serverDocument() {
  return buildDocument({
    models: [{ id: 1, name: 'Car', x: 0, y: 0 }, { id: 2, name: 'Brake', x: 100, y: 0 }, { id: 3, name: 'Wheel', x: 200, y: 0 }],
    relations: [{ backendId: 7, sourceId: 1, targetId: 2, reactionFileId: 30 }],
  });
}

/**
 * A client: its own copy of the project, as synced from the server, with a canvas. Clients of one
 * project sync from the same server document, so that their changes can be merged.
 */
function client(server: Y.Doc = serverDocument(), canvas = new FakeCanvas()) {
  const doc = new Y.Doc();
  sync(server, doc, 'server');
  const project = new ProjectDocument(doc);
  const canvasSync = new CanvasSync(project, canvas);
  return { doc, project, canvas, canvasSync };
}

const stopAll: (() => void)[] = [];
afterEach(() => stopAll.splice(0).forEach((stop) => stop()));
async function started(c = client()) {
  await c.canvasSync.start();
  stopAll.push(() => c.canvasSync.stop());
  return c;
}
const modelNames = (project: ProjectDocument) => [...project.read().models.values()].map((m) => `${m.sourceId}:${m.name}`);
const updatesOf = (doc: Y.Doc) => {
  const updates: unknown[] = [];
  doc.on('update', (_u: Uint8Array, origin: unknown) => updates.push(origin));
  return updates;
};

describe('starting', () => {
  it('brings the canvas in line with the project, whatever the canvas had', async () => {
    const c = client();
    c.canvas.addModel(1, 'Car', 0, 0);
    c.canvas.addModel(9, 'Only in the canvas');
    c.canvas.addRelation(1, 9);

    await started(c);

    expect([...c.canvas.state.models.keys()]).toEqual([1, 2, 3]);
    expect([...c.canvas.state.relations.keys()]).toEqual([pairKey(1, 2)]);
  });

  it('never changes the project, not even for an empty canvas', async () => {
    const c = client();
    const updates = updatesOf(c.doc);

    await started(c);

    expect(updates).toEqual([]);
    expect(modelNames(c.project)).toEqual(['1:Car', '2:Brake', '3:Wheel']);
  });

  it('is not done before the canvas has applied the project', async () => {
    const c = client();
    c.canvas.hold();
    let done = false;

    const starting = c.canvasSync.start().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    c.canvas.unhold();
    await starting;

    expect(c.canvas.state.models.size).toBe(3);
  });

  it('refuses a project that is not loaded, since it would take the canvas away', async () => {
    const c = client(new Y.Doc());
    c.canvas.addModel(1, 'Car');

    await expect(c.canvasSync.start()).rejects.toThrow(/not loaded/);

    expect(c.canvas.state.models.size).toBe(1);
  });
});

describe('changes of other users', () => {
  it('are applied to the canvas', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = client(server);

    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    theirs.project.renameModel(1, 'Vehicle');
    saveCopy(theirs.doc, 4);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(4)).toEqual({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    expect(mine.canvas.state.models.get(1)?.name).toBe('Vehicle');
  });

  it('are not written back into the project, however the canvas shows them', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const updates = updatesOf(mine.doc);
    const theirs = client(server);

    theirs.project.moveModels(new Map([[1, { x: 50, y: 50 }]]));
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();
    mine.canvasSync.pushLocalChanges();

    expect(updates).toEqual(['remote']); // only their update arrived
  });

  it('are applied one after the other, in the order they came', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = client(server);
    mine.canvas.hold();

    theirs.project.renameModel(1, 'First');
    sync(theirs.doc, mine.doc);
    theirs.project.renameModel(1, 'Second');
    sync(theirs.doc, mine.doc);
    mine.canvas.unhold();
    await mine.canvasSync.whenIdle();

    // The first apply is the one that showed the project when it started.
    expect(mine.canvas.applied.slice(1).map((c) => c.renamedModels[0]?.name)).toEqual(['First', 'Second']);
    expect(mine.canvas.state.models.get(1)?.name).toBe('Second');
  });

  it('are not applied after stopping', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = client(server);
    mine.canvasSync.stop();

    theirs.project.renameModel(1, 'Vehicle');
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(1)?.name).toBe('Car');
  });
});

describe('metamodels other users add', () => {
  /** Mine and theirs, on one project. */
  async function twoUsers() {
    const server = serverDocument();
    const mine = await started(client(server));
    return { server, mine, theirs: client(server) };
  }
  const added = (canvas: FakeCanvas, sourceId: number) =>
    canvas.applied.filter((changes) => changes.addedModels.some((model) => model.sourceId === sourceId)).length;

  it('wait until the server saved them, then show where they are, as they are named, with their relations', async () => {
    const { mine, theirs } = await twoUsers();

    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    theirs.project.upsertRelation({ sourceId: 1, targetId: 4, reactionFileId: 31 });
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();
    expect(mine.canvas.state.models.has(4)).toBe(false);

    theirs.project.moveModels(new Map([[4, { x: 60, y: 60 }]]));
    theirs.project.renameModel(4, 'Seat');
    sync(theirs.doc, mine.doc);
    saveCopy(theirs.doc, 4);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(4)).toEqual({ sourceId: 4, name: 'Seat', position: { x: 60, y: 60 } });
    expect(mine.canvas.state.relations.get(pairKey(1, 4))?.reactionFileId).toBe(31);
    // The canvas is told the copy, whose ecore file it loads.
    expect(mine.canvas.applied.at(-1)?.addedModels).toEqual([expect.objectContaining({ sourceId: 4, copy: copyOf(4) })]);
  });

  it('show right away if the project has their copy already', async () => {
    const { mine, theirs } = await twoUsers();

    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    saveCopy(theirs.doc, 4);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.has(4)).toBe(true);
  });

  it('never show if they are deleted before the server saved them', async () => {
    const { mine, theirs } = await twoUsers();
    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    theirs.project.removeModel(4);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.has(4)).toBe(false);
    expect(added(mine.canvas, 4)).toBe(0);
  });

  it('show also for a user who opened the project before the server saved them', async () => {
    const server = serverDocument();
    const theirs = client(server);
    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    sync(theirs.doc, server);
    const mine = await started(client(server));
    expect(mine.canvas.state.models.has(4)).toBe(false);

    saveCopy(server, 4);
    sync(server, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.has(4)).toBe(true);
  });

  it('show once: a later copy of a metamodel the canvas shows changes nothing', async () => {
    const { mine, theirs } = await twoUsers();
    theirs.project.addModel({ sourceId: 4, name: 'Tire', position: { x: 5, y: 5 } });
    saveCopy(theirs.doc, 4);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    saveCopy(theirs.doc, 4, { ...copyOf(4), ecoreFileId: 999 });
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(added(mine.canvas, 4)).toBe(1);
  });
});

describe('changes of the user', () => {
  it('are written into the project: new metamodels, renames and moves', async () => {
    const mine = await started();

    mine.canvas.addModel(4, 'Tire', 9, 9);
    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvas.state.models.get(2)!.position = { x: 150, y: 20 };
    mine.canvasSync.pushLocalChanges();

    expect(mine.project.read().models.get(4)).toEqual({ sourceId: 4, name: 'Tire', position: { x: 9, y: 9 } });
    expect(mine.project.read().models.get(1)?.name).toBe('Vehicle');
    expect(mine.project.read().models.get(2)?.position).toEqual({ x: 150, y: 20 });
  });

  it('reach other users', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));

    mine.canvas.addModel(4, 'Tire');
    mine.canvasSync.pushLocalChanges();
    saveCopy(mine.doc, 4); // The server saved the new metamodel.
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();

    expect(theirs.canvas.state.models.has(4)).toBe(true);
  });

  it('are written into the project once: pushing again changes nothing', async () => {
    const mine = await started();
    mine.canvas.addModel(4, 'Tire');
    mine.canvasSync.pushLocalChanges();
    const updates = updatesOf(mine.doc);

    mine.canvasSync.pushLocalChanges();
    mine.canvasSync.pushLocalChanges();

    expect(updates).toEqual([]);
  });

  it('add a relation, and change its reaction file, without touching its mappings', async () => {
    const mine = await started();
    mine.project.upsertRelation({ sourceId: 1, targetId: 2, reactionFileId: 30, fineGranular: [LOW_CODE] });
    await mine.canvasSync.whenIdle();

    mine.canvas.addRelation(2, 3, 40);
    mine.canvas.state.relations.set(pairKey(1, 2), { key: '', sourceId: 1, targetId: 2, reactionFileId: 31, fineGranular: [] });
    mine.canvasSync.pushLocalChanges();

    expect(mine.project.read().relations.get(pairKey(2, 3))?.reactionFileId).toBe(40);
    expect(mine.project.read().relations.get(pairKey(1, 2))).toMatchObject({ reactionFileId: 31, fineGranular: [LOW_CODE] });
  });

  it('write the mappings only when that is asked for, e.g. when the Low Code editor saved', async () => {
    const mine = await started();
    mine.canvas.state.relations.set(pairKey(1, 2), { key: '', sourceId: 1, targetId: 2, reactionFileId: 30, fineGranular: [LOW_CODE] });

    mine.canvasSync.pushLocalChanges();
    expect(mine.project.read().relations.get(pairKey(1, 2))?.fineGranular).toEqual([]);
    mine.canvasSync.pushMappings();

    expect(mine.project.read().relations.get(pairKey(1, 2))?.fineGranular).toEqual([LOW_CODE]);
  });

  it('do not include a metamodel that is being dragged', async () => {
    const mine = await started();

    mine.canvas.state.models.get(1)!.position = null; // the canvas can't say where it is yet
    mine.canvasSync.pushLocalChanges();

    expect(mine.project.read().models.get(1)?.position).toEqual({ x: 0, y: 0 });
  });

  it('are not written while the canvas still shows changes of others, so a newer value is not overwritten', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = client(server);
    mine.canvas.hold();
    theirs.project.renameModel(1, 'Newer name');
    sync(theirs.doc, mine.doc); // arrives, but the canvas has not applied it yet
    mine.canvas.state.models.get(3)!.name = 'My rename';

    mine.canvasSync.pushLocalChanges();
    expect(mine.project.read().models.get(3)?.name).toBe('Wheel'); // waits
    mine.canvas.unhold();
    await mine.canvasSync.whenIdle();

    expect(mine.project.read().models.get(3)?.name).toBe('My rename');
    expect(mine.project.read().models.get(1)?.name).toBe('Newer name');
  });
});

describe('deleting', () => {
  it('a metamodel is explicit: it is marked as deleted, with its relations', async () => {
    const mine = await started();

    mine.canvasSync.removeModel(2);

    expect(mine.project.read().models.has(2)).toBe(false);
    expect(mine.project.read().relations.size).toBe(0);
  });

  it('several metamodels go in one step, which one undo brings back', async () => {
    const mine = await started();

    mine.canvasSync.removeModels([1, 3]);
    // The canvas removes their boxes, as the real one does.
    mine.canvas.state.models.delete(1);
    mine.canvas.state.models.delete(3);
    mine.canvas.state.relations.clear();
    expect([...mine.project.read().models.keys()]).toEqual([2]);

    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();
    expect([...mine.project.read().models.keys()]).toEqual([1, 2, 3]);
    expect([...mine.canvas.state.models.keys()].sort()).toEqual([1, 2, 3]);
    expect(mine.canvasSync.history().canUndo).toBe(false);
  });

  it('a relation is explicit', async () => {
    const mine = await started();

    mine.canvasSync.removeRelation(1, 2);

    expect(mine.project.read().relations.size).toBe(0);
    expect(mine.project.read().models.size).toBe(3);
  });

  it('reaches other users', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));

    mine.canvasSync.removeModel(3);
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();

    expect(theirs.canvas.state.models.has(3)).toBe(false);
  });

  it('is not what a canvas that lost its content means: clearing it, e.g. when another project is loaded, deletes nothing', async () => {
    const mine = await started();

    mine.canvas.state = { models: new Map(), relations: new Map(), reactionLayout: {} };
    mine.canvasSync.pushLocalChanges();
    mine.canvasSync.pushMappings();

    expect(modelNames(mine.project)).toEqual(['1:Car', '2:Brake', '3:Wheel']);
    expect(mine.project.read().relations.size).toBe(1);
  });

  it('a metamodel that was deleted can be added again', async () => {
    const mine = await started();
    mine.canvasSync.removeModel(3);

    mine.canvas.addModel(3, 'Wheel', 1, 1);
    mine.canvasSync.pushLocalChanges();

    // It keeps the copy the backend still has, since the deletion wasn't written back.
    expect(mine.project.read().models.get(3)).toEqual({ sourceId: 3, name: 'Wheel', position: { x: 1, y: 1 }, copy: copyOf(3) });
  });
});

describe('without a project that is ready', () => {
  it('writes nothing before it has started, and nothing afterwards', async () => {
    const c = client();
    const updates = updatesOf(c.doc);
    c.canvas.addModel(4, 'Tire');

    c.canvasSync.pushLocalChanges();
    c.canvasSync.removeModel(1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    c.canvasSync.stop();
    c.canvasSync.pushLocalChanges();
    warn.mockRestore();

    expect(updates).toEqual([]);
  });
});

describe('undoing', () => {
  it('shows a taken-back rename on the canvas', async () => {
    const mine = await started();
    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvasSync.pushLocalChanges();

    expect(mine.canvasSync.undo()).toBe(true);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(1)?.name).toBe('Car');
    expect(mine.project.read().models.get(1)?.name).toBe('Car');
  });

  it('brings a deleted metamodel and its relation back onto the canvas', async () => {
    const mine = await started();
    mine.canvasSync.removeModel(1);
    mine.canvas.state.models.delete(1);
    mine.canvas.state.relations.clear();

    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(1)).toEqual({ sourceId: 1, name: 'Car', position: { x: 0, y: 0 } });
    expect(mine.canvas.state.relations.has(pairKey(1, 2))).toBe(true);
  });

  it('writes what was taken back into the project only once: the next push does not undo the undo', async () => {
    const mine = await started();
    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvasSync.pushLocalChanges();
    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();

    mine.canvasSync.pushLocalChanges();

    expect(mine.project.read().models.get(1)?.name).toBe('Car');
    expect(mine.canvas.state.models.get(1)?.name).toBe('Car');
  });

  it('first writes what the user changed on the canvas a moment ago, so that this is what is taken back', async () => {
    const mine = await started();
    mine.canvas.state.models.get(1)!.name = 'Vehicle';

    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();

    expect(mine.project.read().models.get(1)?.name).toBe('Car');
    expect(mine.canvas.state.models.get(1)?.name).toBe('Car');
  });

  it('brings back what was taken back with redo', async () => {
    const mine = await started();
    mine.canvas.addModel(4, 'Tire', 9, 9);
    mine.canvasSync.pushLocalChanges();
    saveCopy(mine.doc, 4); // The server saved the new metamodel.
    await mine.canvasSync.whenIdle();
    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();
    expect(mine.canvas.state.models.has(4)).toBe(false);

    expect(mine.canvasSync.redo()).toBe(true);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(4)).toEqual({ sourceId: 4, name: 'Tire', position: { x: 9, y: 9 } });
  });

  it('reaches other users, and leaves what they did as it is', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvasSync.pushLocalChanges();
    theirs.canvas.state.models.get(2)!.position = { x: 500, y: 5 };
    theirs.canvasSync.pushLocalChanges();
    sync(mine.doc, theirs.doc);
    sync(theirs.doc, mine.doc);

    mine.canvasSync.undo();
    sync(mine.doc, theirs.doc);
    await Promise.all([mine.canvasSync.whenIdle(), theirs.canvasSync.whenIdle()]);

    expect(theirs.canvas.state.models.get(1)?.name).toBe('Car');
    expect(mine.canvas.state.models.get(2)?.position).toEqual({ x: 500, y: 5 });
  });

  it('does not undo what other users did', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    theirs.canvas.state.models.get(1)!.name = 'Vehicle';
    theirs.canvasSync.pushLocalChanges();
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvasSync.history()).toEqual({ canUndo: false, canRedo: false });
    expect(mine.canvasSync.undo()).toBe(false);
    expect(mine.canvas.state.models.get(1)?.name).toBe('Vehicle');
  });

  it('takes back a whole drag in one step, however often its position was written', async () => {
    const mine = await started();
    for (const x of [10, 20, 30]) {
      mine.canvas.state.models.get(1)!.position = { x, y: 0 };
      mine.canvasSync.pushLocalChanges({ dragging: true });
    }
    mine.canvas.state.models.get(1)!.position = { x: 31, y: 0 };
    mine.canvasSync.pushLocalChanges({ dragging: false });

    mine.canvasSync.undo();
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.get(1)?.position).toEqual({ x: 0, y: 0 });
    expect(mine.canvasSync.history().canUndo).toBe(false);
  });

  it('tells when there is something to undo or redo', async () => {
    const mine = await started();
    const listener = vi.fn();
    const stop = mine.canvasSync.onHistoryChange(listener);

    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvasSync.pushLocalChanges();
    expect(listener).toHaveBeenLastCalledWith({ canUndo: true, canRedo: false });

    mine.canvasSync.undo();
    expect(listener).toHaveBeenLastCalledWith({ canUndo: false, canRedo: true });

    stop();
  });

  it('does nothing before it has started and after it has stopped', async () => {
    const before = client();
    expect(before.canvasSync.undo()).toBe(false);

    const mine = await started();
    mine.canvas.state.models.get(1)!.name = 'Vehicle';
    mine.canvasSync.pushLocalChanges();
    mine.canvasSync.stop();

    expect(mine.canvasSync.undo()).toBe(false);
    expect(mine.project.read().models.get(1)?.name).toBe('Vehicle');
  });
});

describe('the VSUM circle', () => {
  const CIRCLE = { cx: 1, cy: 2, r: 300 };
  afterEach(() => vi.useRealTimers());

  function serverWithCircle(circle: VsumCircle = CIRCLE) {
    const server = serverDocument();
    server.getMap(LAYOUT).set(LAYOUT_VSUM_CIRCLE, circle);
    return server;
  }

  it('seeded by two users at once ends up the same for both, and only the shared one is confirmed', async () => {
    vi.useFakeTimers();
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    // They see the models in different places when they open the project.
    theirs.project.moveModels(new Map([[3, { x: 900, y: 900 }]]));

    mine.canvasSync.seedVsumCircle();
    theirs.canvasSync.seedVsumCircle();
    sync(mine.doc, theirs.doc);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();
    await theirs.canvasSync.whenIdle();
    vi.advanceTimersByTime(SEED_CONFIRM_MS);

    const shared = mine.project.read().vsumCircle!;
    expect(theirs.project.read().vsumCircle).toEqual(shared);
    for (const { canvas } of [mine, theirs]) {
      const confirmed = canvas.circles.filter(([, isConfirmed]) => isConfirmed).map(([circle]) => circle);
      expect(confirmed).toEqual([shared]);
    }
  });

  it('a change reaches other users', async () => {
    const server = serverWithCircle();
    const mine = await started(client(server));
    const theirs = await started(client(server));

    mine.canvasSync.pushVsumCircle({ ...CIRCLE, r: 500 });
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();

    expect(theirs.canvas.circles.at(-1)).toEqual([{ ...CIRCLE, r: 500 }, true]);
  });
});

describe('meta model groups', () => {
  const GROUP: MetaModelGroup = { id: 'g1', primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true };

  it('are shown when it starts, as the server loads them from the stored layout', async () => {
    const server = serverDocument();
    server.getMap(LAYOUT).set(LAYOUT_META_MODEL_GROUPS, [GROUP]);

    const c = await started(client(server));

    expect(c.canvas.groups).toEqual([[GROUP]]);
  });

  it('a change reaches other users, and is kept in the layout the server writes back', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));

    mine.canvasSync.pushMetaModelGroups([GROUP]);
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();

    expect(theirs.canvas.groups.at(-1)).toEqual([GROUP]);
    expect(mine.doc.getMap(LAYOUT).toJSON()[LAYOUT_META_MODEL_GROUPS]).toEqual([GROUP]);
    expect(mine.canvas.groups).toEqual([]);
  });

  it('are not taken back by undo', async () => {
    const mine = await started();
    mine.canvasSync.pushMetaModelGroups([GROUP]);

    expect(mine.canvasSync.history().canUndo).toBe(false);
  });
});

describe('deleted metamodels', () => {
  /** The user deletes the box of a metamodel, which takes its relations along, like the real canvas. */
  function deleteBox(c: { canvas: FakeCanvas }, id: number) {
    c.canvas.state.models.delete(id);
    for (const [pair, relation] of c.canvas.state.relations) {
      if (relation.sourceId === id || relation.targetId === id) c.canvas.state.relations.delete(pair);
    }
  }

  it('are shown when it starts, after the project, as the server loads them after a reload', async () => {
    const server = buildDocument({
      models: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0, softDeleted: true }],
      relations: [{ backendId: 7, sourceId: 1, targetId: 2, softDeleted: true, softDeletedVia: '2' }],
    });
    const c = await started(client(server));

    expect(c.canvas.events).toEqual(['apply', 'deleted']);
    expect(c.canvas.shownDeleted()).toEqual({ models: [2], relations: [pairKey(1, 2)] });
    expect(c.canvas.deleted[0].models.get(2)?.position).toEqual({ x: 100, y: 0 });
  });

  it('are shown on the canvas of the user who deleted them', async () => {
    const c = await started();
    deleteBox(c, 2);

    c.canvasSync.removeModels([2]);

    expect(c.canvas.shownDeleted()).toEqual({ models: [2], relations: [pairKey(1, 2)] });
  });

  it('are shown for other users once the deleted box is gone from their canvas', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = client(server);
    mine.canvas.events.length = 0;

    theirs.project.removeModels([2]);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.events).toEqual(['apply', 'deleted']);
    expect(mine.canvas.state.models.has(2)).toBe(false);
    expect(mine.canvas.shownDeleted()).toEqual({ models: [2], relations: [pairKey(1, 2)] });
  });

  it('come back with their relations when the user restores them, and are no longer shown as deleted', async () => {
    const c = await started();
    deleteBox(c, 2);
    c.canvasSync.removeModels([2]);
    c.canvas.events.length = 0;

    c.canvasSync.restoreModel(2);
    await c.canvasSync.whenIdle();

    expect(c.canvas.events).toEqual(['apply', 'deleted']);
    expect(c.canvas.applied.at(-1)?.addedModels.map((m) => m.copy)).toEqual([copyOf(2)]);
    expect(c.canvas.state.models.get(2)).toEqual({ sourceId: 2, name: 'Brake', position: { x: 100, y: 0 } });
    expect([...c.canvas.state.relations.keys()]).toEqual([pairKey(1, 2)]);
    expect(c.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
  });

  it('come back for other users when one restores them', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    deleteBox(theirs, 2);
    theirs.canvasSync.removeModels([2]);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    theirs.canvasSync.restoreModel(2);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(mine.canvas.state.models.has(2)).toBe(true);
    expect([...mine.canvas.state.relations.keys()]).toEqual([pairKey(1, 2)]);
    expect(mine.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
  });

  it('are no longer shown once deleted for good, by this user or another, and the others stay', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    deleteBox(theirs, 2);
    theirs.canvasSync.removeModels([2]);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();
    expect(mine.canvas.shownDeleted().models).toEqual([2]);

    theirs.canvasSync.deleteModelPermanently(2);
    sync(theirs.doc, mine.doc);
    await mine.canvasSync.whenIdle();

    expect(theirs.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
    expect(mine.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
    expect([...mine.canvas.state.models.keys()]).toEqual([1, 3]);
  });

  it('come back with their relations when the user adds the same metamodel again', async () => {
    const c = await started();
    deleteBox(c, 2);
    c.canvasSync.removeModels([2]);

    c.canvas.addModel(2, 'Brake', 100, 0);
    c.canvasSync.pushLocalChanges();
    await c.canvasSync.whenIdle();

    expect([...c.canvas.state.relations.keys()]).toEqual([pairKey(1, 2)]);
    expect(c.project.read().relations.get(pairKey(1, 2))?.key).toBe('7');
    expect(c.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
  });

  it('are moved by the user where all positions are, in one step, so others see it and it stays after a reload', async () => {
    const server = serverDocument();
    const mine = await started(client(server));
    const theirs = await started(client(server));
    deleteBox(mine, 2);
    mine.canvasSync.removeModels([2]);
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();
    const undoSteps = mine.project.history();

    mine.canvasSync.moveDeletedModels(new Map([[2, { x: 300, y: 50 }], [1, { x: 9, y: 9 }]]));
    sync(mine.doc, theirs.doc);
    await theirs.canvasSync.whenIdle();

    expect(mine.project.readDeleted().models.get(2)?.position).toEqual({ x: 300, y: 50 });
    expect(theirs.canvas.deleted.at(-1)?.models.get(2)?.position).toEqual({ x: 300, y: 50 });
    // Only deleted metamodels are moved this way; the live ones go with the canvas.
    expect(mine.project.read().models.get(1)?.position).toEqual({ x: 0, y: 0 });
    expect(undoSteps.canUndo).toBe(true);
    expect([mine.canvasSync.undo(), mine.project.readDeleted().models.get(2)?.position]).toEqual([true, { x: 100, y: 0 }]);
  });

  it('are deleted again after being restored, and shown as deleted again', async () => {
    const c = await started();
    deleteBox(c, 2);
    c.canvasSync.removeModels([2]);
    c.canvasSync.restoreModel(2);
    await c.canvasSync.whenIdle();
    expect(c.canvas.state.models.has(2)).toBe(true);

    deleteBox(c, 2);
    c.canvasSync.removeModels([2]);

    expect(c.project.read().models.has(2)).toBe(false);
    expect(c.canvas.shownDeleted()).toEqual({ models: [2], relations: [pairKey(1, 2)] });
    c.canvasSync.restoreModel(2);
    await c.canvasSync.whenIdle();
    expect([...c.canvas.state.relations.keys()]).toEqual([pairKey(1, 2)]);
  });

  it('are taken off the canvas when it stops', async () => {
    const c = await started();
    deleteBox(c, 2);
    c.canvasSync.removeModels([2]);

    c.canvasSync.stop();

    expect(c.canvas.shownDeleted()).toEqual({ models: [], relations: [] });
  });
});
