import type React from 'react';
import { useCallback, useRef } from 'react';
import { useUmlSelectionBox, type UseUmlSelectionBoxOptions } from './useUmlSelectionBox';
import { UML_CLASS_BOX_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

export interface UseUmlDiagramSelectionBoxOptions
  extends Omit<UseUmlSelectionBoxOptions, 'getClassRects' | 'onStart' | 'onSelectionChange'> {
  /** Classes drawn as boxes; only these can be selected by dragging a box. */
  shownClasses: UmlDiagramClass[];
  heightOf: (classItem: UmlDiagramClass) => number;
  getCurrentLayoutOffset: () => { offsetX: number; offsetY: number };
  flushPendingEdit: () => void;
  cancelEdit: () => void;
  setSelectedClassIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedRelId: React.Dispatch<React.SetStateAction<string | null>>;
}

/** Rubber-band selection of the class boxes of the UML diagram. */
export function useUmlDiagramSelectionBox({
  shownClasses,
  heightOf,
  getCurrentLayoutOffset,
  flushPendingEdit,
  cancelEdit,
  setSelectedClassIds,
  setSelectedRelId,
  ...selectionBoxOptions
}: UseUmlDiagramSelectionBoxOptions) {
  const shownClassesRef = useRef(shownClasses);
  shownClassesRef.current = shownClasses;

  const getClassRects = useCallback(() => {
    const { offsetX: layoutOffsetX, offsetY: layoutOffsetY } = getCurrentLayoutOffset();
    return shownClassesRef.current.map(classItem => {
      const left = classItem.x + layoutOffsetX;
      const top = classItem.y + layoutOffsetY;
      return {
        id: classItem.id,
        left,
        top,
        right: left + UML_CLASS_BOX_WIDTH,
        bottom: top + heightOf(classItem),
      };
    });
  }, [getCurrentLayoutOffset, heightOf]);

  const onStart = useCallback((additive: boolean) => {
    flushPendingEdit();
    if (additive) return;
    // A press on the empty canvas deselects everything, like in Figma.
    cancelEdit();
    setSelectedClassIds([]);
    setSelectedRelId(null);
  }, [cancelEdit, flushPendingEdit, setSelectedClassIds, setSelectedRelId]);

  const onSelectionChange = useCallback((classIds: string[]) => {
    setSelectedClassIds(previousIds => (
      previousIds.length === classIds.length
        && previousIds.every((id, index) => id === classIds[index])
        ? previousIds
        : classIds
    ));
    if (classIds.length > 0) setSelectedRelId(null);
  }, [setSelectedClassIds, setSelectedRelId]);

  return useUmlSelectionBox({ ...selectionBoxOptions, getClassRects, onStart, onSelectionChange });
}
