import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectDocument } from '../collaboration/projectDocument';
import { movedUmlPositions, UmlSync, type UmlView } from '../collaboration/umlSync';
import type { UndoHistory } from '../collaboration/umlHistory';
import type { UmlLayoutPositions } from '../collaboration/umlLayout';
import type { UMLRelationship } from '../utils/ecoreToUml';
import { applyUmlDiagramLayout } from '../utils/umlClassLayout';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

/** A metamodel of a project whose UML diagram is the project's shared document. */
export interface UmlSharedDocument {
  project: ProjectDocument;
  /** Library ID of the metamodel (`sourceId`). */
  sourceId: number;
  /** Whether this user may change it now: not a viewer, and the project is available. */
  writable: boolean;
}

export interface UseUmlSharedDocumentOptions {
  /** `undefined` outside projects: the diagram then shows its ecore file, as before. */
  shared: UmlSharedDocument | undefined;
  classes: UmlDiagramClass[];
  relationships: UMLRelationship[];
  classesRef: React.RefObject<UmlDiagramClass[]>;
  relationshipsRef: React.RefObject<UMLRelationship[]>;
  setClasses: React.Dispatch<React.SetStateAction<UmlDiagramClass[]>>;
  setRelationships: React.Dispatch<React.SetStateAction<UMLRelationship[]>>;
  /** Classes this user is dragging; they stay under the pointer when a remote position arrives. */
  draggingIdsRef: React.RefObject<ReadonlySet<string>>;
  /** Called when the diagram is shown the first time, and the document has positions for it. */
  onLoadedWithSavedLayout: () => void;
  /** Called when the diagram is shown the first time without positions: it should be laid out. */
  onLoadedWithoutLayout: (classes: UmlDiagramClass[], relationships: UMLRelationship[]) => void;
}

export interface UseUmlSharedDocumentResult {
  view: UmlView | undefined;
  /** What this user can undo and redo in this metamodel; nothing while it isn't editable. */
  history: UndoHistory;
  /** Take back, or bring back, this user's last step. `false` if there is none. */
  undo: () => boolean;
  redo: () => boolean;
  /**
   * Writes the positions of classes the user moved, so the others see them live. The moves while
   * `dragging` are one undo step until `endDrag`.
   */
  moveClasses: (classes: readonly UmlDiagramClass[], options?: { dragging?: boolean }) => void;
  endDrag: () => void;
  /** Stores positions of classes that have none yet, after the automatic layout. */
  seedPositions: (classes: readonly UmlDiagramClass[]) => void;
}

const NO_HISTORY: UndoHistory = { canUndo: false, canRedo: false };

/**
 * Shows a metamodel's entries in the shared document in the UML diagram, and writes every change of
 * the diagram into them right away (see {@link UmlSync}). Class positions come from the document's
 * `umlLayout` and are written back as they change, so moving a class moves it for everyone. A class
 * without a position is laid out automatically. Returns what the diagram shows: whether it is
 * loading, editable, and why not; `undefined` outside projects.
 */
