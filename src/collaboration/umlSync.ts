import type { ProjectDocument } from './projectDocument';
import type { UmlEntries } from './umlEntries';
import type { UmlHistory, UmlStep, UndoHistory } from './umlHistory';
import { sameUmlLayout, type UmlLayoutPositions } from './umlLayout';
import type { Position } from './document';
import type { UMLModel } from '../utils/ecoreToUml';

/** What the UML panel shows of a metamodel in a project. */
export interface UmlView {
  /** The diagram; `undefined` while the document has no entries for the metamodel yet. */
  model: UMLModel | undefined;
  /**
   * Class positions in the document, by classifier ID. Empty while none are stored: the panel then
   * lays the classes out, and the first user who may edit stores those positions.
   */
  positions: UmlLayoutPositions;
  /** Whether the user may change it: the metamodel is editable, and so is the project for this user. */
  editable: boolean;
  /** Why the metamodel itself isn't editable (from the document); empty if it is. */
  problems: string[];
}

/** What {@link UmlSync} needs from the UML panel. */
export interface UmlPanelPort {
  /** The diagram the panel shows now, with the user's changes. */
  read(): UMLModel;
  /**
   * Makes the panel show this instead of what it shows. The classes of `model` are at `0, 0`; the
   * panel places them from `positions`.
   */
  show(view: UmlView): void;
  /** Called when what the user can undo or redo in this metamodel changes. */
  onHistoryChange?(history: UndoHistory): void;
}

const NO_HISTORY: UndoHistory = { canUndo: false, canRedo: false };

/** All moves of one drag are one undo step; {@link UmlSync.endDrag} ends it. */
const DRAG_STEP: UmlStep = { key: 'drag' };

/** A pause in typing a description that ends the undo step. */
const TYPING_PAUSE_MS = 1000;

/**
 * Keeps a UML panel and a metamodel's entries in the shared document in line.
 *
 * **Document to panel.** When it starts, the panel shows the entries, or that they are loading if
 * the document has none yet (e.g. right after the metamodel was added to the canvas); they are shown
 * as soon as they arrive. From then on, every change of the entries by other users or the server is
 * shown right away.
 *
 * **Panel to document.** What the user changed since the panel last matched the document is written
 * as small changes of the affected entries ({@link pushLocalChanges}), never the diagram as a whole,
 * so a change another user made meanwhile is kept. Before a change of another user is shown, what
 * the user changed and didn't push yet is written first, so it isn't lost.
 *
 * **Positions.** Class positions are read from and written to the document's `umlLayout`, like the
 * canvas does with `layout.metaModels`. A move is written while the class is dragged, so the others
 * see it live. Classes without a position are laid out by the panel; {@link seedPositions} stores
 * those positions if they are still missing.
 *
 * **Undo.** The history starts and stops with this sync and only has the user's own changes in this
 * metamodel (see {@link UmlHistory}). What an undo changes is shown like a change of another user.
 *
 * Nothing is written while the panel is read-only: for viewers and while the connection is
 * unavailable ({@link setWritable}), and for metamodels the document marks as not editable. Changes
 * the panel shows anyway are replaced with the document's at the next change.
 */
export class UmlSync {
  /** What panel and document agree on; `undefined` while the document has no entries. */
  private known: UMLModel | undefined;
  /** Positions the panel and document last agreed on. */
  private knownPositions: UmlLayoutPositions = new Map();
  /** What the panel was told last; `undefined` before it was told anything. */
  private shown: UmlView | undefined;
  private stopListening: (() => void) | undefined;
  /** Set while this sync writes, so that its own change isn't taken for one of another user. */
  private writing = false;
  private history: UmlHistory | undefined;

  constructor(
    private readonly project: ProjectDocument,
    private readonly sourceId: number,
    private readonly panel: UmlPanelPort,
    private writable = true,
  ) {}

  /** Makes the panel show the metamodel's entries, and follows them from now on. */
  start(): void {
    if (this.stopListening !== undefined) return;
    const onUpdate = () => {
      if (!this.writing) this.followDocument();
    };
    this.project.doc.on('update', onUpdate);
    this.stopListening = () => this.project.doc.off('update', onUpdate);
    this.history = this.project.openUmlHistory(this.sourceId, state => this.panel.onHistoryChange?.(state));
    this.refresh();
  }

