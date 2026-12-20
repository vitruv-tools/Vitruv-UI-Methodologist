import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { VIEWS } from '../../collaboration/document';
import { ProjectDocument } from '../../collaboration/projectDocument';
import { buildDocument, sync } from './testDocuments';

function projects() {
  const doc = buildDocument();
  const otherDoc = new Y.Doc();
  return { doc, project: new ProjectDocument(doc), remote: new ProjectDocument(otherDoc), otherDoc };
}

describe('views in the shared project', () => {
  it('shows a view added by someone else, including its description', () => {
    const { doc, project, remote, otherDoc } = projects();
    const seen: string[][] = [];
    remote.onViewsChange((views) => seen.push(views.map((view) => view.name)));

    const key = project.addView({
      name: 'Wheel',
      description: 'front',
      fileStorageId: 55,
      metaModelIds: [8, 8, 9],
    });
    sync(doc, otherDoc);

    expect(key).toEqual(expect.any(String));
    expect(remote.readViews()).toEqual([
      {
        key,
        backendId: null,
        name: 'Wheel',
        description: 'front',
        fileStorageId: 55,
        metaModelIds: [8, 9],
      },
    ]);
    expect(seen.at(-1)).toEqual(['Wheel']);
  });

  it('hides a view that was deleted', () => {
    const { doc, project, remote, otherDoc } = projects();
    const key = project.addView({ name: 'Wheel', fileStorageId: 55, metaModelIds: [8] });
    sync(doc, otherDoc);

    project.removeView(key!);
    sync(doc, otherDoc);

    expect(project.readViews()).toEqual([]);
    expect(remote.readViews()).toEqual([]);
    expect(doc.getMap(VIEWS).get(key!)).toBeInstanceOf(Y.Map);
  });

  it('does not report a metamodel change as a change of the views', () => {
    const { project } = projects();
    const seen = vi.fn();
    project.onViewsChange(seen);

    project.addModel({ sourceId: 4, name: 'Tire', position: { x: 1, y: 2 } });

    expect(seen).not.toHaveBeenCalled();
  });

  it('undoes adding a view without taking back an earlier change', () => {
    const { project } = projects();
    project.addModel({ sourceId: 4, name: 'Tire', position: { x: 1, y: 2 } });
    const key = project.addView({ name: 'Wheel', fileStorageId: 55, metaModelIds: [8] });

    expect(project.undo()).toBe(true);
    expect(project.readViews()).toEqual([]);
    expect(project.read().models.has(4)).toBe(true);

    expect(project.undo()).toBe(true);
    expect(project.read().models.has(4)).toBe(false);
    expect(project.doc.getMap(VIEWS).has(key!)).toBe(false);
  });

  it('keeps the view when the server fills in its backend id', () => {
    const { doc, project } = projects();
    const seen = vi.fn();
    project.onViewsChange(seen);
    const key = project.addView({ name: 'Wheel', fileStorageId: 55, metaModelIds: [8] });
    seen.mockClear();

    doc.transact(() => {
      (doc.getMap(VIEWS).get(key!) as Y.Map<unknown>).set('backendId', 4);
    }, 'server');

    expect(project.readViews()[0].backendId).toBe(4);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
