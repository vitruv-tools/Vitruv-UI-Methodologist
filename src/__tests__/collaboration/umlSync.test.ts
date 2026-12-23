import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ProjectDocument } from '../../collaboration/projectDocument';
import { supertypeRelationshipId } from '../../collaboration/umlEntries';
import { sameUmlModel, UmlSync, type UmlPanelPort, type UmlView } from '../../collaboration/umlSync';
import type { UMLModel } from '../../utils/ecoreToUml';
import { buildDocument, sync as exchangeOneWay } from './testDocuments';
import { addEntries, builtIn, local, type ClassifierInput } from './umlTestEntries';

const INPUT: ClassifierInput[] = [
  {
    id: 'car',
    name: 'Car',
    attributes: [{ id: 'doors', name: 'doors', type: builtIn('EInt') }],
    references: [{ id: 'wheels', name: 'wheels', target: local('wheel', 'Wheel') }],
  },
  { id: 'wheel', name: 'Wheel' },
];

/** A loaded project with metamodel 12, with its entries unless `withEntries` is false. */
function project({ withEntries = true, editable = true } = {}): ProjectDocument {
  const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
  if (withEntries) addEntries(doc, INPUT, { editable });
  return new ProjectDocument(doc);
}

/** A panel that shows what it is told, and that the test changes like the user does. */
class FakePanel implements UmlPanelPort {
  model: UMLModel = { classes: [], relationships: [] };
  readonly views: UmlView[] = [];

  read(): UMLModel {
    return this.model;
  }

  show(view: UmlView): void {
    this.views.push(view);
    if (view.model !== undefined) this.model = structuredClone(view.model);
  }

  /** The user changes the diagram. */
  edit(change: (model: UMLModel) => void): void {
    const next = structuredClone(this.model);
    change(next);
    this.model = next;
  }

  get lastView(): UmlView {
    return this.views.at(-1)!;
  }
}

function started(p: ProjectDocument, writable = true) {
  const panel = new FakePanel();
  const umlSync = new UmlSync(p, 12, panel, writable);
  umlSync.start();
  return { panel, umlSync };
}

const cls = (model: UMLModel, id: string) => model.classes.find(c => c.id === id)!;
const exchange = (a: ProjectDocument, b: ProjectDocument) => {
  exchangeOneWay(a.doc, b.doc);
  exchangeOneWay(b.doc, a.doc);
};

describe('showing the document', () => {
  it('shows the entries when it starts', () => {
    const p = project();

    const { panel } = started(p);

    expect(panel.views).toHaveLength(1);
    expect(panel.lastView).toMatchObject({ editable: true, problems: [] });
    expect(panel.model).toEqual(p.readUmlModel(12)!.model);
  });

  it('shows that the entries are loading until the server adds them', () => {
    const p = project({ withEntries: false });
    const { panel } = started(p);

    expect(panel.lastView).toEqual({ model: undefined, positions: new Map(), editable: false, problems: [] });

    addEntries(p.doc, INPUT);

    expect(panel.lastView.model).toEqual(p.readUmlModel(12)!.model);
    expect(panel.lastView.editable).toBe(true);
  });

  it('shows the changes of another user right away', () => {
    const alice = project();
    const bob = new ProjectDocument(new Y.Doc());
    exchange(alice, bob);
    const { panel } = started(alice);

    bob.changeUmlModel(12, bob.readUmlModel(12)!.model, renamed(bob.readUmlModel(12)!.model, 'wheel', 'Tire'));
    exchange(alice, bob);

    expect(cls(panel.model, 'wheel').name).toBe('Tire');
  });

  it('does not show the panel again for changes elsewhere in the project', () => {
    const p = project();
    const { panel } = started(p);

    p.moveModels(new Map([[12, { x: 5, y: 5 }]]));

    expect(panel.views).toHaveLength(1);
  });

  it('stops following the document', () => {
    const p = project();
    const { panel, umlSync } = started(p);

    umlSync.stop();
    p.changeUmlModel(12, p.readUmlModel(12)!.model, renamed(p.readUmlModel(12)!.model, 'car', 'Auto'));

    expect(cls(panel.model, 'car').name).toBe('Car');
  });
});

