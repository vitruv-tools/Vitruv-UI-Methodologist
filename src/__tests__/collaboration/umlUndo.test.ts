import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ProjectDocument } from '../../collaboration/projectDocument';
import type { UndoHistory } from '../../collaboration/umlHistory';
import { UmlSync, type UmlPanelPort, type UmlView } from '../../collaboration/umlSync';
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
const POSITIONS = { car: { x: 0, y: 0 }, wheel: { x: 300, y: 0 } };

class FakePanel implements UmlPanelPort {
  model: UMLModel = { classes: [], relationships: [] };
  history: UndoHistory = { canUndo: false, canRedo: false };
  sync!: UmlSync;

  read(): UMLModel {
    return this.model;
  }

  show(view: UmlView): void {
    if (view.model !== undefined) this.model = structuredClone(view.model);
  }

  onHistoryChange(history: UndoHistory): void {
    this.history = history;
  }

  /** The user changes the diagram, which is written right away. */
  edit(change: (model: UMLModel) => void): void {
    const next = structuredClone(this.model);
    change(next);
    this.model = next;
    this.sync.pushLocalChanges();
  }
}

function open(p: ProjectDocument, writable = true): FakePanel {
  const panel = new FakePanel();
  panel.sync = new UmlSync(p, 12, panel, writable);
  panel.sync.start();
  return panel;
}

function project(): ProjectDocument {
  const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
  addEntries(doc, INPUT, { positions: POSITIONS });
  return new ProjectDocument(doc);
}

function twoUsers() {
  const alice = project();
  const bob = new ProjectDocument(new Y.Doc());
  const exchange = () => {
    exchangeOneWay(alice.doc, bob.doc);
    exchangeOneWay(bob.doc, alice.doc);
  };
  exchange();
  return { alice, bob, a: open(alice), b: open(bob), exchange };
}

const model = (p: ProjectDocument) => p.readUmlModel(12)!.model;
const cls = (m: UMLModel, id: string) => m.classes.find(c => c.id === id)!;
const rename = (id: string, name: string) => (m: UMLModel) => { cls(m, id).name = name; };
const describeCar = (text: string) => (m: UMLModel) => { cls(m, 'car').documentation = text; };

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('undo steps in the UML panel', () => {
  it('undoes and redoes one change at a time, and shows it', () => {
    const p = project();
    const panel = open(p);
    expect(panel.history).toEqual({ canUndo: false, canRedo: false });
    panel.edit(rename('car', 'Auto'));
    panel.edit(m => { cls(m, 'car').attributes.push({ id: 'n', name: 'n', type: 'String', visibility: '+' }); });

    expect(panel.sync.undo()).toBe(true);
    expect(cls(panel.model, 'car')).toMatchObject({ name: 'Auto', attributes: [{ id: 'doors' }] });
    expect(panel.sync.undo()).toBe(true);
    expect(cls(panel.model, 'car').name).toBe('Car');
    expect(panel.history).toEqual({ canUndo: false, canRedo: true });
    expect(panel.sync.undo()).toBe(false);

    panel.sync.redo();
    panel.sync.redo();
    expect(cls(panel.model, 'car').name).toBe('Auto');
    expect(cls(panel.model, 'car').attributes.map(a => a.id)).toEqual(['doors', 'n']);
    expect(panel.sync.redo()).toBe(false);
  });

  it('brings back a deleted class with its members and arrows', () => {
    const p = project();
    const panel = open(p);
    const before = structuredClone(model(p));
    panel.edit(m => { m.classes.forEach(c => { c.deleted = true; }); });
    expect(cls(model(p), 'car').attributes[0].deleted).toBe(true);

    panel.sync.undo();

    expect(model(p)).toEqual(before);
    expect(panel.history.canUndo).toBe(false);
  });

  it('undoes a restore, but never a permanent delete', () => {
    const p = project();
    const panel = open(p);
    panel.edit(m => { cls(m, 'wheel').deleted = true; });
    p.restoreUmlClass(12, 'wheel');

    panel.sync.undo();
    expect(cls(panel.model, 'wheel').deleted).toBe(true);

    p.deleteUmlClassPermanently(12, 'wheel');
    while (panel.sync.undo());
    expect(panel.model.classes.map(c => c.id)).toEqual(['car']);
    expect(p.readUmlLayout(12).has('wheel')).toBe(false);
  });

  it('adds a class and its position in one step', () => {
    const p = project();
    const panel = open(p);
    panel.edit(m => {
      m.classes.push({ id: 'new', name: 'New', isAbstract: false, isInterface: false, attributes: [], operations: [], x: 7, y: 8 });
    });
    expect(p.readUmlLayout(12).get('new')).toEqual({ x: 7, y: 8 });

    panel.sync.undo();
    expect(p.readUmlLayout(12).has('new')).toBe(false);
    expect(cls(model(p), 'new')).toBeUndefined();

    panel.sync.redo();
    expect(p.readUmlLayout(12).get('new')).toEqual({ x: 7, y: 8 });
    expect(cls(model(p), 'new').name).toBe('New');
  });

  it('undoes a drag of several classes at once', () => {
    const p = project();
    const { sync } = open(p);
    for (const x of [10, 20, 30]) {
      sync.moveClasses(new Map([['car', { x, y: 0 }], ['wheel', { x: 300 + x, y: 0 }]]), { dragging: true });
      vi.advanceTimersByTime(5000);
    }
    sync.endDrag();
    sync.moveClasses(new Map([['car', { x: 99, y: 0 }]]), { dragging: true });

    sync.undo();
    expect(p.readUmlLayout(12).get('car')).toEqual({ x: 30, y: 0 });
    sync.undo();
    expect(Object.fromEntries(p.readUmlLayout(12))).toEqual(POSITIONS);
  });

  it('makes one step of typing in a description, until a pause or another change', () => {
    const panel = open(project());
    for (const text of ['A', 'A ', 'A c']) {
      panel.edit(describeCar(text));
      vi.advanceTimersByTime(300);
    }
    vi.advanceTimersByTime(2000);
    panel.edit(describeCar('A ca'));
    panel.edit(describeCar('A car'));
    panel.edit(rename('wheel', 'Tire'));
    panel.edit(describeCar('A car!'));

    const seen = [];
    while (panel.sync.undo()) seen.push([cls(panel.model, 'car').documentation ?? '', cls(panel.model, 'wheel').name]);
    expect(seen).toEqual([['A car', 'Tire'], ['A car', 'Wheel'], ['A c', 'Wheel'], ['', 'Wheel']]);
  });
});