  /** Stops following the document. What the panel shows stays. */
  stop(): void {
    this.stopListening?.();
    this.stopListening = undefined;
    if (this.history !== undefined) {
      this.project.closeUmlHistory(this.sourceId, this.history);
      this.history = undefined;
      this.panel.onHistoryChange?.(NO_HISTORY);
    }
    this.known = undefined;
    this.knownPositions = new Map();
    this.shown = undefined;
  }

  /**
   * Lets the user change the metamodel, or not (viewers, and while the connection is unavailable).
   * What the user changed before it becomes read-only is written first.
   */
  setWritable(writable: boolean): void {
    if (this.writable === writable) return;
    if (!writable) this.pushLocalChanges();
    this.writable = writable;
    if (this.stopListening !== undefined) this.refresh({ force: true });
  }

  /** What the panel shows; `undefined` before {@link start}. */
  view(): UmlView | undefined {
    return this.shown;
  }

  /**
   * Writes what the user changed in the panel since it last matched the document. If the document
   * then reads differently from the panel (e.g. a new inheritance arrow gets the ID of its
   * supertype entry), the panel is made to show the document. Moving a class is {@link moveClasses};
   * storing positions of classes that have none yet is {@link seedPositions}.
   */
  pushLocalChanges(): void {
    const known = this.known;
    if (this.stopListening === undefined || known === undefined || !this.canWrite()) return;
    const panel = this.panel.read();
    if (sameUmlModel(known, panel)) return;
    this.writing = true;
    try {
      this.project.changeUmlModel(this.sourceId, known, panel, typingStep(known, panel));
    } finally {
      this.writing = false;
    }
    this.refresh({ panel });
  }

  /**
   * Writes the positions of classes the user moved. Called while a class is dragged, so the others
   * see it live, and after the user arranges the diagram. While `dragging`, the moves are one undo
   * step until {@link endDrag}.
   */
  moveClasses(positions: ReadonlyMap<string, Position>, { dragging = false }: { dragging?: boolean } = {}): void {
    if (this.stopListening === undefined || this.known === undefined || !this.canWrite()) return;
    if (positions.size === 0) return;
    this.writing = true;
    try {
      this.project.moveUmlClasses(this.sourceId, positions, dragging ? DRAG_STEP : undefined);
    } finally {
      this.writing = false;
    }
    this.refresh({ panel: this.panel.read() });
  }

  /** The user let go of the classes: the next drag is another undo step. */
  endDrag(): void {
    this.history?.endStep();
  }

  /** Takes back the user's last step in this metamodel; `false` if there is nothing to undo. */
  undo(): boolean {
    return this.stepHistory(history => history.undo());
  }

  /** Brings back the step that was undone last; `false` if there is none. */
  redo(): boolean {
    return this.stepHistory(history => history.redo());
  }

  private stepHistory(step: (history: UmlHistory) => boolean): boolean {
    if (this.history === undefined || !this.canWrite()) return false;
    // What isn't written yet is the user's last step.
    this.pushLocalChanges();
    return step(this.history);
  }

  /**
   * Stores positions of classes that have none yet. Used after the automatic layout of a metamodel
   * that was never placed, so everyone sees the same layout. Positions already in the document
   * stay.
   */
  seedPositions(positions: ReadonlyMap<string, Position>): void {
    if (this.stopListening === undefined || this.known === undefined || !this.canWrite()) return;
    this.writing = true;
    try {
      this.project.seedUmlLayout(this.sourceId, positions);
    } finally {
      this.writing = false;
    }
    this.refresh();
  }

  /** Another user or the server changed the document: keep what the user did, then show it. */
  private followDocument(): void {
    const known = this.known;
    if (known !== undefined && this.canWrite() && !sameUmlModel(known, this.panel.read())) {
      this.pushLocalChanges();
      return;
    }
    this.refresh();
  }

