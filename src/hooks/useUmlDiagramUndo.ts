import type React from 'react';
import { useCallback, useEffect } from 'react';
import { useUmlEditHistory, type UmlEditSnapshot } from './useUmlEditHistory';
import type { UMLRelationship } from '../utils/ecoreToUml';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

export interface UseUmlDiagramUndoOptions {
  interactive: boolean;
  classesRef: React.RefObject<UmlDiagramClass[]>;
  relationshipsRef: React.RefObject<UMLRelationship[]>;
  /** Show a restored snapshot (classes, relationships) and reset interaction state. */
  applySnapshot: (snapshot: UmlEditSnapshot) => void;
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

/** Undo and redo of UML diagram edits, based on snapshots of classes and relationships. */
export function useUmlDiagramUndo({
  interactive,
  classesRef,
  relationshipsRef,
  applySnapshot,
  onHistoryChange,
}: UseUmlDiagramUndoOptions) {
  const {
    canUndo,
    canRedo,
    recordBeforeChange,
    undo: undoHistory,
    redo: redoHistory,
    clearHistory,
  } = useUmlEditHistory();

  const takeSnapshot = useCallback((): UmlEditSnapshot => ({
    classes: structuredClone(classesRef.current),
    relationships: structuredClone(relationshipsRef.current),
  }), [classesRef, relationshipsRef]);

  useEffect(() => {
    onHistoryChange?.({ canUndo, canRedo });
  }, [onHistoryChange, canUndo, canRedo]);

  const recordChange = useCallback(() => {
    if (!interactive) return;
    recordBeforeChange(takeSnapshot());
  }, [interactive, recordBeforeChange, takeSnapshot]);

  const handleUndo = useCallback(() => {
    if (!interactive || !canUndo) return;
    const restored = undoHistory(takeSnapshot());
    if (restored) applySnapshot(restored);
  }, [interactive, canUndo, undoHistory, takeSnapshot, applySnapshot]);

  const handleRedo = useCallback(() => {
    if (!interactive || !canRedo) return;
    const restored = redoHistory(takeSnapshot());
    if (restored) applySnapshot(restored);
  }, [interactive, canRedo, redoHistory, takeSnapshot, applySnapshot]);

  return {
    historyCanUndo: canUndo,
    historyCanRedo: canRedo,
    recordChange,
    handleUndo,
    handleRedo,
    clearHistory,
  };
}
