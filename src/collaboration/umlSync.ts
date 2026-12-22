import type { ProjectDocument } from './projectDocument';
import type { UmlEntries } from './umlEntries';
import type { UMLModel } from '../utils/ecoreToUml';

/** What the UML panel shows of a metamodel in a project. */
export interface UmlView {
  /** The diagram; `undefined` while the document has no entries for the metamodel yet. */
  model: UMLModel | undefined;
  /** Whether the user may change it: the metamodel is editable, and so is the project for this user. */
  editable: boolean;
  /** Why the metamodel itself isn't editable (from the document); empty if it is. */
  problems: string[];
  /** IDs of the classes without a position yet; the panel lays them out, and the positions are written. */
  unplaced: string[];
}

/** What {@link UmlSync} needs from the UML panel. */
export interface UmlPanelPort {
  /** The diagram the panel shows now, with the user's changes. */
  read(): UMLModel;
  /** Makes the panel show this instead of what it shows. */
  show(view: UmlView): void;
}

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
 * Nothing is written while the panel is read-only: for viewers and while the connection is
 * unavailable ({@link setWritable}), and for metamodels the document marks as not editable. Changes
 * the panel shows anyway are replaced with the document's at the next change.
 */
export class UmlSync {
  /** What panel and document agree on; `undefined` while the document has no entries. */
  private known: UMLModel | undefined;
  /** What the panel was told last; `undefined` before it was told anything. */
  private shown: UmlView | undefined;
  private stopListening: (() => void) | undefined;
  /** Set while this sync writes, so that its own change isn't taken for one of another user. */
  private writing = false;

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
    this.refresh();
  }

  /** Stops following the document. What the panel shows stays. */
  stop(): void {
    this.stopListening?.();
    this.stopListening = undefined;
    this.known = undefined;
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
   * supertype entry), the panel is made to show the document.
   */
  pushLocalChanges(): void {
    const known = this.known;
    if (this.stopListening === undefined || known === undefined || !this.canWrite()) return;
    const panel = this.panel.read();
    if (sameUmlModel(known, panel)) return;
    this.writing = true;
    try {
      this.project.changeUmlModel(this.sourceId, known, panel);
    } finally {
      this.writing = false;
    }
    this.refresh({ panel });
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
    const shownModel = panel ?? this.shown?.model;
    const same = this.shown !== undefined
      && view.editable === this.shown.editable
      && sameList(view.problems, this.shown.problems)
      && (view.model === undefined
        ? this.shown.model === undefined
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
      return { model: undefined, editable: false, problems: [], unplaced: [] };
    }
    return {
      model: entries.model,
      editable: this.writable && entries.editable,
      problems: entries.problems,
      unplaced: entries.unplaced,
    };
  }

  private canWrite(): boolean {
    return this.writable && this.shown?.editable === true;
  }
}

/**
 * Whether two diagrams show the same: the same classes, members and arrows with the same fields and
 * positions, in any order of classes and arrows. An empty text counts as none, and where a class
 * comes from in a file (`originId`, `packagePath`) doesn't count.
 */
export function sameUmlModel(a: UMLModel, b: UMLModel): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function normalize(model: UMLModel): unknown {
  const byId = <T extends { id: string }>(items: readonly T[]) => [...items].sort((x, y) => (x.id < y.id ? -1 : Number(x.id > y.id)));
  return {
    classes: byId(model.classes).map(({ originId: _origin, packagePath: _path, attributes, operations, ...cls }) => ({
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
