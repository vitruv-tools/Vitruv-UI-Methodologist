import { useState, useRef, useCallback, useEffect, useMemo, forwardRef, useImperativeHandle, type FocusEvent, type PointerEvent } from 'react';
import { ecoreToUml, UMLRelationship, UMLModel } from '../../utils/ecoreToUml';
import { saveMetaModelEcore } from '../../utils/saveMetaModelEcore';
import { umlSemanticSnapshot, umlToEcore } from '../../utils/umlToEcore';
import { validateUmlModel, type UmlValidationTarget } from '../../utils/umlValidation';
import type { UmlEditSnapshot } from '../../hooks/useUmlEditHistory';
import { useUmlDiagramUndo } from '../../hooks/useUmlDiagramUndo';
import { useUmlSharedUndo } from '../../hooks/useUmlSharedUndo';
import { useUmlDiagramSelection } from '../../hooks/useUmlDiagramSelection';
import {
  applyLayoutToUmlClasses,
  hasSavedUmlLayout,
  loadUmlLayout,
  positionsFromUmlClasses,
  umlClassLayoutKey,
  type UmlPositionMap,
} from '../../utils/umlLayoutStorage';
import { assignParallelRelMeta } from '../../utils/umlClassLayout';
import { UMLDiagramMinimap } from './UMLDiagramMinimap';
import { UMLDiagramToolbar } from './UMLDiagramToolbar';
import { UMLDiagramViewControls } from './UMLDiagramViewControls';
import { WORKSPACE_DOT_BACKGROUND } from './umlDiagramTheme';
import {
  UMLDiagramConnectBanner,
  UMLDiagramEmptyState,
  UMLDiagramLoadingState,
  UMLDiagramReadOnlyBanner,
  UMLDiagramSaveMessageBanner,
  UMLDiagramSelectionBox,
  UMLDiagramSelectionCountBanner,
  UMLDiagramValidationBanner,
} from './UMLDiagramStatusOverlays';
import { ClassEditPanel, RelationshipEditPanel } from './UMLDiagramEditPanels';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { UmlDeletedMenu } from './UmlDeletedActions';
import { UMLDiagramClassBoxes } from './UMLDiagramClassBoxes';
import {
  UMLRelationshipBaseLayer,
  UMLRelationshipOverlayLayers,
} from './UMLRelationshipLayers';
import type { UmlDiagramClass, UmlDiagramEditState } from './umlDiagramTypes';
import type { UmlDiagramRelationshipLayout } from './umlDiagramLayoutGeometry';
import { UML_CLASS_BOX_WIDTH } from './umlDiagramClassMetrics';
import { useUmlDiagramViewport } from '../../hooks/useUmlDiagramViewport';
import { useUmlRelationshipLayers } from '../../hooks/useUmlRelationshipLayers';
import { useUmlDiagramPrimaryEditing } from '../../hooks/useUmlDiagramPrimaryEditing';
import { useUmlClassNameRules } from '../../hooks/useUmlClassNameRules';
import { useUmlDiagramInteraction } from '../../hooks/useUmlDiagramInteraction';
import { useUmlDiagramSelectionBox } from '../../hooks/useUmlDiagramSelectionBox';
import { useUmlClassClipboard } from '../../hooks/useUmlClassClipboard';
import { useUmlAutoLayout, type UmlAutoLayoutMode } from '../../hooks/useUmlAutoLayout';
import { useUmlClassDetail } from '../../hooks/useUmlClassDetail';
import { useUmlArrangeOnDetailChange } from '../../hooks/useUmlArrangeOnDetailChange';
import { useUmlDiagramFocus } from '../../hooks/useUmlDiagramFocus';
import { useUmlFocusLayout } from '../../hooks/useUmlFocusLayout';
import { getUmlZoomTier } from './umlClassDetail';
import { useUmlClassGroups } from '../../hooks/useUmlClassGroups';
import { useUmlDiagramNavigation } from '../../hooks/useUmlDiagramNavigation';
import { useUmlSharedDocument, type UmlSharedDocument } from '../../hooks/useUmlSharedDocument';
import type { Awareness } from 'y-protocols/awareness';
import { RemoteCursors } from '../flow/canvas/RemoteCursors';
import { useLocalUmlPresence, useRemoteUmlPresence } from '../../collaboration/useUmlPresence';
import { UML_SELECTION_FIELD, type UmlEditing } from '../../collaboration/umlPresence';
import { groupRemoteUmlEditing } from './UmlRemotePresenceMarks';
import { UMLPackageFrames, packageNodeToDiagramClass } from './UMLPackageGroups';
import {
  getDiagramCursor,
  getSaveButtonTitle,
  hasMovedClasses,
  focusMemberRow,
  isCanvasWheelTarget,
  isClassBoxEditControl,
  isEmptyCanvasTarget,
  isPastePositionTarget,
  saveWorkspaceEcore,
  swappedRelationshipEnds,
  SAVE_MESSAGE_DURATION_MS,
  type UmlDiagramSaveContext,
} from './umlDiagramCanvasHelpers';

export { WORKSPACE_DOT_BACKGROUND };
export type { UmlDiagramSaveContext, UmlDiagramSaveTarget } from './umlDiagramCanvasHelpers';

// ── UMLDiagram ────────────────────────────────────────────────────────────────

export interface UMLDiagramHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitToView: () => void;
  /** Persist pan/zoom. Class positions are only saved by `save()`. */
  flushLayout: () => void;
  /** Re-apply saved class positions, e.g. after another view of the same diagram saved them. */
  reloadLayout: () => void;
  getModel: () => UMLModel;
  isDirty: () => boolean;
  save: () => Promise<void>;
  reload: (ecoreContent: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /** Cancel connect mode / clear selection. Returns true if handled. */
  tryEscape: () => boolean;
}