describe('undo next to other users and the canvas', () => {
  it('only undoes the user’s own changes', () => {
    const { alice, bob, a, b, exchange } = twoUsers();
    a.edit(rename('car', 'Auto'));
    exchange();
    b.edit(rename('wheel', 'Tire'));
    b.edit(m => { cls(m, 'car').attributes[0].name = 'gates'; });
    exchange();

    a.sync.undo();
    exchange();

    expect(a.history.canUndo).toBe(false);
    for (const p of [alice, bob]) {
      expect(model(p).classes.map(c => c.name)).toEqual(['Car', 'Tire']);
      expect(cls(model(p), 'car').attributes[0].name).toBe('gates');
    }
  });

  it('leaves a value another user changed since', () => {
    const { a, b, exchange } = twoUsers();
    a.edit(rename('car', 'Auto'));
    exchange();
    b.edit(rename('car', 'Vehicle'));
    exchange();

    a.sync.undo();

    expect(cls(a.model, 'car').name).toBe('Vehicle');
  });

  it('is separate from the canvas’s undo', () => {
    const p = project();
    const panel = open(p);
    panel.edit(rename('car', 'Auto'));
    expect(p.history().canUndo).toBe(false);

    p.moveModels(new Map([[12, { x: 50, y: 60 }]]));
    panel.sync.undo();
    expect(cls(model(p), 'car').name).toBe('Car');
    expect(p.read().models.get(12)?.position).toEqual({ x: 50, y: 60 });

    panel.sync.redo();
    p.undo();
    expect(cls(model(p), 'car').name).toBe('Auto');
  });

  it('does not undo stored automatic positions', () => {
    const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
    addEntries(doc, INPUT);
    const panel = open(new ProjectDocument(doc));

    panel.sync.seedPositions(new Map([['car', { x: 1, y: 2 }]]));

    expect(panel.history.canUndo).toBe(false);
  });
});

describe('the life of the history', () => {
  it('is empty again when the panel was closed', () => {
    const p = project();
    const panel = open(p);
    panel.edit(rename('car', 'Auto'));

    panel.sync.stop();
    expect(panel.history.canUndo).toBe(false);
    expect(panel.sync.undo()).toBe(false);

    const reopened = open(p);
    expect(reopened.sync.undo()).toBe(false);
    expect(cls(model(p), 'car').name).toBe('Auto');
  });

  it('starts again when the server replaces the entries, and follows the new ones', () => {
    const p = project();
    const panel = open(p);
    panel.edit(rename('car', 'Auto'));

    addEntries(p.doc, INPUT, { positions: POSITIONS });
    expect(panel.history).toEqual({ canUndo: false, canRedo: false });
    expect(panel.sync.undo()).toBe(false);

    panel.edit(rename('car', 'Vehicle'));
    expect(panel.history.canUndo).toBe(true);
    panel.sync.undo();
    expect(cls(model(p), 'car').name).toBe('Car');
  });

  it('works once the entries arrive after the panel was opened', () => {
    const p = new ProjectDocument(buildDocument({ models: [{ id: 12, name: 'cars' }] }));
    const panel = open(p);
    addEntries(p.doc, INPUT, { positions: POSITIONS });

    panel.edit(rename('car', 'Auto'));
    panel.sync.undo();

    expect(cls(model(p), 'car').name).toBe('Car');
  });

  it('undoes nothing while the panel is read-only', () => {
    const p = project();
    const panel = open(p);
    panel.edit(rename('car', 'Auto'));

    panel.sync.setWritable(false);
    expect(panel.sync.undo()).toBe(false);
    expect(cls(model(p), 'car').name).toBe('Auto');

    panel.sync.setWritable(true);
    expect(panel.sync.undo()).toBe(true);
  });
});
