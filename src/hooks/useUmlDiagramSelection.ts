import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import {
  applyClassSelectionUpdate,
  toggleClassInSelection,
} from '../components/canvas/umlClassSelection';

/**
 * Selected classes and relationship of the UML diagram. Only one edit panel is open at a time:
 * selecting a class closes the relationship panel and vice versa. Updater functions only remap
 * or clear the current selection, so they never close the other panel.
 */
export function useUmlDiagramSelection() {
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const selectedClassIdsRef = useRef(selectedClassIds);
  selectedClassIdsRef.current = selectedClassIds;
  const [selectedRelId, setSelectedRelId] = useState<string | null>(null);
  // The edit panel and inline editing work on a single class, so they only
  // see a selected class when exactly one class is selected.
  const selectedClassId = selectedClassIds.length === 1 ? selectedClassIds[0] : null;

  const selectClass = useCallback((next: React.SetStateAction<string | null>) => {
    setSelectedClassIds(previousIds => applyClassSelectionUpdate(previousIds, next));
    if (typeof next === 'string') setSelectedRelId(null);
  }, []);
  const toggleClassSelection = useCallback((classId: string) => {
    setSelectedClassIds(previousIds => toggleClassInSelection(previousIds, classId));
    setSelectedRelId(null);
  }, []);
  const getSelectedClassIds = useCallback(() => selectedClassIdsRef.current, []);
  const selectClasses = useCallback((classIds: string[]) => {
    setSelectedClassIds(classIds);
    setSelectedRelId(null);
  }, []);
  const selectRelationship = useCallback((next: React.SetStateAction<string | null>) => {
    setSelectedRelId(next);
    if (typeof next === 'string') setSelectedClassIds([]);
  }, []);

  return {
    selectedClassIds,
    setSelectedClassIds,
    selectedClassId,
    selectedRelId,
    setSelectedRelId,
    selectClass,
    toggleClassSelection,
    getSelectedClassIds,
    selectClasses,
    selectRelationship,
  };
}