interface UMLDiagramProps {
  ecoreContent: string;
  fileName?: string;
  layoutScopeId?: string;
  /** When false, diagram is view-only (no create/delete/edit). Defaults to true. */
  interactive?: boolean;
  /** When set, enables persisting semantic UML edits back to the metamodel ecore file. */
  saveContext?: UmlDiagramSaveContext;
  /**
   * In a project: the diagram shows the metamodel's entries in the shared document instead of
   * `ecoreContent`, and writes every edit into them right away. There is no Save, and
   * undo only takes back this user's own changes.
   */
  shared?: UmlSharedDocument;
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Live state of the project's users. With it, UML cursors and editing marks are shown. */
  awareness?: Awareness | null;
  /** The name shown with this user's cursor to the others. */
  cursorName?: string;
}

export const UMLDiagram = forwardRef<UMLDiagramHandle, UMLDiagramProps>(({
  ecoreContent,
  fileName,
  layoutScopeId = 'default',
  interactive: interactiveProp = true,
  saveContext,
  shared,
  onHistoryChange,
  awareness = null,
  cursorName = 'User',
}, ref) => {
  const parsed = useMemo(() => {
    const model = ecoreToUml(ecoreContent);
    return {
      ...model,
      classes: model.classes.map(c => ({ ...c, operations: c.operations ?? [] })),
    };
  }, [ecoreContent]);
  // A shared diagram starts empty and shows the document's entries once they are read.
  const [classes, setClasses] = useState<UmlDiagramClass[]>(() => {
    if (shared) return [];
    const base = fileName ? applyLayoutToUmlClasses(layoutScopeId, fileName, parsed.classes) : parsed.classes;
    return base.map(c => ({ ...c, operations: c.operations ?? [] }));
  });
  const [relationships, setRelationships] = useState<UMLRelationship[]>(() => (shared ? [] : parsed.relationships));
  const classesRef = useRef(classes);
  classesRef.current = classes;
  const relationshipsRef = useRef(relationships);
  relationshipsRef.current = relationships;
  // Set once the layout functions exist, further down.
  const sharedLoadedRef = useRef({
    withSavedLayout: () => {},
    withoutLayout: (_classes: UmlDiagramClass[], _relationships: UMLRelationship[]) => {},
  });
  /** Classes this user is dragging in a shared diagram; remote positions leave them alone. */
  const draggingIdsRef = useRef<ReadonlySet<string>>(new Set());
  const {
    view: sharedView,
    history: sharedHistory,
    undo: undoShared,
    redo: redoShared,
    moveClasses: moveSharedClasses,
    endDrag: endSharedDrag,
    seedPositions: seedSharedPositions,
  } = useUmlSharedDocument({
    shared,
    classes,
    relationships,
    classesRef,
    relationshipsRef,
    setClasses,
    setRelationships,
    draggingIdsRef,
    onLoadedWithSavedLayout: () => sharedLoadedRef.current.withSavedLayout(),
    onLoadedWithoutLayout: (loadedClasses, loadedRelationships) => (
      sharedLoadedRef.current.withoutLayout(loadedClasses, loadedRelationships)
    ),
  });
  // A shared diagram can only be edited while the document lets this user edit it.
  const interactive = umlPanelInteractive(interactiveProp, shared, sharedView?.editable);
  const classDetail = useUmlClassDetail(interactive);
  const { heightOf } = classDetail;
  const [originalEcore, setOriginalEcore] = useState(ecoreContent);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const initialSnapshotRef = useRef('');
  /** Class positions as last loaded or saved; moving away from them makes the diagram dirty. */
  const savedPositionsRef = useRef<UmlPositionMap>(positionsFromUmlClasses(classes));
  const skipNextEcoreResetRef = useRef(false);
  const rels = useMemo(
    () => assignParallelRelMeta(relationships) as UmlDiagramRelationshipLayout[],
    [relationships],
  );
  const {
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
  } = useUmlDiagramSelection();
  const focusView = useUmlDiagramFocus({ classes, relationships: rels, selectedClassIds });
  const focusLayout = useUmlFocusLayout({
    focusActive: Boolean(focusView.focus),
    typeFilterActive: focusView.typeFilterActive,
    visibleClasses: focusView.visibleClasses,
    visibleRelationships: focusView.visibleRelationships,
    allRelationships: relationships,
    heightOf,
    getSelectedClassIds,
  });
  const groups = useUmlClassGroups({
    classes,
    relationships: rels,
    visibleClasses: focusLayout.classes,
    visibleRelationships: focusView.visibleRelationships,
    boxWidth: UML_CLASS_BOX_WIDTH,
    heightOf,
  });
  /** Shown classes plus collapsed packages: everything drawn as a box. */
  const displayClasses = useMemo(
    () => [...groups.shownClasses, ...groups.packageNodes.map(packageNodeToDiagramClass)],
    [groups.shownClasses, groups.packageNodes],
  );
  const [connectMode, setConnectMode] = useState(false);
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const resetInteractionState = useCallback(() => {
    setSelectedClassIds([]);
    setSelectedRelId(null);
    setConnectMode(false);
    setConnectSourceId(null);
  }, [setSelectedClassIds, setSelectedRelId]);
  const flushPendingEditRef = useRef<() => void>(() => {});
  const cancelPrimaryEditRef = useRef<() => void>(() => {});
  const persistViewportLayoutRef = useRef<
  (classesOverride?: UmlDiagramClass[]) => void
  >(() => {});

  const handleHistoryStep = useCallback(() => {
    cancelPrimaryEditRef.current();
    resetInteractionState();
  }, [resetInteractionState]);
  const applySnapshot = useCallback((snapshot: UmlEditSnapshot) => {
    setClasses(snapshot.classes);
    setRelationships(snapshot.relationships);
    handleHistoryStep();
  }, [handleHistoryStep]);
  const isShared = Boolean(shared);
  const snapshotUndo = useUmlDiagramUndo({
    // In a project, undoing a snapshot would take back what others did meanwhile.
    interactive: interactive && !shared,
    classesRef,
    relationshipsRef,
    applySnapshot,
    onHistoryChange: snapshotHistoryListener(isShared, onHistoryChange),
  });
  const { recordChange, clearHistory } = snapshotUndo;
  const sharedUndo = useUmlSharedUndo({
    enabled: isShared,
    interactive,
    history: sharedHistory,
    undo: undoShared,
    redo: redoShared,
    onStep: handleHistoryStep,
    onHistoryChange,
  });
  const { historyCanUndo, historyCanRedo, handleUndo, handleRedo } = umlUndoControls(isShared, sharedUndo, snapshotUndo);

  const getModel = useCallback((): UMLModel => ({
    classes: classesRef.current,
    relationships: relationshipsRef.current,
  }), []);

  // ── automatic layout ───────────────────────────────────────────────────────
  /** Fit the diagram into view once the positions from an automatic layout are rendered. */
  const pendingFitRef = useRef(false);
  const handleLayoutApplied = useCallback((
    laidOutClasses: UmlDiagramClass[],
    mode: UmlAutoLayoutMode,
  ) => {
    // A diagram without saved positions is laid out on load; that is not an unsaved change.
    if (mode === 'initial') savedPositionsRef.current = positionsFromUmlClasses(laidOutClasses);
    pendingFitRef.current = true;
    // In a project the first layout is stored so everyone sees the same, and Arrange moves
    // the classes for everyone.
    if (shared) {
      if (mode === 'initial') seedSharedPositions(laidOutClasses);
      else moveSharedClasses(laidOutClasses);
    }
  }, [moveSharedClasses, seedSharedPositions, shared]);
  const {
    arranging,
    layoutError,
    edgeRoutes,
    arrange,
    reloadEdgeRoutes,
    persistEdgeRoutes,
    clearEdgeRoutes,
  } = useUmlAutoLayout({
    classesRef,
    relationshipsRef,
    setClasses,
    recordChange,
    getBoxHeight: heightOf,
    getGroupPath: groups.getGroupPath,
    fileName,
    layoutScopeId,
    onLayoutApplied: handleLayoutApplied,
  });
  // A shared diagram uses the document's class positions, or is laid out if there are none.
  // Edge routes stay this browser's own.
  sharedLoadedRef.current = {
    withSavedLayout: reloadEdgeRoutes,
    withoutLayout: (loadedClasses, loadedRelationships) => {
      clearEdgeRoutes();
      void arrange('initial', loadedClasses, loadedRelationships);
    },
  };

  const resetFromEcore = useCallback((content: string, preserveLivePositions = false) => {
    const livePositions = preserveLivePositions
      ? positionsFromUmlClasses(classesRef.current)
      : null;
    const next = ecoreToUml(content);
    let baseClasses = fileName
      ? applyLayoutToUmlClasses(layoutScopeId, fileName, next.classes)
      : next.classes;
    if (livePositions) {
      baseClasses = baseClasses.map(c => {
        const live = livePositions[umlClassLayoutKey(c)];
        return live ? { ...c, x: live.x, y: live.y } : c;
      });
    }
    const nextClasses = baseClasses.map(c => ({ ...c, operations: c.operations ?? [] }));
    setOriginalEcore(content);
    setClasses(nextClasses);
    setRelationships(next.relationships);
    resetInteractionState();
    cancelPrimaryEditRef.current();
    initialSnapshotRef.current = umlSemanticSnapshot({
      classes: baseClasses,
      relationships: next.relationships,
    });
    savedPositionsRef.current = positionsFromUmlClasses(baseClasses);
    setSaveMessage('');
    if (preserveLivePositions && fileName) {
      persistViewportLayoutRef.current(baseClasses);
      persistEdgeRoutes();
    }
    if (!preserveLivePositions) {
      if (fileName && hasSavedUmlLayout(layoutScopeId, fileName)) {
        reloadEdgeRoutes();
      } else {
        clearEdgeRoutes();
        void arrange('initial', nextClasses, next.relationships);
      }
    }
    clearHistory();
  }, [
    fileName,
    layoutScopeId,
    clearHistory,
    resetInteractionState,
    persistEdgeRoutes,
    reloadEdgeRoutes,
    clearEdgeRoutes,
    arrange,
  ]);

  // Re-apply saved layout when ecore content or file changes
  useEffect(() => {
    if (shared) return;
    if (skipNextEcoreResetRef.current) {
      skipNextEcoreResetRef.current = false;
      return;
    }
    resetFromEcore(ecoreContent);
  }, [ecoreContent, fileName, layoutScopeId, resetFromEcore, shared]);

  // ── viewport (pan + zoom) ──────────────────────────────────────────────────
  // A mouse-down on the free canvas (or anywhere else) commits the open inline
  // edit; one in the edit's own fields or on an add button must keep it open.
  const handleBeforeCanvasPan = useCallback((event: MouseEvent) => {
    if (isClassBoxEditControl(event.target)) return;
    flushPendingEditRef.current();
  }, []);
  // A selection box starts on the same left-button drag, so when editing the
  // canvas only pans with the middle mouse button (or two-finger scroll).
  const selectionBoxEnabled = interactive && !connectMode;
  const selectionBoxEnabledRef = useRef(selectionBoxEnabled);
  selectionBoxEnabledRef.current = selectionBoxEnabled;
  const isCanvasPanBlocked = useCallback(
    (event: MouseEvent) => selectionBoxEnabledRef.current && event.button !== 1,
    [],
  );
  const isCanvasPanTarget = useCallback(
    (target: EventTarget | null) => isEmptyCanvasTarget(target as HTMLElement),
    [],
  );
  const {
    containerRef,
    vx,
    vy,
    vscale,
    panning,
    layout: { totalW, totalH, offsetX, offsetY },
    zoomIn,
    zoomOut,
    fitToView,
    zoomToRect,
    clientToDiagram,
    handleMinimapPan,
    persistLayout,
    persistViewport,
    getCurrentViewport,
    restoreViewportAfterReload,
    getCurrentLayoutOffset,
  } = useUmlDiagramViewport({
    classes: displayClasses,
    allClasses: classes,
    diagramIdentity: ecoreContent,
    fileName,
    layoutScopeId,
    onBeforePan: handleBeforeCanvasPan,
    isPanBlocked: isCanvasPanBlocked,
    isPanTarget: isCanvasPanTarget,
    isWheelTarget: isCanvasWheelTarget,
    getBoxHeight: groups.displayHeightOf,
    hasSavedLayout: shared ? (sharedView?.positions.size ?? 0) > 0 : undefined,
  });
  persistViewportLayoutRef.current = persistLayout;

  const classNameRules = useUmlClassNameRules(originalEcore, setSaveMessage);
  const editing = useUmlDiagramPrimaryEditing({
    ...classNameRules,
    classes,
    relationships,
    setClasses,
    setRelationships,
    setSelectedClassId: selectClass,
    setSelectedRelationshipId: selectRelationship,
    setConnectSourceId,
    recordChange,
    containerRef,
    getCurrentViewport,
    getCurrentLayoutOffset,
    getSelectedClassIds,
    keepDeleted: Boolean(shared),
    onClassMoved: shared
      ? (moved, movedIds) => {
        draggingIdsRef.current = movedIds;
        moveSharedClasses(moved, { dragging: true });
      }
      : undefined,
  });
  const {
    edit,
    cancelEdit,
    flushPendingEdit,
    addClass,
    deleteClass,
    deleteClasses,
    updateClass,
    getInheritanceParentIds,
    addInheritanceParent,
    removeInheritanceParent,
    addRelationship,
    deleteRelationship,
    updateRelationship,
  } = editing;
  flushPendingEditRef.current = flushPendingEdit;
  // In a focus view with its own layout, dragging moves classes in that view only.
  const classBoxEditing = useMemo(() => {
    if (focusLayout.active) {
      return { ...editing, beginClassDrag: focusLayout.beginDrag, moveClass: focusLayout.moveClass, finishClassDrag: focusLayout.beginDrag };
    }
    if (!shared) return editing;
    return {
      ...editing,
      finishClassDrag: () => {
        draggingIdsRef.current = new Set();
        endSharedDrag();
        editing.finishClassDrag();
      },
    };
  }, [editing, focusLayout.active, focusLayout.beginDrag, focusLayout.moveClass, endSharedDrag, shared]);
  cancelPrimaryEditRef.current = cancelEdit;

  const {
    handleToggleConnect,
    handleClassSelect,
    handleRelationshipClick,
    handleDeleteSelected,
    handleRelationshipBackgroundClick,
    tryEscape,
  } = useUmlDiagramInteraction({
    interactive,
    classCount: classes.length,
    containerRef,
    isEmptyCanvasTarget,
    relationships,
    selectedClassId,
    setSelectedClassId: selectClass,
    selectedClassIds,
    toggleClassSelection,
    selectedRelationshipId: selectedRelId,
    setSelectedRelationshipId: selectRelationship,
    connectMode,
    setConnectMode,
    connectSourceId,
    setConnectSourceId,
    editActive: Boolean(edit),
    flushPendingEdit,
    cancelEdit,
    addRelationship,
    updateRelationship,
    deleteRelationship,
    deleteClass,
    deleteClasses,
    handleUndo,
    handleRedo,
  });

  // ── selection box ──────────────────────────────────────────────────────────
  const { selectionBox } = useUmlDiagramSelectionBox({
    containerRef,
    enabled: selectionBoxEnabled,
    classCount: classes.length,
    isStartTarget: isCanvasPanTarget,
    clientToDiagram,
    getSelectedClassIds,
    shownClasses: groups.shownClasses,
    heightOf,
    getCurrentLayoutOffset,
    flushPendingEdit,
    cancelEdit,
    setSelectedClassIds,
    setSelectedRelId,
  });


  // ── copy / paste / duplicate ───────────────────────────────────────────────
  const clientToClassPosition = useCallback((clientX: number, clientY: number) => {
    const point = clientToDiagram(clientX, clientY);
    const { offsetX: layoutOffsetX, offsetY: layoutOffsetY } = getCurrentLayoutOffset();
    return { x: point.x - layoutOffsetX, y: point.y - layoutOffsetY };
  }, [clientToDiagram, getCurrentLayoutOffset]);
  useUmlClassClipboard({
    interactive,
    containerRef,
    classCount: classes.length,
    getModel,
    getSelectedClassIds,
    recordChange,
    setClasses,
    setRelationships,
    selectClasses,
    clientToClassPosition,
    isPastePositionTarget,
  });

  // Rendering asks on every pan step; the snapshot is only computed again when the model changed.
  const semanticSnapshot = useMemo(() => umlSemanticSnapshot({ classes, relationships }), [classes, relationships]);
  const hasSemanticChanges = useCallback(() => semanticSnapshot !== initialSnapshotRef.current, [semanticSnapshot]);

  const isDirty = useCallback(() => {
    // A shared diagram is saved with every edit.
    if (shared) return false;
    return hasSemanticChanges()
      || hasMovedClasses(classesRef.current, savedPositionsRef.current);
  }, [hasSemanticChanges, shared]);

  const handleSave = useCallback(async () => {
    if (!saveContext || saving) return;
    const onlyClassesMoved = !hasSemanticChanges()
      && hasMovedClasses(classesRef.current, savedPositionsRef.current);
    if (onlyClassesMoved) {
      // Positions are stored locally; the ecore is unchanged, so nothing is sent to the backend.
      persistLayout();
      persistEdgeRoutes();
      savedPositionsRef.current = positionsFromUmlClasses(classesRef.current);
      clearHistory();
      setSaveMessage('Layout saved');
      setTimeout(() => setSaveMessage(''), SAVE_MESSAGE_DURATION_MS);
      return;
    }
    setSaving(true);
    setSaveMessage('');
    try {
      const result =
        saveContext.saveTarget === 'workspace'
          ? await saveWorkspaceEcore(saveContext, umlToEcore(getModel(), originalEcore, { fileName }))
          : await saveMetaModelEcore({
              metaModelId: saveContext.metaModelId,
              ecoreFileId: saveContext.ecoreFileId,
              modelName: saveContext.modelName,
              model: getModel(),
              originalEcore,
              metaModelMetadata: saveContext.metaModelMetadata,
            });
      resetFromEcore(result.ecoreContent, true);
      skipNextEcoreResetRef.current = true;
      saveContext.onSaved?.(result);
      setSaveMessage(saveContext.saveTarget === 'workspace' ? 'Saved to project' : 'Saved');
      clearHistory();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Save failed';
      setSaveMessage(message);
      saveContext.onError?.(message);
    } finally {
      setSaving(false);
      setTimeout(() => setSaveMessage(''), SAVE_MESSAGE_DURATION_MS);
    }
  }, [
    saveContext,
    saving,
    hasSemanticChanges,
    getModel,
    originalEcore,
    fileName,
    resetFromEcore,
    persistLayout,
    persistEdgeRoutes,
    clearHistory,
  ]);

  useEffect(() => {
    if (!pendingFitRef.current) return;
    pendingFitRef.current = false;
    fitToView();
  }, [classes, fitToView]);

  const { handleFocusSelection, handleSearchSelect } = useUmlDiagramNavigation({
    classesRef,
    visibleClasses: focusLayout.classes,
    layoutRevision: focusLayout.revision,
    heightOf,
    getSelectedClassIds,
    selectClass,
    focusOnClasses: focusView.focusOnClasses,
    exitFocus: focusView.exitFocus,
    revealClass: groups.revealClass,
    zoomToRect,
  });

  const handleArrange = useCallback(() => {
    flushPendingEdit();
    classDetail.clearBoxSizesChanged();
    groups.clearGroupingChanged();
    void arrange('user');
  }, [arrange, classDetail.clearBoxSizesChanged, groups.clearGroupingChanged, flushPendingEdit]);
  useUmlArrangeOnDetailChange(classDetail.detailLevel, handleArrange);

  // ── imperative handle ──────────────────────────────────────────────────────
  useImperativeHandle(ref, () => {
    return {
      zoomIn,
      zoomOut,
      fitToView,
      // Class positions of a shared diagram are in the document; only this browser's viewport and
      // edge routes are kept locally.
      flushLayout: shared
        ? () => {
          persistViewport();
          persistEdgeRoutes();
        }
        : persistViewport,
      reloadLayout: () => {
        if (!fileName || shared) return;
        savedPositionsRef.current = {
          ...savedPositionsRef.current,
          ...loadUmlLayout(layoutScopeId, fileName),
        };
        setClasses(previousClasses => applyLayoutToUmlClasses(
          layoutScopeId,
          fileName,
          previousClasses,
        ));
        reloadEdgeRoutes();
      },
      getModel,
      isDirty,
      save: handleSave,
      reload: (content: string) => {
        // A shared diagram shows the document, never a file.
        if (shared) return;
        skipNextEcoreResetRef.current = true;
        resetFromEcore(content, false);
        restoreViewportAfterReload();
      },
      undo: handleUndo,
      redo: handleRedo,
      canUndo: () => historyCanUndo,
      canRedo: () => historyCanRedo,
      tryEscape,
    };
  }, [
    fileName,
    fitToView,
    getModel,
    handleRedo,
    handleSave,
    handleUndo,
    historyCanRedo,
    historyCanUndo,
    isDirty,
    layoutScopeId,
    persistEdgeRoutes,
    persistLayout,
    persistViewport,
    reloadEdgeRoutes,
    resetFromEcore,
    restoreViewportAfterReload,
    shared,
    tryEscape,
    zoomIn,
    zoomOut,
  ]);

  const {
    edgeLayouts,
    minimapEdges,
    multiplicityBadges,
    hoveredRelationshipId,
    handleRelationshipMouseEnter,
    handleRelationshipMouseLeave,
  } = useUmlRelationshipLayers({
    parallelRelationships: groups.shownRelationships,
    classes: displayClasses,
    offsetX,
    offsetY,
    edgeRoutes: focusLayout.edgeRoutes ?? edgeRoutes,
    allRelationships: relationships,
    getBoxHeight: groups.displayHeightOf,
  });

  // Recomputed on every change of the model, including changes other users make to the shared document.
  const validationIssues = useMemo(() => validateUmlModel({ classes, relationships }), [classes, relationships]);
  const handleSelectIssue = useCallback((target: UmlValidationTarget) => {
    handleSearchSelect(target.classId);
    if (target.kind === 'relationship') {
      selectRelationship(target.relationshipId);
    } else if (target.kind !== 'class') {
      // Two frames: the row can only be focused once the class is shown at full detail.
      const focusRow = () => focusMemberRow(containerRef.current, target.classId, target.memberId);
      requestAnimationFrame(() => requestAnimationFrame(focusRow));
    }
  }, [containerRef, handleSearchSelect, selectRelationship]);
  const selectedRel = selectedRelId ? relationships.find(r => r.id === selectedRelId) ?? null : null;
  const deletedClassIds = useMemo(
    () => new Set(classes.filter(cls => cls.deleted).map(cls => cls.id)),
    [classes],
  );
  const [pendingPermanentDelete, setPendingPermanentDelete] = useState<{
    kind: 'class' | 'member';
    classId: string;
    memberId?: string;
    name: string;
  } | null>(null);
  const [deletedRelMenu, setDeletedRelMenu] = useState<{ x: number; y: number; relId: string; name: string } | null>(null);
  const deletedActions = umlDeletedActions(shared, interactive, setPendingPermanentDelete);
  const metaModelId = shared?.sourceId;
  const panelAwareness = sharedAwareness(shared, awareness);
  const localUmlPresence = useLocalUmlPresence(panelAwareness, cursorName, metaModelId);
  const remoteUmlPresence = useRemoteUmlPresence(panelAwareness, metaModelId);
  const remoteByClass = useMemo(
    () => groupRemoteUmlEditing(remoteUmlPresence.editing),
    [remoteUmlPresence.editing],
  );
  const [focusedField, setFocusedField] = useState<Omit<UmlEditing, 'metaModelId'> | null>(null);
  const localEditing = useMemo(() => localUmlEditing({
    canEdit: interactive,
    edit,
    focusedField,
    selectedClassId,
    selectedRel,
  }), [edit, focusedField, interactive, selectedClassId, selectedRel]);
  useEffect(() => {
    localUmlPresence.setEditing(localEditing);
  }, [localEditing, localUmlPresence]);
  const handleUmlPointerMove = useCallback((event: PointerEvent) => {
    if (!panelAwareness) return;
    localUmlPresence.move(clientToDiagram(event.clientX, event.clientY));
  }, [clientToDiagram, localUmlPresence, panelAwareness]);
  const handleUmlFocusCapture = useCallback((event: FocusEvent) => {
    setFocusedField(readUmlFieldTarget(event.target));
  }, []);
  const handleUmlBlurCapture = useCallback((event: FocusEvent) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setFocusedField(null);
  }, []);

  if (shared && sharedView?.model === undefined) {
    return <UMLDiagramLoadingState />;
  }

  if (classes.length === 0) {
    return <UMLDiagramEmptyState interactive={interactive} onAddClass={addClass} />;
  }

  const canDelete = Boolean(selectedRelId) || selectedClassIds.length > 0;
  const multipleClassesSelected = selectedClassIds.length > 1;
  const selectedClass = selectedClassId ? classes.find(c => c.id === selectedClassId) : null;
  const hasUnsavedChanges = isDirty();
  const diagramCursor = getDiagramCursor(panning, connectMode);
  const zoomTier = getUmlZoomTier(vscale);
  const saveButtonTitle = saveContext
    ? getSaveButtonTitle(hasUnsavedChanges, hasSemanticChanges(), saveContext)
    : '';

  return (
    <section
      ref={containerRef}
      aria-label="UML diagram canvas"
      onPointerMove={panelAwareness ? handleUmlPointerMove : undefined}
      onPointerLeave={panelAwareness ? localUmlPresence.leave : undefined}
      onFocusCapture={panelAwareness ? handleUmlFocusCapture : undefined}
      onBlurCapture={panelAwareness ? handleUmlBlurCapture : undefined}
      style={{
        width: '100%', height: '100%',
        overflow: 'hidden', position: 'relative',
        cursor: diagramCursor,
        ...WORKSPACE_DOT_BACKGROUND,
        userSelect: 'none',
      }}
    >
    <div style={{
      position: 'absolute',
      transform: `translate(${vx}px, ${vy}px) scale(${vscale})`,
      transformOrigin: '0 0',
      width: totalW,
      height: totalH,
    }}>
    {/* SVG: relationship lines */}
    <div style={{ position: 'relative', width: totalW, height: totalH }}>
      <UMLRelationshipBaseLayer
        totalWidth={totalW}
        totalHeight={totalH}
        edgeLayouts={edgeLayouts}
        selectedRelationshipId={selectedRelId}
        hoveredRelationshipId={hoveredRelationshipId}
        onBackgroundClick={handleRelationshipBackgroundClick}
        showLabels={zoomTier === 'full'}
        highlightedRelationshipIds={focusView.highlight?.relationshipIds}
        deletedClassIds={deletedClassIds}
      />

      <UMLPackageFrames
        frames={groups.frames}
        nodes={groups.packageNodes}
        nodeWidth={UML_CLASS_BOX_WIDTH}
        offsetX={offsetX}
        offsetY={offsetY}
        scale={vscale}
        onToggleCollapsed={groups.toggleGroupCollapsed}
      />

      {/* Class boxes */}
      <UMLDiagramClassBoxes
        classes={groups.shownClasses}
        editing={classBoxEditing}
        offsetX={offsetX}
        offsetY={offsetY}
        scale={vscale}
        zoomTier={zoomTier}
        interactive={interactive}
        selectedClassIds={selectedClassIds}
        connectSourceId={connectSourceId}
        onClassSelect={handleClassSelect}
        selectClass={selectClass}
        detailOf={classDetail.detailOf}
        heightOf={heightOf}
        onToggleCollapsed={classDetail.toggleClassCollapsed}
        highlightedClassIds={focusView.highlight?.classIds}
        onHoverChange={focusView.setHoveredClassId}
        remotePresenceOf={classId => remoteByClass.get(classId)}
        deletedActions={deletedActions}
      />

      <UMLRelationshipOverlayLayers
        totalWidth={totalW}
        totalHeight={totalH}
        edgeLayouts={edgeLayouts}
        multiplicityBadges={multiplicityBadges}
        selectedRelationshipId={selectedRelId}
        hoveredRelationshipId={hoveredRelationshipId}
        onRelationshipClick={(relationshipId, event) => {
          handleRelationshipClick(relationshipId, event);
          openDeletedRelationshipMenu(relationships, relationshipId, event, deletedActions, setDeletedRelMenu);
        }}
        onRelationshipMouseEnter={handleRelationshipMouseEnter}
        onRelationshipMouseLeave={handleRelationshipMouseLeave}
        showMultiplicities={zoomTier === 'full'}
        highlightedRelationshipIds={focusView.highlight?.relationshipIds}
        deletedClassIds={deletedClassIds}
      />
    </div>
    </div>
      {interactive && connectMode && (
        <UMLDiagramConnectBanner connectSourceId={connectSourceId} />
      )}
      {interactive && (
        <UMLDiagramToolbar
          connectMode={connectMode}
          canUndo={historyCanUndo}
          canRedo={historyCanRedo}
          canDelete={canDelete}
          showSave={Boolean(saveContext)}
          hasUnsavedChanges={hasUnsavedChanges}
          saving={saving}
          saveButtonTitle={saveButtonTitle}
          onAddClass={addClass}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleConnect={handleToggleConnect}
          onDelete={handleDeleteSelected}
          onSave={() => { void handleSave(); }}
        />
      )}
      <UMLDiagramViewControls
        classes={classes}
        selectedCount={selectedClassIds.length}
        arranging={arranging}
        onArrange={handleArrange}
        classDetail={classDetail}
        groups={groups}
        focusView={focusView}
        focusLayout={focusLayout}
        onFocusSelection={handleFocusSelection}
        onSearchSelect={handleSearchSelect}
      />
      {selectionBox && <UMLDiagramSelectionBox {...selectionBox} />}
      {saveMessage && <UMLDiagramSaveMessageBanner message={saveMessage} />}
      {readOnlyProblemsBanner(saveMessage, sharedView?.problems)}
      {!saveMessage && layoutError && <UMLDiagramSaveMessageBanner message={layoutError} />}
      {interactive && multipleClassesSelected && (
        <UMLDiagramSelectionCountBanner count={selectedClassIds.length} />
      )}
      {showValidationBanner(interactive, shared, validationIssues.length) && (
        <UMLDiagramValidationBanner
          issues={validationIssues}
          classPanelOpen={Boolean(selectedClass)}
          relationshipPanelOpen={Boolean(selectedRel)}
          onSelectIssue={handleSelectIssue}
        />
      )}
      {interactive && selectedClass && !selectedClass.deleted && (
        <ClassEditPanel
          cls={selectedClass}
          classes={classes}
          parentIds={getInheritanceParentIds(selectedClass.id)}
          onUpdate={patch => updateClass(selectedClass.id, patch)}
          onAddParent={parentId => addInheritanceParent(selectedClass.id, parentId)}
          onRemoveParent={parentId => removeInheritanceParent(selectedClass.id, parentId)}
          onDelete={() => deleteClass(selectedClass.id)}
          onClose={() => setSelectedClassIds([])}
          remotePresence={remoteByClass.get(selectedClass.id)}
        />
      )}
      {interactive && selectedRel && !selectedRel.deleted && (
        <RelationshipEditPanel
          rel={selectedRel}
          classes={classes}
          onUpdate={patch => updateRelationship(selectedRel.id, patch)}
          commitLabelOnBlur={Boolean(shared)}
          onClose={() => setSelectedRelId(null)}
          onSwapEndpoints={() => updateRelationship(selectedRel.id, swappedRelationshipEnds(selectedRel))}
          remoteEditing={remoteUmlPresence.editing}
        />
      )}
      {panelAwareness && (
        <RemoteCursors
          cursors={remoteUmlPresence.cursors}
          viewport={{ x: vx, y: vy, zoom: vscale }}
        />
      )}
      <UMLDiagramMinimap
        classes={displayClasses}
        edges={minimapEdges}
        offsetX={offsetX}
        offsetY={offsetY}
        vx={vx}
        vy={vy}
        vscale={vscale}
        containerRef={containerRef}
        onViewportChange={handleMinimapPan}
        getBoxHeight={groups.displayHeightOf}
      />
      <UmlDiagramDeletedOverlays
        shared={shared}
        relationships={relationships}
        deletedActions={deletedActions}
        deletedRelMenu={deletedRelMenu}
        pendingPermanentDelete={pendingPermanentDelete}
        onCloseRelMenu={() => setDeletedRelMenu(null)}
        onRequestPermanentDelete={setPendingPermanentDelete}
        onCancelPermanentDelete={() => setPendingPermanentDelete(null)}
      />
    </section>
  );
});