export function useUmlSharedDocument({
  shared,
  classes,
  relationships,
  classesRef,
  relationshipsRef,
  setClasses,
  setRelationships,
  draggingIdsRef,
  onLoadedWithSavedLayout,
  onLoadedWithoutLayout,
}: UseUmlSharedDocumentOptions): UseUmlSharedDocumentResult {
  const [view, setView] = useState<UmlView | undefined>(undefined);
  const [history, setHistory] = useState<UndoHistory>(NO_HISTORY);
  const syncRef = useRef<UmlSync | null>(null);
  const onLoadedRef = useRef({ onLoadedWithSavedLayout, onLoadedWithoutLayout });
  onLoadedRef.current = { onLoadedWithSavedLayout, onLoadedWithoutLayout };
  const writableRef = useRef(shared?.writable ?? false);
  writableRef.current = shared?.writable ?? false;
  const positionsRef = useRef<UmlLayoutPositions>(new Map());
  /** True while the first automatic layout is running, so its intermediate positions aren't stored. */
  const awaitingLayoutRef = useRef(false);

  const project = shared?.project;
  const sourceId = shared?.sourceId;
  useEffect(() => {
    if (project === undefined || sourceId === undefined) {
      setView(undefined);
      positionsRef.current = new Map();
      return undefined;
    }
    let loaded = false;
    const umlSync = new UmlSync(project, sourceId, {
      read: () => ({ classes: classesRef.current, relationships: relationshipsRef.current }),
      onHistoryChange: setHistory,
      show: (next) => {
        setView(next);
        positionsRef.current = next.positions;
        if (next.model === undefined) return;
        const nextClasses = placed(
          next.model.classes,
          next.model.relationships,
          classesRef.current,
          next.positions,
          draggingIdsRef.current ?? new Set(),
        );
        // The refs are what the sync reads: they must show this right away, before React renders,
        // or a change arriving meanwhile would be compared with what the diagram showed before.
        classesRef.current = nextClasses;
        relationshipsRef.current = next.model.relationships;
        setClasses(nextClasses);
        setRelationships(next.model.relationships);
        if (!loaded) {
          loaded = true;
          if (next.positions.size > 0) {
            onLoadedRef.current.onLoadedWithSavedLayout();
          } else {
            awaitingLayoutRef.current = true;
            onLoadedRef.current.onLoadedWithoutLayout(nextClasses, next.model.relationships);
          }
        } else if (next.positions.size > 0) {
          awaitingLayoutRef.current = false;
        }
      },
    }, writableRef.current);
    syncRef.current = umlSync;
    umlSync.start();
    return () => {
      umlSync.stop();
      syncRef.current = null;
    };
  }, [project, sourceId, classesRef, relationshipsRef, setClasses, setRelationships, draggingIdsRef]);

  const writable = shared?.writable ?? false;
  useEffect(() => {
    syncRef.current?.setWritable(writable);
  }, [writable]);

  // Every change of the diagram is written right away; the sync writes only what differs.
  // Positions of classes that have none yet are stored with it, e.g. a class just added, unless
  // the first automatic layout is still running.
  useEffect(() => {
    syncRef.current?.pushLocalChanges();
    if (!awaitingLayoutRef.current) {
      const missing = classes.filter(cls => !positionsRef.current.has(cls.id));
      if (missing.length > 0) {
        syncRef.current?.seedPositions(new Map(missing.map(cls => [cls.id, { x: cls.x, y: cls.y }])));
      }
    }
  }, [classes, relationships]);

  const moveClasses = useCallback((next: readonly UmlDiagramClass[], options?: { dragging?: boolean }) => {
    const moved = movedUmlPositions(positionsRef.current, { classes: [...next], relationships: [] });
    if (moved.size === 0) return;
    // Writing the move shows the document again, which keeps dragged classes where this ref has them.
    classesRef.current = [...next];
    syncRef.current?.moveClasses(moved, options);
  }, [classesRef]);
  const endDrag = useCallback(() => syncRef.current?.endDrag(), []);
  const undo = useCallback(() => syncRef.current?.undo() ?? false, []);
  const redo = useCallback(() => syncRef.current?.redo() ?? false, []);

  const seedPositions = useCallback((next: readonly UmlDiagramClass[]) => {
    const positions = new Map(next.map(cls => [cls.id, { x: cls.x, y: cls.y }]));
    syncRef.current?.seedPositions(positions);
    awaitingLayoutRef.current = false;
  }, []);

  return {
    view,
    history: view?.editable ? history : NO_HISTORY,
    undo,
    redo,
    moveClasses,
    endDrag,
    seedPositions,
  };
}

/**
 * The classes of the document with the shared positions: the position in `umlLayout`, else where a
 * class is shown now (or under the pointer while this user is dragging it), else where opening the
 * metamodel's file would put it.
 */
function placed(
  classes: UmlDiagramClass[],
  relationships: UMLRelationship[],
  shown: UmlDiagramClass[],
  positions: UmlLayoutPositions,
  draggingIds: ReadonlySet<string>,
): UmlDiagramClass[] {
  const initial = classes.map(cls => ({ ...cls, operations: cls.operations ?? [] }));
  applyUmlDiagramLayout(initial, relationships);
  const shownById = new Map(shown.map(cls => [cls.id, cls]));
  return initial.map(cls => {
    const current = shownById.get(cls.id);
    if (current !== undefined && draggingIds.has(cls.id)) {
      return { ...cls, x: current.x, y: current.y };
    }
    const stored = positions.get(cls.id);
    if (stored !== undefined) return { ...cls, x: stored.x, y: stored.y };
    if (current !== undefined) return { ...cls, x: current.x, y: current.y };
    return cls;
  });
}
