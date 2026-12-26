import { useCallback, useEffect } from 'react';
import type { UndoHistory } from '../collaboration/umlHistory';

export interface UseUmlSharedUndoOptions {
  /** Whether the diagram is in a project; outside projects nothing is reported. */
  enabled: boolean;
  interactive: boolean;
  /** What this user can undo and redo in the shared document. */
  history: UndoHistory;
  /** Take back, or bring back, this user's last step. `false` if there is none. */
  undo: () => boolean;
  redo: () => boolean;
  /** Called after a step, which may have removed what is selected or being edited. */
  onStep: () => void;
  onHistoryChange?: (state: UndoHistory) => void;
}

/** Undo and redo of this user's own changes to a UML diagram in a project. */
export function useUmlSharedUndo({
  enabled,
  interactive,
  history,
  undo,
  redo,
  onStep,
  onHistoryChange,
}: UseUmlSharedUndoOptions) {
  const historyCanUndo = interactive && history.canUndo;
  const historyCanRedo = interactive && history.canRedo;

  useEffect(() => {
    if (enabled) onHistoryChange?.({ canUndo: historyCanUndo, canRedo: historyCanRedo });
  }, [enabled, onHistoryChange, historyCanUndo, historyCanRedo]);

  const handleUndo = useCallback(() => {
    if (undo()) onStep();
  }, [undo, onStep]);

  const handleRedo = useCallback(() => {
    if (redo()) onStep();
  }, [redo, onStep]);

  return { historyCanUndo, historyCanRedo, handleUndo, handleRedo };
}