UMLDiagram.displayName = 'UMLDiagram';

type PendingPermanentDelete = {
  kind: 'class' | 'member';
  classId: string;
  memberId?: string;
  name: string;
};

type DeletedRelMenu = { x: number; y: number; relId: string; name: string };

function umlPanelInteractive(
  interactiveProp: boolean,
  shared: UmlSharedDocument | undefined,
  editable: boolean | undefined,
): boolean {
  return interactiveProp && (!shared || editable === true);
}

type UmlUndoControls = ReturnType<typeof useUmlSharedUndo>;

function umlUndoControls(isShared: boolean, sharedUndo: UmlUndoControls, snapshotUndo: UmlUndoControls): UmlUndoControls {
  return isShared ? sharedUndo : snapshotUndo;
}

/** In a project the shared history is reported, not the one of snapshots, which is never used there. */
function snapshotHistoryListener(
  isShared: boolean,
  onHistoryChange: UMLDiagramProps['onHistoryChange'],
): UMLDiagramProps['onHistoryChange'] {
  return isShared ? undefined : onHistoryChange;
}

function sharedAwareness(shared: UmlSharedDocument | undefined, awareness: Awareness | null): Awareness | null {
  return shared ? awareness : null;
}

function umlDeletedActions(
  shared: UmlSharedDocument | undefined,
  interactive: boolean,
  setPendingPermanentDelete: (pending: PendingPermanentDelete) => void,
) {
  if (!shared || !interactive) return undefined;
  return {
    onRestoreClass: (classId: string) => shared.project.restoreUmlClass(shared.sourceId, classId),
    onRequestDeleteClass: (classId: string, name: string) => setPendingPermanentDelete({ kind: 'class', classId, name }),
    onRestoreMember: (classId: string, memberId: string) => shared.project.restoreUmlMember(shared.sourceId, classId, memberId),
    onRequestDeleteMember: (classId: string, memberId: string, name: string) => (
      setPendingPermanentDelete({ kind: 'member', classId, memberId, name })
    ),
  };
}

