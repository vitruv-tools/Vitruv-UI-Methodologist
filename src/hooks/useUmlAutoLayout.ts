import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { UML_CLASS_BOX_WIDTH } from '../components/canvas/umlDiagramClassMetrics';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';
import type { UMLRelationship } from '../utils/ecoreToUml';
import {
  buildUmlEdgeRoutes,
  loadUmlEdgeRoutes,
  saveUmlEdgeRoutes,
  type UmlBoxRect,
  type UmlEdgeRouteMap,
} from '../utils/umlEdgeRoutes';
import { computeUmlElkLayout } from '../utils/umlElkLayout';

/** `initial` lays out a diagram without saved positions; `user` is the toolbar "Arrange". */
export type UmlAutoLayoutMode = 'initial' | 'user';

export interface UseUmlAutoLayoutOptions {
  classesRef: RefObject<UmlDiagramClass[]>;
  relationshipsRef: RefObject<UMLRelationship[]>;
  setClasses: Dispatch<SetStateAction<UmlDiagramClass[]>>;
  /** Records an undo step before a user-triggered layout changes positions. */
  recordChange: () => void;
  /** Height of a class box as currently shown (depends on the level of detail). */
  getBoxHeight: (classItem: UmlDiagramClass) => number;
  /** Group (e.g. EPackage path) a class is laid out in; undefined lays out a flat diagram. */
  getGroupPath?: (classItem: UmlDiagramClass) => readonly string[] | undefined;
  fileName?: string;
  layoutScopeId: string;
  /** Called after new positions were applied, e.g. to fit the diagram into view. */
  onLayoutApplied: (classes: UmlDiagramClass[], mode: UmlAutoLayoutMode) => void;
}

export interface UseUmlAutoLayoutResult {
  arranging: boolean;
  layoutError: string;
  edgeRoutes: UmlEdgeRouteMap;
  /**
   * Lay out `classes` with `relationships` (both default to the current ones). Resolves to
   * true when the new positions were applied.
   */
  arrange: (
    mode: UmlAutoLayoutMode,
    classes?: UmlDiagramClass[],
    relationships?: UMLRelationship[],
  ) => Promise<boolean>;
  /** Load the routes saved together with the class positions. */
  reloadEdgeRoutes: () => void;
  /** Save the current routes together with the class positions. */
  persistEdgeRoutes: () => void;
  clearEdgeRoutes: () => void;
}

function diagramOrigin(classes: readonly UmlDiagramClass[]): { x: number; y: number } {
  return {
    x: Math.min(...classes.map(classItem => classItem.x)),
    y: Math.min(...classes.map(classItem => classItem.y)),
  };
}

/** True when both lists hold the same classes at the same positions. */
function haveSamePositions(
  a: readonly UmlDiagramClass[],
  b: readonly UmlDiagramClass[],
): boolean {
  return a.length === b.length && a.every((classItem, index) => (
    classItem.id === b[index].id && classItem.x === b[index].x && classItem.y === b[index].y
  ));
}

function layoutErrorMessage(error: unknown): string {
  const detail = error instanceof Error && error.message ? ` ${error.message}` : '';
  return `Could not arrange the diagram.${detail}`;
}

export function useUmlAutoLayout({
  classesRef,
  relationshipsRef,
  setClasses,
  recordChange,
  getBoxHeight,
  getGroupPath,
  fileName,
  layoutScopeId,
  onLayoutApplied,
}: UseUmlAutoLayoutOptions): UseUmlAutoLayoutResult {
  const [arranging, setArranging] = useState(false);
  const [layoutError, setLayoutError] = useState('');
  const [edgeRoutes, setEdgeRoutes] = useState<UmlEdgeRouteMap>({});
  const edgeRoutesRef = useRef(edgeRoutes);
  edgeRoutesRef.current = edgeRoutes;
  const runRef = useRef(0);
  // Read through a ref so `arrange` keeps its identity: callers (e.g. reloading the diagram)
  // depend on it, and box heights change with the level of detail.
  const callbacksRef = useRef({ getBoxHeight, getGroupPath, recordChange, onLayoutApplied });
  callbacksRef.current = { getBoxHeight, getGroupPath, recordChange, onLayoutApplied };
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const arrange = useCallback(async (
    mode: UmlAutoLayoutMode,
    classes?: UmlDiagramClass[],
    relationshipsOverride?: UMLRelationship[],
  ): Promise<boolean> => {
    const { getBoxHeight, getGroupPath, recordChange, onLayoutApplied } = callbacksRef.current;
    const startClasses = classes ?? classesRef.current ?? [];
    const relationships = relationshipsOverride ?? relationshipsRef.current ?? [];
    if (startClasses.length === 0) return false;
    runRef.current += 1;
    const run = runRef.current;
    setArranging(true);
    setLayoutError('');
    try {
      const result = await computeUmlElkLayout(
        startClasses.map(classItem => ({
          id: classItem.id,
          width: UML_CLASS_BOX_WIDTH,
          height: getBoxHeight(classItem),
          groupPath: getGroupPath?.(classItem),
        })),
        relationships,
        { origin: diagramOrigin(startClasses) },
      );
      // Drop the result when a newer layout started or the diagram changed in the meantime.
      if (run !== runRef.current || !mountedRef.current) return false;
      const currentClasses = classesRef.current ?? [];
      if (!haveSamePositions(currentClasses, startClasses)) return false;
      if (mode === 'user') recordChange();
      const next = currentClasses.map(classItem => {
        const position = result.positions.get(classItem.id);
        return position ? { ...classItem, x: position.x, y: position.y } : classItem;
      });
      const byId = new Map(next.map(classItem => [classItem.id, classItem]));
      const rectOf = (classId: string): UmlBoxRect | undefined => {
        const classItem = byId.get(classId);
        if (!classItem) return undefined;
        return {
          x: classItem.x,
          y: classItem.y,
          width: UML_CLASS_BOX_WIDTH,
          height: getBoxHeight(classItem),
        };
      };
      setEdgeRoutes(buildUmlEdgeRoutes(relationships, result.routes, rectOf));
      setClasses(next);
      onLayoutApplied(next, mode);
      return true;
    } catch (error: unknown) {
      if (run === runRef.current && mountedRef.current) setLayoutError(layoutErrorMessage(error));
      return false;
    } finally {
      if (run === runRef.current && mountedRef.current) setArranging(false);
    }
  }, [classesRef, relationshipsRef, setClasses]);

  const reloadEdgeRoutes = useCallback(() => {
    setEdgeRoutes(fileName ? loadUmlEdgeRoutes(layoutScopeId, fileName) : {});
  }, [fileName, layoutScopeId]);

  const persistEdgeRoutes = useCallback(() => {
    if (!fileName) return;
    saveUmlEdgeRoutes(layoutScopeId, fileName, edgeRoutesRef.current);
  }, [fileName, layoutScopeId]);

  const clearEdgeRoutes = useCallback(() => {
    runRef.current += 1;
    setArranging(false);
    setEdgeRoutes({});
  }, []);

  return {
    arranging,
    layoutError,
    edgeRoutes,
    arrange,
    reloadEdgeRoutes,
    persistEdgeRoutes,
    clearEdgeRoutes,
  };
}