describe('writing the user’s changes', () => {
  it('writes what the user changed, without showing the panel again', () => {
    const p = project();
    const { panel, umlSync } = started(p);

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    umlSync.pushLocalChanges();

    expect(cls(p.readUmlModel(12)!.model, 'car')).toMatchObject({ name: 'Auto' });
    expect(panel.views).toHaveLength(1);
  });

  it('writes nothing for a semantic no-op when the user only moved classes', () => {
    const p = project();
    const { panel, umlSync } = started(p);
    const before = Y.encodeStateAsUpdate(p.doc);

    panel.edit(model => { cls(model, 'car').x = 99; });
    umlSync.pushLocalChanges();

    expect(Y.encodeStateAsUpdate(p.doc)).toEqual(before);
    expect(panel.views).toHaveLength(1);
  });

  it('writes a class move into umlLayout, and shows a move of another user', () => {
    const alice = project();
    const bob = new ProjectDocument(new Y.Doc());
    exchange(alice, bob);
    const { panel, umlSync } = started(alice);

    umlSync.moveClasses(new Map([['car', { x: 40, y: 50 }]]));
    expect(alice.readUmlLayout(12).get('car')).toEqual({ x: 40, y: 50 });

    bob.moveUmlClasses(12, new Map([['wheel', { x: 80, y: 90 }]]));
    exchange(alice, bob);

    expect(panel.lastView.positions.get('wheel')).toEqual({ x: 80, y: 90 });
  });

  it('stores positions that are still missing, and leaves stored ones as they are', () => {
    const p = project();
    addEntries(p.doc, INPUT, { positions: { car: { x: 1, y: 2 } } });
    const { umlSync } = started(p);

    umlSync.seedPositions(new Map([['car', { x: 9, y: 9 }], ['wheel', { x: 3, y: 4 }]]));

    expect(p.readUmlLayout(12).get('car')).toEqual({ x: 1, y: 2 });
    expect(p.readUmlLayout(12).get('wheel')).toEqual({ x: 3, y: 4 });
  });

  it('shows the document again when it reads differently from what the panel wrote', () => {
    const p = project();
    const { panel, umlSync } = started(p);

    panel.edit(model => { model.relationships.push({ id: 'new', sourceId: 'car', targetId: 'wheel', type: 'inheritance' }); });
    umlSync.pushLocalChanges();

    expect(panel.views).toHaveLength(2);
    expect(panel.model.relationships.map(r => r.id)).toContain(supertypeRelationshipId('car', 'wheel'));
  });

  it('writes what the user did not push yet before showing a change of another user', () => {
    const alice = project();
    const bob = new ProjectDocument(new Y.Doc());
    exchange(alice, bob);
    const { panel } = started(alice);

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    bob.changeUmlModel(12, bob.readUmlModel(12)!.model, renamed(bob.readUmlModel(12)!.model, 'wheel', 'Tire'));
    exchange(alice, bob);
    // Alice's change is written while Bob's arrives, so Bob gets it with the next exchange.
    exchange(alice, bob);

    expect(panel.model.classes.map(c => c.name)).toEqual(['Auto', 'Tire']);
    expect(bob.readUmlModel(12)!.model.classes.map(c => c.name)).toEqual(['Auto', 'Tire']);
  });

  it('counts an empty text as none, so clearing a description shows nothing new', () => {
    const p = project();
    const { panel, umlSync } = started(p);

    panel.edit(model => { cls(model, 'car').documentation = ''; });
    umlSync.pushLocalChanges();

    expect(panel.views).toHaveLength(1);
  });
});

describe('when the panel is read-only', () => {
  it('writes nothing for viewers or while the connection is unavailable', () => {
    const p = project();
    const { panel, umlSync } = started(p, false);
    const before = Y.encodeStateAsUpdate(p.doc);

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    umlSync.pushLocalChanges();

    expect(panel.lastView.editable).toBe(false);
    expect(Y.encodeStateAsUpdate(p.doc)).toEqual(before);
  });

  it('writes nothing into a metamodel that is not editable, and says why', () => {
    const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
    addEntries(doc, INPUT, { editable: false, problems: ['sub-packages'] });
    const { panel, umlSync } = started(new ProjectDocument(doc));

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    umlSync.pushLocalChanges();

    expect(panel.lastView).toMatchObject({ editable: false, problems: ['sub-packages'] });
    expect(cls(new ProjectDocument(doc).readUmlModel(12)!.model, 'car').name).toBe('Car');
  });

  it('writes what the user changed before it becomes read-only, and becomes editable again', () => {
    const p = project();
    const { panel, umlSync } = started(p);

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    umlSync.setWritable(false);

    expect(cls(p.readUmlModel(12)!.model, 'car').name).toBe('Auto');
    expect(panel.lastView.editable).toBe(false);

    umlSync.setWritable(true);
    expect(panel.lastView.editable).toBe(true);
  });

  it('replaces what the panel changed anyway with the document at the next change', () => {
    const p = project();
    const { panel } = started(p, false);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    panel.edit(model => { cls(model, 'car').name = 'Auto'; });
    addEntries(p.doc, INPUT.map(input => (input.id === 'wheel' ? { ...input, name: 'Tire' } : input)));

    expect(panel.model.classes.map(c => c.name)).toEqual(['Car', 'Tire']);
    warn.mockRestore();
  });
});

describe('comparing diagrams', () => {
  it('ignores the order of classes and arrows, positions, empty texts and where a class came from', () => {
    const a: UMLModel = {
      classes: [
        { id: 'b', name: 'B', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0 },
        { id: 'a', name: 'A', isAbstract: false, isInterface: false, documentation: '', attributes: [], operations: [], x: 0, y: 0, originId: 'A' },
      ],
      relationships: [],
    };
    const b: UMLModel = { classes: [a.classes[1], a.classes[0]].map(({ originId: _o, documentation: _d, ...c }) => c), relationships: [] };

    expect(sameUmlModel(a, b)).toBe(true);
    expect(sameUmlModel(a, renamed(a, 'a', 'Z'))).toBe(false);
    expect(sameUmlModel(a, { ...a, classes: a.classes.map(c => ({ ...c, x: c.x + 1 })) })).toBe(true);
  });
});

function renamed(model: UMLModel, id: string, name: string): UMLModel {
  return { ...model, classes: model.classes.map(c => (c.id === id ? { ...c, name } : c)) };
}
