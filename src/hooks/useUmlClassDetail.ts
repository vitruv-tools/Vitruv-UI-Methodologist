import { useCallback, useState } from 'react';
import {
  resolveUmlClassDetail,
  toggleUmlClassCollapsed,
  type UmlClassDetail,
  type UmlClassDetailOverrides,
} from '../components/canvas/umlClassDetail';
import { getUmlClassBoxHeight } from '../components/canvas/umlDiagramLayoutGeometry';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

export interface UseUmlClassDetailResult {
  detailLevel: UmlClassDetail;
  /** Change the level for all classes; per-class collapse states are reset. */
  setDetailLevel: (level: UmlClassDetail) => void;
  detailOf: (classId: string) => UmlClassDetail;
  /** Box height for the class's current level of detail. */
  heightOf: (classItem: UmlDiagramClass) => number;
  toggleClassCollapsed: (classId: string) => void;
  /** True after box sizes changed, until the diagram is arranged again. */
  boxSizesChanged: boolean;
  clearBoxSizesChanged: () => void;
}

/**
 * Diagram-wide and per-class level of detail of UML class boxes. `interactive` tells whether the
 * boxes show their "Add" rows, which changes their height.
 */
export function useUmlClassDetail(interactive = true): UseUmlClassDetailResult {
  const [detailLevel, setDetailLevel] = useState<UmlClassDetail>('all');
  const [overrides, setOverrides] = useState<UmlClassDetailOverrides>({});
  const [boxSizesChanged, setBoxSizesChanged] = useState(false);

  const changeDetailLevel = useCallback((level: UmlClassDetail) => {
    if (level !== detailLevel) setBoxSizesChanged(true);
    setDetailLevel(level);
    setOverrides({});
  }, [detailLevel]);

  const detailOf = useCallback(
    (classId: string) => resolveUmlClassDetail(classId, detailLevel, overrides),
    [detailLevel, overrides],
  );

  const heightOf = useCallback(
    (classItem: UmlDiagramClass) => getUmlClassBoxHeight(classItem, detailOf(classItem.id), interactive),
    [detailOf, interactive],
  );

  const toggleClassCollapsed = useCallback((classId: string) => {
    setOverrides(previous => toggleUmlClassCollapsed(previous, classId, detailLevel));
  }, [detailLevel]);

  const clearBoxSizesChanged = useCallback(() => setBoxSizesChanged(false), []);

  return {
    detailLevel,
    setDetailLevel: changeDetailLevel,
    detailOf,
    heightOf,
    toggleClassCollapsed,
    boxSizesChanged,
    clearBoxSizesChanged,
  };
}