function openDeletedRelationshipMenu(
  relationships: UMLRelationship[],
  relationshipId: string,
  event: { clientX: number; clientY: number },
  deletedActions: ReturnType<typeof umlDeletedActions>,
  setDeletedRelMenu: (menu: DeletedRelMenu) => void,
) {
  const rel = relationships.find(candidate => candidate.id === relationshipId);
  if (!rel?.deleted || !deletedActions) return;
  setDeletedRelMenu({
    x: event.clientX,
    y: event.clientY,
    relId: rel.id,
    name: rel.label ?? 'connection',
  });
}

function readOnlyProblemsBanner(saveMessage: string, problems: string[] | undefined) {
  if (saveMessage || !problems?.length) return null;
  return <UMLDiagramReadOnlyBanner problems={problems} />;
}

function showValidationBanner(
  interactive: boolean,
  shared: UmlSharedDocument | undefined,
  issueCount: number,
): boolean {
  return (interactive || Boolean(shared)) && issueCount > 0;
}

function UmlDiagramDeletedOverlays({
  shared,
  relationships,
  deletedActions,
  deletedRelMenu,
  pendingPermanentDelete,
  onCloseRelMenu,
  onRequestPermanentDelete,
  onCancelPermanentDelete,
}: Readonly<{
  shared: UmlSharedDocument | undefined;
  relationships: UMLRelationship[];
  deletedActions: ReturnType<typeof umlDeletedActions>;
  deletedRelMenu: DeletedRelMenu | null;
  pendingPermanentDelete: PendingPermanentDelete | null;
  onCloseRelMenu: () => void;
  onRequestPermanentDelete: (pending: PendingPermanentDelete) => void;
  onCancelPermanentDelete: () => void;
}>) {
  return (
    <>
      {deletedRelMenu && deletedActions && (
        <UmlDeletedMenu
          name={deletedRelMenu.name}
          anchor={{ x: deletedRelMenu.x, y: deletedRelMenu.y }}
          actions={{
            onRestore: () => restoreDeletedRelationship(shared, relationships, deletedRelMenu.relId),
            onRequestDeletePermanently: () => requestPermanentRelationshipDelete(
              relationships,
              deletedRelMenu.relId,
              onRequestPermanentDelete,
            ),
          }}
          onClose={onCloseRelMenu}
        />
      )}
      <ConfirmDialog
        isOpen={pendingPermanentDelete !== null}
        title="Delete permanently"
        message={`Delete "${pendingPermanentDelete?.name ?? ''}" permanently? It is removed from the metamodel for everyone and can no longer be restored.`}
        confirmText="Delete permanently"
        cancelText="Cancel"
        variant="danger"
        onCancel={onCancelPermanentDelete}
        onConfirm={() => {
          confirmPermanentDelete(shared, pendingPermanentDelete);
          onCancelPermanentDelete();
        }}
      />
    </>
  );
}

