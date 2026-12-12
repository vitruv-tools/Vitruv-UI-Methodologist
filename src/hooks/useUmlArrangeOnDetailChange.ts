import { useEffect, useRef } from 'react';
import type { UmlClassDetail } from '../components/canvas/umlClassDetail';

/**
 * Arranges the diagram again when the level of detail changes. All boxes change their height,
 * so the routed edges of the last layout no longer fit and would fall back to straight lines.
 * Runs after the render, so the layout already uses the new box heights.
 */
export function useUmlArrangeOnDetailChange(detailLevel: UmlClassDetail, arrange: () => void): void {
  const previousLevelRef = useRef(detailLevel);
  const arrangeRef = useRef(arrange);
  arrangeRef.current = arrange;

  useEffect(() => {
    if (previousLevelRef.current === detailLevel) return;
    previousLevelRef.current = detailLevel;
    arrangeRef.current();
  }, [detailLevel]);
}