  /**
   * Reads the entries and shows them if the panel shows something else. `panel` is what the panel
   * shows, if known; `force` shows them even if they are the same, e.g. after the panel became
   * writable.
   */
  private refresh({ panel, force = false }: { panel?: UMLModel; force?: boolean } = {}): void {
    const entries = this.project.readUmlModel(this.sourceId);
    const view = this.viewOf(entries);
    this.known = entries?.model;
    this.knownPositions = view.positions;
    const shown = this.shown;
    const shownModel = panel ?? shown?.model;
    const same = shown?.editable === view.editable
      && sameList(view.problems, shown.problems)
      && sameUmlLayout(view.positions, shown.positions)
      && (view.model === undefined
        ? shown.model === undefined
        : shownModel !== undefined && sameUmlModel(view.model, shownModel));
    if (same && !force) {
      this.shown = { ...view, model: shownModel };
      return;
    }
    this.shown = view;
    this.panel.show(view);
  }

  private viewOf(entries: UmlEntries | undefined): UmlView {
    if (entries === undefined) {
      return { model: undefined, positions: new Map(), editable: false, problems: [] };
    }
    return {
      model: entries.model,
      positions: this.project.readUmlLayout(this.sourceId),
      editable: this.writable && entries.editable,
      problems: entries.problems,
    };
  }

  private canWrite(): boolean {
    return this.writable && this.shown?.editable === true;
  }
}

/**
 * The step a change belongs to if it only changes the description of one class, member or arrow:
 * the panel writes it with every key, and it should be one step until the user pauses.
 */
function typingStep(before: UMLModel, after: UMLModel): UmlStep | undefined {
  const previous = descriptions(before);
  const changed = [...descriptions(after)].filter(([key, value]) => previous.has(key) && previous.get(key) !== value);
  if (changed.length !== 1 || !sameUmlModel(withoutDescriptions(before), withoutDescriptions(after))) return undefined;
  return { key: `description:${changed[0][0]}`, maxPauseMs: TYPING_PAUSE_MS };
}

function descriptions(model: UMLModel): Map<string, string> {
  const elements = [
    ...model.classes.flatMap(cls => [cls, ...cls.attributes, ...(cls.operations ?? [])]),
    ...model.relationships,
  ];
  return new Map(elements.map(element => [element.id, element.documentation ?? '']));
}

function withoutDescriptions(model: UMLModel): UMLModel {
  const strip = <T extends { documentation?: string }>(element: T): T => ({ ...element, documentation: undefined });
  return {
    classes: model.classes.map(cls => ({
      ...strip(cls),
      attributes: cls.attributes.map(attribute => strip(attribute)),
      operations: (cls.operations ?? []).map(operation => strip(operation)),
    })),
    relationships: model.relationships.map(relationship => strip(relationship)),
  };
}

/** Positions of the panel's classes that differ from those in the document. */
export function movedUmlPositions(known: UmlLayoutPositions, panel: UMLModel): Map<string, Position> {
  const moved = new Map<string, Position>();
  for (const cls of panel.classes) {
    if (!Number.isFinite(cls.x) || !Number.isFinite(cls.y)) continue;
    const current = known.get(cls.id);
    if (current?.x !== cls.x || current?.y !== cls.y) {
      moved.set(cls.id, { x: cls.x, y: cls.y });
    }
  }
  return moved;
}

/**
 * Whether two diagrams show the same: the same classes, members and arrows with the same fields, in
 * any order of classes and arrows. Positions are compared separately, from `umlLayout`. Where a
 * class comes from in a file (`originId`, `packagePath`) is left out. An empty text counts as none.
 */
export function sameUmlModel(a: UMLModel, b: UMLModel): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function normalize(model: UMLModel): unknown {
  const byId = <T extends { id: string }>(items: readonly T[]) => [...items].sort((x, y) => (x.id < y.id ? -1 : Number(x.id > y.id)));
  return {
    classes: byId(model.classes).map(({ originId: _origin, packagePath: _path, x: _x, y: _y, attributes, operations, ...cls }) => ({
      ...withoutEmpty(cls),
      attributes: attributes.map(({ originId: _attributeOrigin, ...attribute }) => withoutEmpty(attribute)),
      operations: (operations ?? []).map(({ originId: _operationOrigin, ...operation }) => withoutEmpty(operation)),
    })),
    relationships: byId(model.relationships).map(({ originId: _origin, ...rel }) => withoutEmpty(rel)),
  };
}

/** The fields in a fixed order, without those that are `undefined` or an empty text. */
function withoutEmpty(fields: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([x], [y]) => (x < y ? -1 : Number(x > y))),
  );
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
