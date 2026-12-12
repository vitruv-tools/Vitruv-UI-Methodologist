import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { computeUmlFocusRect } from '../utils/umlClassLayout';
import { getUmlDiagramLayoutMetrics } from '../components/canvas/umlDiagramLayoutGeometry';
import { UML_CLASS_BOX_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';
import type { UmlDiagramRect } from './useUmlDiagramViewport';

export interface UseUmlDiagramNavigationOptions {
  classesRef: React.RefObject<UmlDiagramClass[]>;
  /** Classes left after filters and focus. */
  visibleClasses: UmlDiagramClass[];
  /** Increases when a focus view got its own layout; the view then zooms to it. */
  layoutRevision?: number;
  heightOf: (classItem: UmlDiagramClass) => number;
  getSelectedClassIds: () => string[];
  selectClass: (classId: string) => void;
  focusOnClasses: (classIds: string[]) => void;
  exitFocus: () => void;
  /** Expand collapsed packages that hide the class. */
  revealClass: (classId: string) => void;
  zoomToRect: (rect: UmlDiagramRect, maxScale?: number) => void;
}

/** Focus on the selection and jump to a class found by name, zooming to what is shown. */
export function useUmlDiagramNavigation({
  classesRef,
  visibleClasses,
  layoutRevision = 0,
  heightOf,
  getSelectedClassIds,
  selectClass,
  focusOnClasses,
  exitFocus,
  revealClass,
  zoomToRect,
}: UseUmlDiagramNavigationOptions) {
  const visibleClassesRef = useRef(visibleClasses);
  visibleClassesRef.current = visibleClasses;

  /** Zoom to the classes shown once a focus view was rendered. */
  const pendingFocusZoomRef = useRef(false);
  const handleFocusSelection = useCallback(() => {
    const classIds = getSelectedClassIds();
    if (classIds.length === 0) return;
    pendingFocusZoomRef.current = true;
    focusOnClasses(classIds);
  }, [focusOnClasses, getSelectedClassIds]);
  useEffect(() => {
    if (!pendingFocusZoomRef.current) return;
    pendingFocusZoomRef.current = false;
    zoomToRect(getUmlDiagramLayoutMetrics(visibleClasses, null, heightOf));
  }, [visibleClasses, heightOf, zoomToRect]);
  // Only a new focus layout zooms; moving classes within it does not.
  const zoomedRevisionRef = useRef(0);
  useEffect(() => {
    if (layoutRevision === zoomedRevisionRef.current) return;
    zoomedRevisionRef.current = layoutRevision;
    zoomToRect(getUmlDiagramLayoutMetrics(visibleClasses, null, heightOf));
  }, [layoutRevision, visibleClasses, heightOf, zoomToRect]);

  const handleSearchSelect = useCallback((classId: string) => {
    const classItem = classesRef.current.find(c => c.id === classId);
    if (!classItem) return;
    if (!visibleClassesRef.current.some(c => c.id === classId)) exitFocus();
    revealClass(classId);
    selectClass(classId);
    zoomToRect(
      computeUmlFocusRect([classItem], { boxWidth: UML_CLASS_BOX_WIDTH, boxHeight: heightOf, padding: 0 }),
      1,
    );
  }, [classesRef, exitFocus, heightOf, revealClass, selectClass, zoomToRect]);

  return { handleFocusSelection, handleSearchSelect };
}