function restoreDeletedRelationship(
  shared: UmlSharedDocument | undefined,
  relationships: UMLRelationship[],
  relId: string,
) {
  const rel = relationships.find(candidate => candidate.id === relId);
  if (rel && shared) shared.project.restoreUmlMember(shared.sourceId, rel.sourceId, rel.id);
}

function requestPermanentRelationshipDelete(
  relationships: UMLRelationship[],
  relId: string,
  onRequestPermanentDelete: (pending: PendingPermanentDelete) => void,
) {
  const rel = relationships.find(candidate => candidate.id === relId);
  if (!rel) return;
  onRequestPermanentDelete({
    kind: 'member',
    classId: rel.sourceId,
    memberId: rel.id,
    name: rel.label ?? 'connection',
  });
}

function confirmPermanentDelete(
  shared: UmlSharedDocument | undefined,
  pending: PendingPermanentDelete | null,
) {
  if (!pending || !shared) return;
  if (pending.kind === 'class') {
    shared.project.deleteUmlClassPermanently(shared.sourceId, pending.classId);
    return;
  }
  if (pending.memberId) {
    shared.project.deleteUmlMemberPermanently(shared.sourceId, pending.classId, pending.memberId);
  }
}

function localUmlEditing({
  canEdit,
  edit,
  focusedField,
  selectedClassId,
  selectedRel,
}: {
  canEdit: boolean;
  edit: UmlDiagramEditState | null;
  focusedField: Omit<UmlEditing, 'metaModelId'> | null;
  selectedClassId: string | null;
  selectedRel: UMLRelationship | null;
}): Omit<UmlEditing, 'metaModelId'> | null {
  if (canEdit && focusedField) return focusedField;
  if (canEdit && edit) {
    if (edit.kind === 'name') return { classifierId: edit.classId, field: 'name' };
    if (edit.kind === 'attr') return { classifierId: edit.classId, memberId: edit.attrId, field: 'attribute' };
    return { classifierId: edit.classId, memberId: edit.opId, field: 'operation' };
  }
  if (canEdit && selectedRel) {
    return { classifierId: selectedRel.sourceId, memberId: selectedRel.id, field: 'relationship' };
  }
  if (selectedClassId) return { classifierId: selectedClassId, field: UML_SELECTION_FIELD };
  return null;
}

function readUmlFieldTarget(target: EventTarget | null): Omit<UmlEditing, 'metaModelId'> | null {
  if (!(target instanceof HTMLElement)) return null;
  const fieldElement = target.closest('[data-uml-field]');
  if (!(fieldElement instanceof HTMLElement)) return null;
  const classifierId = fieldElement.dataset.umlClass;
  const field = fieldElement.dataset.umlField;
  if (!classifierId || !field) return null;
  const memberId = fieldElement.dataset.umlMember;
  return { classifierId, field, ...(memberId ? { memberId } : {}) };
}
