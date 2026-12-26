import * as Y from 'yjs';
import { CLASSIFIERS, PACKAGE, UML_LAYOUT } from './document';

/** Origin of the user's own steps in a UML diagram; the canvas's undo doesn't track it. */
export const UML_ORIGIN = Symbol('uml panel');

/** What there is to undo and redo for this user. */
export interface UndoHistory {
  canUndo: boolean;
  canRedo: boolean;
}

/** Changes with the same `key` that follow each other are one undo step. */
export interface UmlStep {
  key: string;
  /** The longest pause between two changes of the step; without it, only another step ends it. */
  maxPauseMs?: number;
}

/**
 * Steps are closed explicitly, so Yjs must never close one because of the time that passed. It
 * marks a closed step as changed at time 0, so this must stay far below the current time.
 */
const MERGE_UNTIL_CLOSED_MS = 1e11;

const METAMODEL_MAPS = [PACKAGE, CLASSIFIERS, UML_LAYOUT] as const;

/**
 * Undo and redo of what this user changes in one metamodel's UML diagram, while its panel is open.
 *
 * Only changes with {@link UML_ORIGIN} to this metamodel's entries are on its stacks: not those of
 * other users, the server or the canvas, nor those made in another metamodel.
 *
 * The server replaces the metamodel's entries as a whole when its ecore was changed from outside.
 * The steps before that belong to entries that are gone, so the history starts again.
 */
export class UmlHistory {
  private manager: Y.UndoManager | undefined;
  /** The metamodel's maps the manager follows. */
  private scope: Y.Map<unknown>[] = [];
  private lastStep: { key: string; at: number } | undefined;
  private readonly key: string;

  constructor(
    private readonly doc: Y.Doc,
    sourceId: number,
    private readonly onChange: (history: UndoHistory) => void,
  ) {
    this.key = String(sourceId);
    this.follow(this.currentMaps());
    this.doc.on('afterTransaction', this.followReplacedEntries);
  }

  state(): UndoHistory {
    return {
      canUndo: this.manager?.canUndo() ?? false,
      canRedo: this.manager?.canRedo() ?? false,
    };
  }

  /** Call before each change: it is a step of its own, unless it continues `step`. */
  beginChange(step?: UmlStep): void {
    const now = Date.now();
    const last = this.lastStep;
    const continues = step !== undefined && last?.key === step.key && now - last.at <= (step.maxPauseMs ?? Infinity);
    if (!continues) this.manager?.stopCapturing();
    this.lastStep = step && { key: step.key, at: now };
  }

  /** The next change is a new step, even if it has the same key, e.g. after a drag. */
  endStep(): void {
    this.lastStep = undefined;
  }

  /** Takes back the user's last step; `false` if there is nothing left to undo. */
  undo(): boolean {
    this.endStep();
    return (this.manager?.undo() ?? null) !== null;
  }

  /** Brings back the step that was undone last; `false` if there is none. */
  redo(): boolean {
    this.endStep();
    return (this.manager?.redo() ?? null) !== null;
  }

  destroy(): void {
    this.doc.off('afterTransaction', this.followReplacedEntries);
    this.release();
  }

  private readonly followReplacedEntries = (): void => {
    const maps = this.currentMaps();
    if (maps.length === this.scope.length && maps.every((map, index) => map === this.scope[index])) return;
    // Set first: clearing the old history is a transaction, which calls this again.
    this.scope = maps;
    this.release();
    this.follow(maps);
    this.onChange(this.state());
  };

  private currentMaps(): Y.Map<unknown>[] {
    return METAMODEL_MAPS
      .map(name => this.doc.getMap(name).get(this.key))
      .filter((map): map is Y.Map<unknown> => map instanceof Y.Map);
  }

  private follow(maps: Y.Map<unknown>[]): void {
    this.scope = maps;
    this.lastStep = undefined;
    if (maps.length === 0) return;
    this.manager = new Y.UndoManager(maps, {
      doc: this.doc,
      trackedOrigins: new Set([UML_ORIGIN]),
      captureTimeout: MERGE_UNTIL_CLOSED_MS,
    });
    const notify = () => this.onChange(this.state());
    this.manager.on('stack-item-added', notify);
    this.manager.on('stack-item-popped', notify);
    this.manager.on('stack-cleared', notify);
  }

  private release(): void {
    // Destroyed first, so that clearing isn't reported; clearing lets Yjs drop the deleted content.
    this.manager?.destroy();
    this.manager?.clear();
    this.manager = undefined;
  }
}
