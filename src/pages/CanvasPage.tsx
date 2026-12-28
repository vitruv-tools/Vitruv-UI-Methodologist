import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ShareProjectModal } from '../components/ui/ShareProjectModal';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { Node, Edge } from 'reactflow';
import { CanvasMode, FlowCanvas } from '../components/flow/FlowCanvas';
import { DrawerModel } from '../components/canvas/ModelDrawer';
import { ModelDrawerModal } from '../components/canvas/ModelDrawerModal';
import { CanvasUmlPanelLayer } from '../components/canvas/CanvasUmlPanelLayer';
import { apiService, VsumRole, VsumUserResponse } from '../services/api';
import type { EditableVsumDetails, VsumDetails } from '../types';
import { appendMetaModelVersion } from '../utils/metaModelVersion';
import { useProjectStore } from '../store/Project';
import { loadSharedMetaModel } from '../collaboration/loadSharedMetaModel';
import type { ModelState } from '../collaboration/projectState';
import { createVsumDetailsStore, getVsumDetailsStore, hasVsumDetailsStore } from '../store/VsumDetails';
import { WorkspaceSnapshot, WorkspaceSnapshotRequest } from '../types/workspace';
import { MODAL_Z_INDEX, isAnyModalOpen, useModalBodyLock } from '../components/ui/modalUtils';
import { CanvasProjectTabs } from '../components/canvas/CanvasProjectTabs';
import { CanvasProjectLoadStateOverlay } from '../components/canvas/CanvasProjectLoadStateOverlay';
import {
  CanvasPopupNotification,
  type CanvasPopupNotificationAction,
  type CanvasPopupNotificationType,
} from '../components/canvas/CanvasPopupNotification';
import { CanvasProjectControls, formatVersionLabel } from '../components/canvas/CanvasProjectControls';
import { extractApiErrorMessage } from '../utils/apiErrorMessage';
import { describeBuildFailure, describeBuildSuccess } from '../utils/buildCheckMessages';
import { CanvasSidebarToolbar } from '../components/canvas/CanvasSidebarToolbar';
import { UtilityMethodsModal } from '../components/utilitymethods/UtilityMethodsModal';
import { ScenariosModal } from '../components/scenarios/ScenariosModal';
import { BuildProblemsDialog } from '../components/canvas/BuildProblemsDialog';
import { ValidationProblemsDialog } from '../components/canvas/ValidationProblemsDialog';
import type { BuildFailure, BuildProblem } from '../types/vsumBuild';
import {
  buildFailureFromBuildResponse,
  buildFailureFromError,
  isReactionsProblem,
  isViewsProblem,
} from '../utils/buildProblems';
import { waitForVsumBuild } from '../utils/vsumBuildPolling';
import { fetchStoredViewCount } from '../utils/neoJoinView';
import { useVsumValidation } from '../hooks/useVsumValidation';
import { useVsumPublish } from '../hooks/useVsumPublish';
import { CanvasProjectAccessControls } from '../components/canvas/CanvasProjectAccessControls';
import { CanvasConstraintsOverlay } from '../components/canvas/CanvasConstraintsOverlay';
import { CanvasMetricsOverlay } from '../components/canvas/CanvasMetricsOverlay';
import { getCanvasPanelMemberName } from '../components/canvas/canvasMemberPresentation';
import { useCanvasModeState } from '../hooks/useCanvasModeState';
import type { ViewType } from '../hooks/useViewTypes';
import { useCanvasProjectRename } from '../hooks/useCanvasProjectRename';
import {
  applyReactionLineStyle,
  readStoredReactionLineStyle,
  writeStoredReactionLineStyle,
  type ReactionLineStyle,
} from '../utils/reactionEdgeStyleStorage';
import {
  useCanvasUmlPanels,
  type CanvasUmlPanelLoadErrorMessage,
} from '../hooks/useCanvasUmlPanels';
import { UnsavedTabCloseDialog } from '../components/canvas/UnsavedTabCloseDialog';
import { ProductTour } from '../components/tour/ProductTour';
import { CanvasTabSession, OpenCanvasTab } from '../types/canvasTab';
import { createCanvasTabInstanceId } from '../utils/canvasTabId';
import {
  clearStoredCanvasTabs,
  readStoredCanvasTabs,
  writeStoredCanvasTabs,
} from '../utils/canvasTabsStorage';
import {
  findMembershipForEmail,
  findVsumOwner,
  sharedByFromOwner,
  parseVsumMembersResponse,
  pickSharedAwareRole,
  shouldRecordMemberListRole,
  readStoredProjectAccess,
  clearStoredProjectAccess,
  resolveProjectAccessRole,
  resolveVsumAccessRole,
  fetchOwnerContactForVsum,
  mergeStoredProjectAccess,
  sharedByToMember,
  uniqueVsumMembers,
  type SharedByContact,
} from '../utils/vsumMemberUtils';
import { waitForMetaModelsOnCanvas } from '../utils/canvasLoadUtils';
import { dispatchMetaModelRelations, dispatchWorkspaceMetaModels } from '../utils/canvasWorkspaceLoad';
import { publishedVersionPath } from '../utils/publishedVersion';
import {
  cloneWorkspaceSnapshot,
  emptyWorkspaceSnapshot,
  mapVsumDetailsToEditable,
  mergePersistedFineRelationIds,
  prepareSnapshotForSyncSave,
  relationsFromVsumDetails,
  workspaceSnapshotFromVsumDetails,
  workspaceSnapshotsEqual,
} from '../utils/workspaceSnapshotUtils';
import { downloadBlobAsFile } from '../utils/downloadFile';
import { syncVsumWorkspaceChanges } from '../utils/vsumSyncSave';
import { metaModelGroupsFromLayout, saveMetaModelGroups } from '../utils/metaModelGroupStorage';
import { createMetaModelGroupAutoSave } from '../utils/metaModelGroupAutoSave';
import type { MetaModelGroup } from '../utils/metaModelGroups';
import { canvasCollaborationProps, sharedPublishStatus, sharedRuleSets, shownLoadState, umlPanelCollaboration } from '../collaboration/canvasCollaborationProps';
import {
  ACCESS_REVOKED_MESSAGE,
  CollaborationStatus,
  collaborationStatusProps,
  OFFLINE_CHANGES_LOST_MESSAGE,
  PROJECT_REMOVED_MESSAGE,
} from '../components/canvas/CollaborationStatus';
import { useToast } from '../components/ui/ToastProvider';
import { useCanvasCollaboration } from '../collaboration/useCanvasCollaboration';
import { cursorDisplayName } from '../collaboration/cursorPresence';
import type { ResolvedMetaModel } from '../collaboration/canvasPort';
import type { ProjectDocument } from '../collaboration/projectDocument';
import {
  getCanvasProjectLoadFailureState,
  type CanvasProjectLoadState,
} from '../utils/canvasProjectLoadState';
import {
  fetchEcoreFileById,
  fetchLibraryDrawerModels,
  metaModelToDrawerModel,
} from '../utils/canvasModelLibrary';
import { autoGroupOf, describeLibraryImport, planLibraryImport } from '../utils/libraryImportPlan';

const CHECK_BUILD_FAILED = 'Build check failed.';

/** Adds a library meta model with the given Ecore content to the canvas of the open project. */
function dispatchDrawerModelToWorkspace(model: DrawerModel, fileContent: string): void {
  globalThis.dispatchEvent(new CustomEvent('vitruv.addFileToWorkspace', {
    detail: {
      fileContent,
      fileName: `${appendMetaModelVersion(model.name, model.version)}.ecore`,
      displayName: model.name,
      version: model.version,
      domain: model.domain,
      metaModelId: model.id,
      // sync-changes looks up reaction files by this catalog id.
      metaModelSourceId: model.sourceId ?? model.id,
      ecoreFileId: model.ecoreFileId,
      genModelFileId: model.genModelFileId,
    },
  }));
}

function isStaleTabLoad(forInstanceId: string | undefined, activeInstanceId: string | null): boolean {
  return Boolean(forInstanceId && activeInstanceId !== forInstanceId);
}

function clearVsumTabSessions(
  tabs: OpenCanvasTab[],
  sessions: Map<string, CanvasTabSession>,
  vsumId: number,
  forInstanceId?: string,
): void {
  for (const tab of tabs) {
    if (tab.projectId === vsumId) {
      sessions.delete(tab.instanceId);
    }
  }
  if (forInstanceId) {
    sessions.delete(forInstanceId);
  }
}

/** Opens the latest published version of the project read-only, in a new browser tab. */
function openPublishedVersion(projectId: number | null | undefined): void {
  if (projectId == null) return;
  globalThis.open(publishedVersionPath(projectId), '_blank', 'noopener');
}

function finalizeVsumTabBaseline(
  tabs: OpenCanvasTab[],
  vsumId: number,
  details: VsumDetails,
  forInstanceId: string | undefined,
  activeInstanceId: string | null,
  setBaselineForInstance: (instanceId: string, snapshot: WorkspaceSnapshot) => void,
  loadedTabs: Set<string>,
): void {
  const tab = tabs.find(t => t.projectId === vsumId);
  if (!tab) return;
  setBaselineForInstance(tab.instanceId, workspaceSnapshotFromVsumDetails(details));
  if (!forInstanceId || activeInstanceId === forInstanceId) {
    loadedTabs.add(tab.instanceId);
  }
}

function applyVsumAccessAfterDetails(
  vsumId: number,
  mergedRole: VsumRole | null,
  loadStoredRole: VsumRole | null,
  loadNavRole: VsumRole | null,
  loadInferredRole: VsumRole | null,
  ownerContact: SharedByContact | null,
  setProjectSharer: React.Dispatch<React.SetStateAction<VsumUserResponse | null>>,
): void {
  if (ownerContact) {
    setProjectSharer(sharedByToMember(ownerContact, vsumId));
    mergeStoredProjectAccess(vsumId, {
      accessRole: mergedRole ?? loadStoredRole ?? loadNavRole ?? 'VIEWER',
      sharedBy: ownerContact,
    });
    return;
  }
  const isOwnerAccess = mergedRole === 'OWNER' || (!loadInferredRole && mergedRole !== 'VIEWER');
  if (isOwnerAccess) {
    mergeStoredProjectAccess(vsumId, {
      accessRole: mergedRole ?? 'OWNER',
      sharedBy: null,
    });
    return;
  }
  const persistedSharedBy = readStoredProjectAccess(vsumId)?.sharedBy;
  if (persistedSharedBy) {
    setProjectSharer(sharedByToMember(persistedSharedBy, vsumId));
  }
}

type ApplyProjectMembersFn = (
  members: VsumUserResponse[],
  options?: { fallbackRole?: VsumRole | null; sharedBy?: SharedByContact | null; vsumId?: number },
) => void;

async function loadVsumProjectMembers(
  vsumId: number,
  applyProjectMembers: ApplyProjectMembersFn,
  memberOptions: { fallbackRole?: VsumRole | null; sharedBy?: SharedByContact | null; vsumId?: number },
): Promise<void> {
  try {
    const membersRes = await apiService.getVsumMembers(vsumId);
    applyProjectMembers(parseVsumMembersResponse(membersRes), memberOptions);
  } catch {
    applyProjectMembers([], memberOptions);
  }
}

async function syncVsumApiRole(
  vsumId: number,
  loadStoredRole: VsumRole | null,
  loadNavRole: VsumRole | null,
  loadInferredRole: VsumRole | null,
  noteApiRole: (projectId: number, role: VsumRole | null) => void,
): Promise<void> {
  try {
    const vsumRes = await apiService.getVsum(vsumId);
    const apiRole = resolveVsumAccessRole(vsumRes.data?.role, vsumRes.data?.roleEn);
    const merged = pickSharedAwareRole(loadInferredRole, apiRole, loadStoredRole, loadNavRole);
    if (merged) noteApiRole(vsumId, merged);
  } catch {
    // Role may already be set from members list or navigation state.
  }
}

interface HydrateCanvasWorkspaceParams {
  details: VsumDetails;
  /** True once this load no longer matters, e.g. because the page was left. */
  isStale: () => boolean;
  flowCanvasRef: React.RefObject<{
    getNodes?: () => Node[];
    getEdges?: () => Edge[];
    getViewTypes?: () => ViewType[];
    establishBaseline?: () => void;
  } | null>;
  canvasMode: CanvasMode;
  setConstraintsNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setMetricsNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setMetricsEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  setMetricsViewTypes: React.Dispatch<React.SetStateAction<ViewType[]>>;
  setMyLibraryModels: React.Dispatch<React.SetStateAction<DrawerModel[]>>;
  setPublicLibraryModels: React.Dispatch<React.SetStateAction<DrawerModel[]>>;
}

/**
 * Whether a hydration should stop: its tab is no longer the active one, or the page was left.
 * Reads the refs on every check, since both can change while the files load.
 */
function hydrationStaleCheck(
  forInstanceId: string | undefined,
  activeInstanceIdRef: React.RefObject<string | null>,
  pageMountedRef: React.RefObject<boolean>,
): () => boolean {
  return () => !pageMountedRef.current || isStaleTabLoad(forInstanceId, activeInstanceIdRef.current);
}

async function hydrateCanvasWorkspace(params: HydrateCanvasWorkspaceParams): Promise<boolean> {
  const {
    details,
    isStale,
    flowCanvasRef,
    canvasMode,
    setConstraintsNodes,
    setMetricsNodes,
    setMetricsEdges,
    setMetricsViewTypes,
    setMyLibraryModels,
    setPublicLibraryModels,
  } = params;
  const { myModels, publicModels } = await fetchLibraryDrawerModels();
  setMyLibraryModels(myModels);
  setPublicLibraryModels(publicModels);
  if (isStale()) return false;

  await dispatchWorkspaceMetaModels(details.metaModels || [], isStale);
  if (isStale()) return false;

  await waitForMetaModelsOnCanvas(
    () => flowCanvasRef.current?.getNodes?.() ?? [],
    details.metaModels ?? [],
  );
  if (isStale()) return false;

  if (canvasMode === 'constraints') {
    setConstraintsNodes(flowCanvasRef.current?.getNodes?.() ?? []);
  }

  await dispatchMetaModelRelations(relationsFromVsumDetails(details));
  if (isStale()) return false;

  await new Promise(r => setTimeout(r, 150));
  if (isStale()) return false;

  if (canvasMode === 'metrics') {
    setMetricsNodes(flowCanvasRef.current?.getNodes?.() ?? []);
    setMetricsEdges(flowCanvasRef.current?.getEdges?.() ?? []);
    setMetricsViewTypes(flowCanvasRef.current?.getViewTypes?.() ?? []);
  }

  // The project's existing metamodels/relations just loaded via a sequence of
  // canvas mutations (one per file, one per relation) — none of that should be
  // undoable by the user. Establish it as the undo baseline, mirroring how
  // loadDiagramData() resets the baseline for every other bulk-load path.
  flowCanvasRef.current?.establishBaseline?.();

  globalThis.dispatchEvent(new CustomEvent('vitruv.fitEcoreWorkspace'));
  return true;
}

async function loadOpenCanvasTab(
  nextId: string,
  cancelled: boolean,
  openTabs: OpenCanvasTab[],
  loadingTabRef: React.RefObject<string | null>,
  clearCanvasWorkspace: () => void,
  loadVsum: (vsumId: number, forInstanceId?: string) => Promise<void>,
): Promise<void> {
  const tab = openTabs.find(t => t.instanceId === nextId);
  if (!tab) return;

  if (!cancelled) {
    loadingTabRef.current = nextId;
    clearCanvasWorkspace();
    globalThis.dispatchEvent(new CustomEvent('vitruv.resetWorkspace'));
  }
  try {
    await loadVsum(tab.projectId, nextId);
  } finally {
    if (loadingTabRef.current === nextId) {
      loadingTabRef.current = null;
    }
  }
}

/** The tool column is on the modeling and views canvases, not on the full-page overlays. */
function showsCanvasSidebar(mode: CanvasMode): boolean {
  return mode !== 'constraints' && mode !== 'metrics';
}

// ── CanvasPage ────────────────────────────────────────────────────────────────

export const CanvasPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { showError } = useToast();
  const flowCanvasRef = useRef<any>(null);

  const [vsumName, setVsumName] = useState<string>('');
  const projectApiRolesRef = useRef<Map<number, VsumRole>>(new Map());
  const [roleRevision, setRoleRevision] = useState(0);
  const bumpProjectRole = useCallback(() => setRoleRevision(r => r + 1), []);
  const [drawerModels, setDrawerModels] = useState<DrawerModel[]>([]);
  const [myLibraryModels, setMyLibraryModels] = useState<DrawerModel[]>([]);
  const [publicLibraryModels, setPublicLibraryModels] = useState<DrawerModel[]>([]);
  const [addedModelIds, setAddedModelIds] = useState<Set<number>>(new Set());
  const [loadingProject, setLoadingProject] = useState(true);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showUtilityMethods, setShowUtilityMethods] = useState(false);
  /** The canvas nodes when the change scenarios were opened; null while they are closed. */
  const [scenarioNodes, setScenarioNodes] = useState<Node[] | null>(null);

  const panelZBase = MODAL_Z_INDEX;

  // check / download / save
  const [checkingBuild, setCheckingBuild] = useState(false);
  const [downloadingProject, setDownloadingProject] = useState(false);
  const [downloadingJar, setDownloadingJar] = useState(false);
  const [downloadingBundle, setDownloadingBundle] = useState(false);
  const [savingChanges, setSavingChanges] = useState(false);
  const [popup, setPopup] = useState<{
    message: string;
    type: CanvasPopupNotificationType;
    details?: string;
    action?: CanvasPopupNotificationAction;
  } | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissPopup = useCallback(() => {
    if (popupTimerRef.current) {
      globalThis.clearTimeout(popupTimerRef.current);
      popupTimerRef.current = null;
    }
    setPopup(null);
  }, []);

  const showPopup = useCallback((
    message: string,
    type: CanvasPopupNotificationType,
    details?: string,
    action?: CanvasPopupNotificationAction,
  ) => {
    if (popupTimerRef.current) {
      globalThis.clearTimeout(popupTimerRef.current);
      popupTimerRef.current = null;
    }
    setPopup({ message, type, details, action });
    if (type === 'error') return;
    const ms = type === 'success' ? 4000 : 5000;
    popupTimerRef.current = globalThis.setTimeout(() => {
      popupTimerRef.current = null;
      setPopup(null);
    }, ms);
  }, []);

  const showPopupError = useCallback((error: unknown, fallback: string) => {
    showPopup(extractApiErrorMessage(error, fallback), 'error');
  }, [showPopup]);

  // Failed build or export with structured problems, shown in the problems dialog.
  const [buildFailure, setBuildFailure] = useState<{ failure: BuildFailure; title: string } | null>(null);

  // Problems of the last failed build, kept after the dialog closes so the view-type bubbles
  // stay marked until the next build check.
  const [canvasBuildProblems, setCanvasBuildProblems] = useState<BuildProblem[]>([]);

  /** Shows the problems of a failed build or export, or the plain error popup without problems. */
  const showBuildFailure = useCallback((failure: BuildFailure, title: string) => {
    if (failure.problems.length === 0) {
      showPopup(failure.message, 'error');
      return;
    }
    dismissPopup();
    setBuildFailure({ failure, title });
    setCanvasBuildProblems(failure.problems);
  }, [dismissPopup, showPopup]);

  const showBuildError = useCallback((error: unknown, fallback: string, title: string) => {
    showBuildFailure(buildFailureFromError(error, fallback), title);
  }, [showBuildFailure]);

  const closeBuildFailure = useCallback(() => setBuildFailure(null), []);
  const [showValidationProblems, setShowValidationProblems] = useState(false);

  useEffect(() => () => {
    if (popupTimerRef.current) globalThis.clearTimeout(popupTimerRef.current);
  }, []);

  const notifyUmlPanelLoadError = useCallback((message: CanvasUmlPanelLoadErrorMessage) => {
    showPopup(message, 'error');
  }, [showPopup]);

  const tabsStorageUserKey = user?.email ?? user?.id ?? null;
  // Tabs that were open before a page refresh; each one loads when it is opened.
  const [openTabs, setOpenTabs] = useState<OpenCanvasTab[]>(() => (
    readStoredCanvasTabs(tabsStorageUserKey).map(tab => ({
      ...tab,
      instanceId: createCanvasTabInstanceId(tab.projectId),
    }))
  ));
  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const sessionsRef = useRef<Map<string, CanvasTabSession>>(new Map());
  const savedBaselinesRef = useRef<Map<string, WorkspaceSnapshot>>(new Map());
  const openTabsRef = useRef(openTabs);
  openTabsRef.current = openTabs;
  const activeInstanceIdRef = useRef(activeInstanceId);
  activeInstanceIdRef.current = activeInstanceId;
  /** False once the page was left, so a project still loading stops adding boxes. */
  const pageMountedRef = useRef(true);
  useEffect(() => {
    pageMountedRef.current = true;
    return () => {
      pageMountedRef.current = false;
    };
  }, []);
  const loadingTabRef = useRef<string | null>(null);
  /** Tab the tab-switch effect last restored or loaded. */
  const shownInstanceIdRef = useRef<string | null>(null);
  const loadedTabsRef = useRef<Set<string>>(new Set());
  const viewerLastUpdatedRef = useRef<string | null>(null);
  const [closeConfirmInstanceId, setCloseConfirmInstanceId] = useState<string | null>(null);
  const [closeConfirmSaving, setCloseConfirmSaving] = useState(false);
  const [dirtyRevision, setDirtyRevision] = useState(0);
  const [showShareModal, setShowShareModal] = useState(false);
  const [projectMembers, setProjectMembers] = useState<VsumUserResponse[]>([]);
  const [projectSharer, setProjectSharer] = useState<VsumUserResponse | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);

  const createInstanceId = useCallback(
    (projectId: number) => createCanvasTabInstanceId(projectId),
    [],
  );

  const activeTab = openTabs.find(t => t.instanceId === activeInstanceId);
  const activeProjectId = activeTab?.projectId ?? (id ? Number(id) : undefined);
  /** Opens the change scenarios with the current canvas nodes; there is nothing to open without a project. */
  const openScenarios = useMemo(
    () => (activeProjectId ? () => setScenarioNodes(flowCanvasRef.current?.getNodes?.() ?? []) : undefined),
    [activeProjectId],
  );

  // Without collaboration, every change of the groups is saved right away (#794); with it, the
  // collaboration server saves the groups the canvas shares.
  const showPopupErrorRef = useRef(showPopupError);
  showPopupErrorRef.current = showPopupError;
  const autoSaveMetaModelGroups = useMemo(
    () =>
      createMetaModelGroupAutoSave(
        async (projectId, groups) => {
          await apiService.updateVsumMetaModelGroups(projectId, groups);
        },
        error => showPopupErrorRef.current(error, 'The meta model groups could not be saved.'),
      ),
    [],
  );
  const [projectLoadState, setProjectLoadState] = useState<CanvasProjectLoadState>({ status: 'loading' });

  const navAccess = React.useMemo(() => {
    const projectId = activeProjectId ?? (id ? Number(id) : undefined);
    if (!projectId || !Number.isFinite(projectId)) return null;

    const stored = readStoredProjectAccess(projectId);
    const state = location.state as {
      vsumId?: number;
      accessRole?: string;
      sharedBy?: SharedByContact;
    } | null;
    const routeId = id ? Number(id) : undefined;
    const routeMatches = Boolean(
      state?.accessRole
      && routeId === projectId
      && (!state.vsumId || state.vsumId === projectId),
    );

    return {
      accessRole: (routeMatches ? state?.accessRole : undefined) ?? stored?.accessRole,
      sharedBy: (routeMatches ? state?.sharedBy : undefined) ?? stored?.sharedBy ?? null,
    };
  }, [activeProjectId, id, location.state]);

  const navAccessRole = resolveVsumAccessRole(navAccess?.accessRole);
  const sharedInferredRole: VsumRole | null = navAccess?.sharedBy ? 'VIEWER' : null;

  const noteApiRole = useCallback((projectId: number, role: VsumRole | null) => {
    if (role) projectApiRolesRef.current.set(projectId, role);
    else projectApiRolesRef.current.delete(projectId);
    bumpProjectRole();
  }, [bumpProjectRole]);

  const effectiveVsumRole = React.useMemo(() => {
    if (!activeProjectId || roleRevision < 0) return null;
    return resolveProjectAccessRole(activeProjectId, projectApiRolesRef.current.get(activeProjectId));
  }, [activeProjectId, roleRevision]);

  const isViewOnly = effectiveVsumRole === 'VIEWER';
  const canShare = effectiveVsumRole === 'OWNER';
  const isSharedAccess = effectiveVsumRole === 'VIEWER'
    || effectiveVsumRole === 'MEMBER'
    || Boolean(navAccess?.sharedBy);

  // ── Live collaboration ────────────────────────────────────────────────────
  // With a collaboration server, everyone who has the project open shares one document: the user's
  // changes are written into it as they are made, and the server saves them. There is no Save and
  // nothing is unsaved. Without a server, the canvas works as it always did.
  const libraryModelsRef = useRef({ drawerModels, myLibraryModels, publicLibraryModels });
  libraryModelsRef.current = { drawerModels, myLibraryModels, publicLibraryModels };

  /** Loads a metamodel another user added to the project, from the project's copy. */
  const resolveSharedMetaModel = useCallback((model: ModelState): Promise<ResolvedMetaModel | null> => {
    const { drawerModels: inProject, myLibraryModels: mine, publicLibraryModels: shared } = libraryModelsRef.current;
    return loadSharedMetaModel(model, [...inProject, ...mine, ...shared]);
  }, []);
  const getCanvasHandle = useCallback(() => flowCanvasRef.current ?? null, []);
  const collaboration = useCanvasCollaboration({
    projectId: activeProjectId,
    canvasLoaded: projectLoadState.status === 'ready',
    instanceId: activeInstanceId,
    getCanvas: getCanvasHandle,
    resolveMetaModel: resolveSharedMetaModel,
  });
  const collaborative = collaboration.enabled;
  const collaborativeRef = useRef(collaborative);
  collaborativeRef.current = collaborative;
  const handleMetaModelGroupsChange = useCallback(
    (groups: MetaModelGroup[]) => {
      if (collaborativeRef.current) return;
      if (activeProjectId !== undefined && Number.isFinite(activeProjectId)) {
        void autoSaveMetaModelGroups(activeProjectId, groups);
      }
    },
    [activeProjectId, autoSaveMetaModelGroups],
  );
  const collaborationStatus = collaborationStatusProps(collaboration);
  const shownState = shownLoadState(collaboration, projectLoadState);

  const { problems: validationProblems, failure: validationFailure } = useVsumValidation(
    activeProjectId,
    effectiveVsumRole,
  );

  // Problems that mark view-type bubbles: those of the background validation and of the last
  // build check, without duplicates.
  const markedProblems = React.useMemo(() => {
    const seen = new Set<string>();
    return [...validationProblems, ...canvasBuildProblems].filter(p => {
      const key = `${p.source}|${p.fileId ?? p.file ?? ''}|${p.line ?? ''}|${p.column ?? ''}|${p.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [validationProblems, canvasBuildProblems]);

  const { latestVersion, publishing, publishingBy, publish } = useVsumPublish({
    projectId: activeProjectId,
    enabled: effectiveVsumRole != null,
    onNotify: showPopup,
    onFailure: showBuildFailure,
    sharedStatus: sharedPublishStatus(collaboration),
  });
  // The version label is only a button while there is a published version.
  const openLatestVersion = useCallback(() => openPublishedVersion(activeProjectId), [activeProjectId]);

  const displayProjectSharer = React.useMemo(() => {
    if (projectSharer) return projectSharer;
    if (!activeProjectId) return null;
    const stored = readStoredProjectAccess(activeProjectId)?.sharedBy;
    if (!stored) return null;
    return sharedByToMember(stored, activeProjectId);
  }, [projectSharer, activeProjectId]);

  const isViewOnlyProject = useCallback((projectId: number): boolean => {
    if (roleRevision < 0) return false;
    return resolveProjectAccessRole(projectId, projectApiRolesRef.current.get(projectId)) === 'VIEWER';
  }, [roleRevision]);

  const applyProjectMembers = useCallback((
    members: VsumUserResponse[],
    options?: { fallbackRole?: VsumRole | null; sharedBy?: SharedByContact | null; vsumId?: number },
  ) => {
    const unique = uniqueVsumMembers(members);
    setProjectMembers(unique);

    const storedSharedBy = options?.vsumId
      ? readStoredProjectAccess(options.vsumId)?.sharedBy ?? null
      : null;
    const sharedBy = options?.sharedBy ?? storedSharedBy;

    const owner = findVsumOwner(unique);
    if (owner) {
      setProjectSharer(owner);
      const ownerSharedBy = sharedByFromOwner(owner, user?.email);
      if (options?.vsumId && ownerSharedBy) {
        mergeStoredProjectAccess(options.vsumId, { sharedBy: ownerSharedBy });
      } else if (options?.vsumId) {
        // We own this project. Record that explicitly and drop any stale
        // shared-by, otherwise the owner is read back as a viewer.
        mergeStoredProjectAccess(options.vsumId, { accessRole: 'OWNER', sharedBy: null });
      }
    } else if (sharedBy && options?.vsumId) {
      setProjectSharer(sharedByToMember(sharedBy, options.vsumId));
    }

    const myMembership = findMembershipForEmail(unique, user?.email);
    const memberRole = resolveVsumAccessRole(myMembership?.role, myMembership?.roleEn);
    const resolvedRole = pickSharedAwareRole(
      sharedInferredRole,
      memberRole,
      resolveVsumAccessRole(options?.fallbackRole),
      navAccessRole,
    );
    const apiRoleKnown = options?.vsumId ? projectApiRolesRef.current.has(options.vsumId) : false;
    if (resolvedRole && options?.vsumId && shouldRecordMemberListRole(memberRole, apiRoleKnown)) {
      noteApiRole(options.vsumId, resolvedRole);
    }
  }, [navAccessRole, sharedInferredRole, user?.email, noteApiRole]);

  const refreshProjectMembers = useCallback(async () => {
    if (!activeProjectId) return;
    setMembersLoading(true);
    try {
      try {
        const membersRes = await apiService.getVsumMembers(activeProjectId);
        applyProjectMembers(parseVsumMembersResponse(membersRes), {
          fallbackRole: navAccessRole,
          sharedBy: navAccess?.sharedBy ?? null,
          vsumId: activeProjectId,
        });
      } catch {
        applyProjectMembers([], {
          fallbackRole: navAccessRole,
          sharedBy: navAccess?.sharedBy ?? null,
          vsumId: activeProjectId,
        });
      }

      if (isViewOnlyProject(activeProjectId)) {
        const ownerContact = await fetchOwnerContactForVsum(activeProjectId);
        if (ownerContact) {
          setProjectSharer(sharedByToMember(ownerContact, activeProjectId));
          mergeStoredProjectAccess(activeProjectId, {
            accessRole: 'VIEWER',
            sharedBy: ownerContact,
          });
        }
      }
    } finally {
      setMembersLoading(false);
    }
  }, [activeProjectId, applyProjectMembers, navAccess?.sharedBy, isViewOnlyProject, navAccessRole]);

  const handleRemoveMember = useCallback(async (vsumUserId: number) => {
    try {
      await apiService.removeVsumMember(vsumUserId);
      globalThis.dispatchEvent(new CustomEvent('vitruv.refreshVsums'));
      await refreshProjectMembers();
      showPopup('Access removed.', 'success');
    } catch (e: unknown) {
      showPopupError(e, 'Failed to remove access');
    }
  }, [refreshProjectMembers, showPopup, showPopupError]);

  useEffect(() => {
    if (!activeProjectId) return;
    const stored = readStoredProjectAccess(activeProjectId);
    const navRole = resolveVsumAccessRole(navAccess?.accessRole);
    if (navRole || navAccess?.sharedBy) {
      mergeStoredProjectAccess(activeProjectId, {
        accessRole: navRole ?? (navAccess?.sharedBy ? 'VIEWER' : stored?.accessRole ?? 'OWNER'),
        sharedBy: navAccess?.sharedBy ?? stored?.sharedBy ?? null,
      });
      noteApiRole(activeProjectId, navRole ?? (navAccess?.sharedBy ? 'VIEWER' : null));
    }
    const sharedBy = navAccess?.sharedBy ?? stored?.sharedBy ?? null;
    if (sharedBy) {
      setProjectSharer(sharedByToMember(sharedBy, activeProjectId));
    } else {
      setProjectSharer(null);
    }
    setProjectMembers([]);
    bumpProjectRole();
  }, [activeProjectId, navAccess?.sharedBy, navAccess?.accessRole, bumpProjectRole, noteApiRole]);

  // Resolve owner contact for shared projects (list API may omit owner fields).
  useEffect(() => {
    if (!activeProjectId || !isSharedAccess) return;
    const stored = readStoredProjectAccess(activeProjectId)?.sharedBy;
    if (stored) {
      setProjectSharer(sharedByToMember(stored, activeProjectId));
      return;
    }
    let cancelled = false;
    void fetchOwnerContactForVsum(activeProjectId).then(contact => {
      if (cancelled || !contact) return;
      setProjectSharer(sharedByToMember(contact, activeProjectId));
      mergeStoredProjectAccess(activeProjectId, { sharedBy: contact });
    });
    return () => { cancelled = true; };
  }, [activeProjectId, isSharedAccess]);

  // Add-reaction mode
  const [addReactionMode, setAddReactionMode] = useState(false);
  const [reactionLineStyle, setReactionLineStyle] = useState<ReactionLineStyle>(
    readStoredReactionLineStyle,
  );
  useEffect(() => {
    applyReactionLineStyle(reactionLineStyle);
  }, [reactionLineStyle]);
  const handleReactionLineStyleChange = useCallback((style: ReactionLineStyle) => {
    setReactionLineStyle(style);
    writeStoredReactionLineStyle(style);
  }, []);
  useEffect(() => {
    if (isViewOnly) setAddReactionMode(false);
  }, [isViewOnly]);

  // Canvas mode (Modeling / Constraints / Views / Metrics)
  const getCanvasNodes = useCallback(
    (): Node[] => flowCanvasRef.current?.getNodes?.() ?? [],
    [],
  );
  const getCanvasEdges = useCallback(
    (): Edge[] => flowCanvasRef.current?.getEdges?.() ?? [],
    [],
  );
  const getViewTypes = useCallback(
    () => flowCanvasRef.current?.getViewTypes?.() ?? [],
    [],
  );
  const {
    canvasMode,
    canvasModeRef,
    constraintsNodes,
    setConstraintsNodes,
    constraintHighlightNodeId,
    setConstraintHighlightNodeId,
    constraintFilterNodeId,
    setConstraintFilterNodeId,
    metricsNodes,
    setMetricsNodes,
    metricsEdges,
    setMetricsEdges,
    metricsViewTypes,
    setMetricsViewTypes,
    handleCanvasModeChange,
  } = useCanvasModeState({
    projectId: activeProjectId,
    isViewOnly,
    getCanvasNodes,
    getCanvasEdges,
    getViewTypes,
  });
  const updateCanvasEcoreFileData = useCallback((
    fileName: string,
    content: string,
    ecoreFileId?: number,
  ) => {
    if (ecoreFileId === undefined) {
      flowCanvasRef.current?.updateEcoreFileData?.(fileName, content);
      return;
    }
    flowCanvasRef.current?.updateEcoreFileData?.(fileName, content, ecoreFileId);
  }, []);
  const persistProjectEcore = useCallback(async (
    libraryMetaModelId: number,
    ecoreContent: string,
  ): Promise<{ ecoreFileId?: number } | undefined> => {
    if (!activeProjectId) throw new Error('No project is open.');
    if (isViewOnly) throw new Error('You do not have permission to edit project meta-models.');
    await apiService.updateVsumMetaModelEcore(activeProjectId, libraryMetaModelId, { ecore: ecoreContent });

    // The first save gives the project its own copy of the file (it shared the library's until
    // now), so the file id loaded with the project is stale. Pick up the new one, otherwise
    // reloading or opening the model in this session shows the library's file without the edit.
    try {
      const { data: details } = await apiService.getVsumDetails(activeProjectId);
      const projectModel = (details?.metaModels ?? []).find(
        model => (model.sourceId ?? model.id) === libraryMetaModelId,
      );
      if (!projectModel?.ecoreFileId) return undefined;
      setDrawerModels(previous => previous.map(model => (
        (model.sourceId ?? model.id) === libraryMetaModelId
          ? {
            ...model,
            ecoreFileId: projectModel.ecoreFileId,
            genModelFileId: projectModel.genModelFileId ?? model.genModelFileId,
          }
          : model
      )));
      return { ecoreFileId: projectModel.ecoreFileId };
    } catch {
      // The edit itself is saved; only the file id refresh failed.
      return undefined;
    }
  }, [activeProjectId, isViewOnly]);

  const handleSaveProjectModel = useCallback(async (model: DrawerModel, ecoreContent: string) => {
    const sourceId = model.sourceId ?? model.id;
    const persisted = await persistProjectEcore(sourceId, ecoreContent);
    // Keep the model on the canvas in step, or opening it from there shows the old content.
    const canvasNode = getCanvasNodes().find(
      node => node.type === 'ecoreFile' && (
        node.data?.metaModelSourceId === sourceId || node.data?.metaModelId === model.id
      ),
    );
    if (typeof canvasNode?.data?.fileName === 'string') {
      updateCanvasEcoreFileData(canvasNode.data.fileName, ecoreContent, persisted?.ecoreFileId);
    }
    return persisted;
  }, [getCanvasNodes, persistProjectEcore, updateCanvasEcoreFileData]);
  const {
    umlPanels,
    topPanelId,
    handleEcoreFileExpand,
    closePanel,
    focusPanel,
    handleUmlPanelEcoreContentUpdated,
    buildUmlSaveContext,
    clearPanels,
    restorePanels,
    removePanelsForDeletedModel,
  } = useCanvasUmlPanels({
    activeProjectId,
    openTabCount: openTabs.length,
    isViewOnly,
    getCanvasNodes,
    fetchEcoreFile: fetchEcoreFileById,
    updateEcoreFileData: updateCanvasEcoreFileData,
    persistProjectEcore,
    onLoadError: notifyUmlPanelLoadError,
  });

  useModalBodyLock(umlPanels.length > 0 || showDrawer);

  // Undo/redo availability (driven by FlowCanvas callback)
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const getLiveSnapshot = useCallback((): WorkspaceSnapshot => {
    return flowCanvasRef.current?.getWorkspaceSnapshot?.() ?? emptyWorkspaceSnapshot();
  }, []);

  const setBaselineForInstance = useCallback((instanceId: string, snapshot?: WorkspaceSnapshot) => {
    const snap = snapshot ?? getLiveSnapshot();
    savedBaselinesRef.current.set(instanceId, cloneWorkspaceSnapshot(snap));
  }, [getLiveSnapshot]);

  const captureCurrentTabSession = useCallback((): CanvasTabSession => ({
    nodes: flowCanvasRef.current?.getNodes?.() ?? [],
    edges: flowCanvasRef.current?.getEdges?.() ?? [],
    vsumName,
    drawerModels,
    myLibraryModels,
    publicLibraryModels,
    addedModelIds: Array.from(addedModelIds),
    umlPanels,
    topPanelId,
    workspaceSnapshot: getLiveSnapshot(),
    viewport: flowCanvasRef.current?.getViewport?.(),
    locked: flowCanvasRef.current?.isLocked?.(),
  }), [vsumName, drawerModels, myLibraryModels, publicLibraryModels, addedModelIds, umlPanels, topPanelId, getLiveSnapshot]);

  const isInstanceDirty = useCallback((instanceId: string): boolean => {
    if (collaborative) return false; // the server saves the changes: nothing is unsaved
    const tab = openTabsRef.current.find(t => t.instanceId === instanceId);
    if (tab && isViewOnlyProject(tab.projectId)) return false;
    const baseline = savedBaselinesRef.current.get(instanceId);
    if (!baseline) return false;
    if (instanceId === activeInstanceId) {
      return !workspaceSnapshotsEqual(baseline, getLiveSnapshot());
    }
    const session = sessionsRef.current.get(instanceId);
    if (!session) return false;
    return !workspaceSnapshotsEqual(baseline, session.workspaceSnapshot);
  }, [activeInstanceId, getLiveSnapshot, isViewOnlyProject, collaborative]);

  const updateTabName = useCallback((projectId: number, name: string) => {
    setOpenTabs(prev => prev.map(t => (t.projectId === projectId ? { ...t, name } : t)));
  }, []);

  const renameProject = useCallback((projectId: number, name: string): Promise<unknown> => {
    return apiService.renameVsum(projectId, { name });
  }, []);

  const handleProjectRenamed = useCallback((name: string) => {
    setVsumName(name);
    if (activeProjectId) updateTabName(activeProjectId, name);
  }, [activeProjectId, updateTabName]);

  const {
    editingName,
    nameInput,
    savingName,
    setNameInput,
    startRename,
    confirmRename,
    cancelRename,
  } = useCanvasProjectRename({
    projectId: activeProjectId,
    projectName: vsumName,
    isViewOnly,
    renameProject,
    onRenamed: handleProjectRenamed,
  });

  const clearCanvasWorkspace = useCallback(() => {
    flowCanvasRef.current?.loadDiagramData?.([], []);
    setDrawerModels([]);
    setMyLibraryModels([]);
    setPublicLibraryModels([]);
    setAddedModelIds(new Set());
    clearPanels();
    setShowDrawer(false);
    cancelRename();
  }, [cancelRename, clearPanels]);

  const applyTabSession = useCallback((session: CanvasTabSession) => {
    setVsumName(session.vsumName);
    setDrawerModels(session.drawerModels);
    setMyLibraryModels(session.myLibraryModels);
    setPublicLibraryModels(session.publicLibraryModels);
    setAddedModelIds(new Set(session.addedModelIds));
    restorePanels(session.umlPanels, session.topPanelId);
    setShowDrawer(false);
    cancelRename();
    setLoadingProject(false);

    if (canvasModeRef.current === 'constraints') {
      setConstraintsNodes(session.nodes);
    }
    if (canvasModeRef.current === 'metrics') {
      setMetricsNodes(session.nodes);
      setMetricsEdges(session.edges);
    }

    // Bound to this tab's canvas: when the user switches on within 50 ms, the
    // delayed load must not put this tab's models on the next tab's canvas.
    const canvas = flowCanvasRef.current;
    const load = () => {
      canvas?.loadDiagramData?.(session.nodes, session.edges);
    };
    load();
    setTimeout(load, 50);
  }, [cancelRename, canvasModeRef, restorePanels, setConstraintsNodes, setMetricsEdges, setMetricsNodes]);

  const captureRef = useRef(captureCurrentTabSession);
  captureRef.current = captureCurrentTabSession;
  const applyRef = useRef(applyTabSession);
  applyRef.current = applyTabSession;

  /**
   * Saves the active tab's canvas so it can be restored later. Call it before
   * another tab becomes active: the canvas is keyed by the active tab, so in
   * that same render it is replaced by an empty one.
   */
  const saveActiveTabSession = useCallback(() => {
    const instanceId = activeInstanceIdRef.current;
    if (!instanceId || loadingTabRef.current === instanceId) return;
    if (!openTabsRef.current.some(t => t.instanceId === instanceId)) return;
    sessionsRef.current.set(instanceId, captureRef.current());
  }, []);

  const switchToTab = useCallback((instanceId: string) => {
    const tab = openTabsRef.current.find(t => t.instanceId === instanceId);
    if (!tab || activeInstanceId === instanceId) return;
    bumpProjectRole();
    saveActiveTabSession();
    setActiveInstanceId(instanceId);
    if (String(tab.projectId) !== id) {
      navigate(`/canvas/${tab.projectId}`, { replace: true });
    }
  }, [navigate, id, activeInstanceId, bumpProjectRole, saveActiveTabSession]);

  const handleSelectProject = useCallback((projectId: number, name: string, accessRole?: string) => {
    const stored = readStoredProjectAccess(projectId);
    const resolved = resolveVsumAccessRole(accessRole ?? stored?.accessRole);
    if (resolved || stored?.sharedBy) {
      mergeStoredProjectAccess(projectId, {
        accessRole: resolved ?? (stored?.sharedBy ? 'VIEWER' : 'OWNER'),
        sharedBy: stored?.sharedBy ?? null,
      });
    } else if (!stored) {
      mergeStoredProjectAccess(projectId, { accessRole: 'OWNER' });
    }
    bumpProjectRole();
    const existing = openTabsRef.current.find(t => t.projectId === projectId);
    if (existing) {
      switchToTab(existing.instanceId);
      return;
    }
    const instanceId = createInstanceId(projectId);
    saveActiveTabSession();
    setOpenTabs(prev => [...prev, { instanceId, projectId, name }]);
    setActiveInstanceId(instanceId);
    navigate(`/canvas/${projectId}`);
  }, [createInstanceId, navigate, switchToTab, bumpProjectRole, saveActiveTabSession]);

  const performCloseTab = useCallback((instanceId: string) => {
    sessionsRef.current.delete(instanceId);
    savedBaselinesRef.current.delete(instanceId);
    loadedTabsRef.current.delete(instanceId);
    setOpenTabs(prev => {
      const filtered = prev.filter(t => t.instanceId !== instanceId);
      setActiveInstanceId(current => {
        if (current !== instanceId) return current;
        const next = filtered.at(-1);
        if (next) navigate(`/canvas/${next.projectId}`, { replace: true });
        else navigate('/');
        return next?.instanceId ?? null;
      });
      return filtered;
    });
  }, [navigate]);

  const requestCloseTab = useCallback((instanceId: string) => {
    const tab = openTabsRef.current.find(t => t.instanceId === instanceId);
    if (tab && isViewOnlyProject(tab.projectId)) {
      performCloseTab(instanceId);
      return;
    }
    if (isInstanceDirty(instanceId)) {
      setCloseConfirmInstanceId(instanceId);
      return;
    }
    performCloseTab(instanceId);
  }, [isInstanceDirty, isViewOnlyProject, performCloseTab]);

  const saveTabInstance = useCallback(async (instanceId: string): Promise<boolean> => {
    const tab = openTabsRef.current.find(t => t.instanceId === instanceId);
    if (!tab) return false;

    const snapshot =
      instanceId === activeInstanceId
        ? getLiveSnapshot()
        : sessionsRef.current.get(instanceId)?.workspaceSnapshot ?? emptyWorkspaceSnapshot();

    try {
      const payload = prepareSnapshotForSyncSave(snapshot);
      const { savedRelations } = await syncVsumWorkspaceChanges(tab.projectId, payload);
      const savedSnapshot: WorkspaceSnapshot = {
        metaModelIds: payload.metaModelIds,
        metaModelRelationRequests: savedRelations,
        ...(payload.viewRequests !== undefined ? { viewRequests: payload.viewRequests } : {}),
      };
      setBaselineForInstance(instanceId, savedSnapshot);
      const session = sessionsRef.current.get(instanceId);
      if (session) {
        sessionsRef.current.set(instanceId, {
          ...session,
          workspaceSnapshot: cloneWorkspaceSnapshot(savedSnapshot),
        });
      }
      return true;
    } catch (e) {
      console.error('Failed to save tab:', e);
      return false;
    }
  }, [activeInstanceId, getLiveSnapshot, setBaselineForInstance]);

  const dirtyInstanceIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const tab of openTabs) {
      if (isInstanceDirty(tab.instanceId)) ids.add(tab.instanceId);
    }
    return ids;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dirtyRevision intentionally forces re-evaluation on every 700 ms poll tick
  }, [openTabs, dirtyRevision, isInstanceDirty]);

  // Keep the open tabs across a page refresh. Leaving the project page in the
  // app forgets them, so opening a project later starts with just that project.
  useEffect(() => {
    writeStoredCanvasTabs(tabsStorageUserKey, openTabs);
  }, [openTabs, tabsStorageUserKey]);
  useEffect(() => () => clearStoredCanvasTabs(tabsStorageUserKey), [tabsStorageUserKey]);

  // A refresh or closing the page loses unsaved changes, so let the browser ask first.
  // With collaboration nothing is unsaved (see isInstanceDirty); a lost connection is shown by the status banner.
  const hasUnsavedChanges = dirtyInstanceIds.size > 0;
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    globalThis.addEventListener('beforeunload', warnBeforeUnload);
    return () => globalThis.removeEventListener('beforeunload', warnBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    const timer = globalThis.setInterval(() => setDirtyRevision(r => r + 1), 700);
    return () => globalThis.clearInterval(timer);
  }, []);

  // Ensure route project is represented as a tab
  useEffect(() => {
    if (!id) return;
    const projectId = Number(id);
    if (!Number.isFinite(projectId)) {
      setProjectLoadState({
        status: 'notFound',
        message: 'This project URL is invalid.',
      });
      return;
    }

    // The URL changed to another project (e.g. browser back/forward).
    const activeTab = openTabsRef.current.find(t => t.instanceId === activeInstanceIdRef.current);
    if (activeTab && activeTab.projectId !== projectId) saveActiveTabSession();

    setOpenTabs(prev => {
      const existing = prev.find(t => t.projectId === projectId);
      if (existing) {
        setActiveInstanceId(existing.instanceId);
        return prev;
      }
      const instanceId = createInstanceId(projectId);
      setActiveInstanceId(instanceId);
      return [...prev, { instanceId, projectId, name: '' }];
    });
  }, [id, createInstanceId, saveActiveTabSession]);

  const loadVsum = useCallback(async (vsumId: number, forInstanceId?: string) => {
    setProjectLoadState({ status: 'loading' });
    setLoadingProject(true);
    clearCanvasWorkspace();
    globalThis.dispatchEvent(new CustomEvent('vitruv.resetWorkspace'));
    clearVsumTabSessions(openTabsRef.current, sessionsRef.current, vsumId, forInstanceId);

    const stored = readStoredProjectAccess(vsumId);
    const loadStoredRole = resolveVsumAccessRole(stored?.accessRole);
    const loadNavRole = resolveVsumAccessRole(navAccess?.accessRole);
    const loadInferredRole: VsumRole | null = (stored?.sharedBy || navAccess?.sharedBy) ? 'VIEWER' : null;
    const memberOptions = {
      fallbackRole: navAccessRole,
      sharedBy: stored?.sharedBy ?? navAccess?.sharedBy ?? null,
      vsumId,
    };

    try {
      const response = await apiService.getVsumDetails(vsumId);
      if (isStaleTabLoad(forInstanceId, activeInstanceIdRef.current)) return;
      setProjectLoadState({ status: 'hydrating' });

      const details: VsumDetails = response.data;
      // The groups saved in the project's V-SUM layout replace the ones kept in this browser (#794).
      // With collaboration, the shared document has the newest groups and the canvas takes them from
      // there, so the saved ones, which may be older, are only kept for the next visit.
      const savedGroups = metaModelGroupsFromLayout(details.layout);
      if (savedGroups !== undefined) {
        saveMetaModelGroups(vsumId, savedGroups);
        if (!collaborativeRef.current) flowCanvasRef.current?.replaceMetaModelGroups?.(savedGroups);
      }
      setVsumName(details.name);
      updateTabName(vsumId, details.name);
      setDrawerModels((details.metaModels || []).map(m => metaModelToDrawerModel(m, true)));

      // ── Low Code store initialization ───────────────────────────────
      useProjectStore.getState().setActiveId(vsumId);

      const editableDetails: EditableVsumDetails = mapVsumDetailsToEditable(details);
      createVsumDetailsStore(vsumId, editableDetails);
      // ────────────────────────────────────────────────────────────────

      const detailsRole = resolveVsumAccessRole(details.role, details.roleEn);
      const mergedRole = pickSharedAwareRole(
        loadInferredRole,
        detailsRole,
        loadStoredRole,
        loadNavRole,
      );
      if (mergedRole) noteApiRole(vsumId, mergedRole);

      const ownerContact = await fetchOwnerContactForVsum(vsumId, details);
      applyVsumAccessAfterDetails(
        vsumId,
        mergedRole,
        loadStoredRole,
        loadNavRole,
        loadInferredRole,
        ownerContact,
        setProjectSharer,
      );
      viewerLastUpdatedRef.current = details.updatedAt ?? null;

      await loadVsumProjectMembers(vsumId, applyProjectMembers, memberOptions);
      await syncVsumApiRole(vsumId, loadStoredRole, loadNavRole, loadInferredRole, noteApiRole);

      const hydrated = await hydrateCanvasWorkspace({
        details,
        isStale: hydrationStaleCheck(forInstanceId, activeInstanceIdRef, pageMountedRef),
        flowCanvasRef,
        canvasMode: canvasModeRef.current,
        setConstraintsNodes,
        setMetricsNodes,
        setMetricsEdges,
        setMetricsViewTypes,
        setMyLibraryModels,
        setPublicLibraryModels,
      });
      if (!hydrated) return;

      finalizeVsumTabBaseline(
        openTabsRef.current,
        vsumId,
        details,
        forInstanceId,
        activeInstanceIdRef.current,
        setBaselineForInstance,
        loadedTabsRef.current,
      );
      setProjectLoadState({ status: 'ready' });
    } catch (e) {
      console.error('Failed to load VSUM:', e);
      if (isStaleTabLoad(forInstanceId, activeInstanceIdRef.current)) return;
      setProjectLoadState(getCanvasProjectLoadFailureState(e));
    } finally {
      if (!forInstanceId || activeInstanceIdRef.current === forInstanceId) {
        setLoadingProject(false);
      }
    }
  }, [clearCanvasWorkspace, setBaselineForInstance, updateTabName, applyProjectMembers, navAccess, navAccessRole, noteApiRole, canvasModeRef, setConstraintsNodes, setMetricsEdges, setMetricsNodes, setMetricsViewTypes]);

  // Viewers: reload when the owner saves changes; detect when access is revoked.
  useEffect(() => {
    if (!isViewOnly || !activeProjectId || collaboration.sync !== null) return;

    const updatedAtMs = (value?: string | null): number | null => {
      if (!value) return null;
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? ms : null;
    };

    const handleAccessRevoked = () => {
      clearStoredProjectAccess(activeProjectId);
      globalThis.dispatchEvent(new CustomEvent('vitruv.refreshVsums'));
      showPopup('You no longer have access to this project.', 'error');
      navigate('/');
    };

    const checkForUpdates = async () => {
      if (loadingTabRef.current) return;
      try {
        const listRes = await apiService.getVsumsPaginated('', 0, 100);
        const stillHasAccess = (listRes.data ?? []).some(v => v.id === activeProjectId);
        if (!stillHasAccess) {
          handleAccessRevoked();
          return;
        }

        const res = await apiService.getVsum(activeProjectId);
        const remoteUpdated = res.data?.updatedAt;
        if (!remoteUpdated) return;
        const remoteMs = updatedAtMs(remoteUpdated);
        const localMs = updatedAtMs(viewerLastUpdatedRef.current);
        if (remoteMs != null && localMs != null && remoteMs > localMs) {
          await loadVsum(activeProjectId, activeInstanceId ?? undefined);
        }
        viewerLastUpdatedRef.current = remoteUpdated;
      } catch {
        // ignore transient polling errors
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkForUpdates();
    };

    document.addEventListener('visibilitychange', onVisible);
    const timer = globalThis.setInterval(() => void checkForUpdates(), 15000);
    return () => {
      globalThis.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isViewOnly, activeProjectId, activeInstanceId, loadVsum, navigate, showPopup, collaboration.sync]);

  // The project was moved to the trash or deleted, or the user no longer has access to it: the
  // collaboration server refuses to connect again, so its tab is closed. The message is a toast,
  // since the page is left when it was the last tab.
  const connectionFailure = collaboration.connection?.failure ?? null;
  const projectToLeave = connectionFailure === 'removed' || connectionFailure === 'revoked'
    ? collaboration.connection?.project ?? null
    : null;
  const leaveMessage = connectionFailure === 'revoked' ? ACCESS_REVOKED_MESSAGE : PROJECT_REMOVED_MESSAGE;
  const leftProjectRef = useRef<ProjectDocument | null>(null);
  useEffect(() => {
    // Until the next tab has its own connection, the page still gets this one, and this runs again
    // when `navigate` changes with the location: leave the project only once.
    if (projectToLeave === null || leftProjectRef.current === projectToLeave) return;
    leftProjectRef.current = projectToLeave;
    showError(leaveMessage);
    const instanceId = activeInstanceIdRef.current;
    if (instanceId) performCloseTab(instanceId);
    else navigate('/');
  }, [projectToLeave, leaveMessage, showError, performCloseTab, navigate]);

  // The connection came back, but the server no longer had the project open (`4409`): the canvas now
  // shows the project as it was last saved, and the changes made while the connection was lost are
  // gone. The connection only says so if there were any. Each new document is reported once; the
  // toast stays until the user closes it.
  const projectWithLostChanges = collaboration.connection?.lostChanges ? collaboration.connection.project : null;
  const reportedLostChangesRef = useRef<ProjectDocument | null>(null);
  useEffect(() => {
    if (projectWithLostChanges === null || reportedLostChangesRef.current === projectWithLostChanges) return;
    reportedLostChangesRef.current = projectWithLostChanges;
    showError(OFFLINE_CHANGES_LOST_MESSAGE);
  }, [projectWithLostChanges, showError]);

  // Switch tabs: capture leaving tab, restore or load active tab
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // The tab being left was already saved by saveActiveTabSession(). Only act
      // when the active tab changed, not when another dependency did (e.g.
      // loadVsum changes with the URL): that would restore or reload it again.
      const nextId = activeInstanceId;
      if (nextId === shownInstanceIdRef.current) return;
      shownInstanceIdRef.current = nextId;
      if (!nextId) return;

      // Clear stale nodes so the new ConstraintsView instance mounts with a blank slate, whatever
      // mode the previous tab was in: it would otherwise see the previous project's meta models.
      setConstraintsNodes([]);
      if (canvasModeRef.current === 'metrics') {
        setMetricsNodes([]);
        setMetricsEdges([]);
        setMetricsViewTypes([]);
      }

      const cached = sessionsRef.current.get(nextId);
      if (cached && loadedTabsRef.current.has(nextId) && !collaborative) {
        if (openTabsRef.current.some(t => t.instanceId === nextId)) bumpProjectRole();
        applyRef.current(cached);
        setProjectLoadState({ status: 'ready' });
        return;
      }
      sessionsRef.current.delete(nextId);

      await loadOpenCanvasTab(
        nextId,
        cancelled,
        openTabsRef.current,
        loadingTabRef,
        clearCanvasWorkspace,
        loadVsum,
      );
    };

    void run();
    return () => { cancelled = true; };
  }, [activeInstanceId, clearCanvasWorkspace, loadVsum, bumpProjectRole, canvasModeRef, setConstraintsNodes, setMetricsEdges, setMetricsNodes, setMetricsViewTypes, collaborative]);

  // ── Add model from drawer ─────────────────────────────────────────────────

  // Adds the meta model together with the library meta models its Ecore file depends on (#791).
  // All files are loaded before anything is added, so a failed download adds nothing.
  const handleAddModel = useCallback(async (model: DrawerModel) => {
    if (isViewOnly) return;
    if (!model.ecoreFileId) return;
    try {
      const plan = await planLibraryImport(model, activeProjectId, id =>
        (flowCanvasRef.current?.getNodes?.() ?? []).some((node: Node) =>
          node.type === 'ecoreFile'
          && (node.data?.metaModelId === id || node.data?.metaModelSourceId === id)));
      const planned = plan.models.filter(candidate => candidate.ecoreFileId);
      const contents = await Promise.all(planned.map(candidate => apiService.getFile(candidate.ecoreFileId!)));
      planned.forEach((candidate, index) => dispatchDrawerModelToWorkspace(candidate, contents[index]));
      // Many dependencies are collapsed into one group with the meta model (#794).
      const autoGroup = autoGroupOf(model, plan);
      const groupId = autoGroup
        ? flowCanvasRef.current?.groupLibraryMetaModels?.(autoGroup.primaryLibraryId, autoGroup.memberLibraryIds)
        : undefined;
      const notice = describeLibraryImport(model, plan, Boolean(groupId));
      if (notice) {
        showPopup(notice.message, notice.type, notice.details, groupId
          ? { label: 'Expand', onClick: () => flowCanvasRef.current?.setMetaModelGroupCollapsed?.(groupId, false) }
          : undefined);
      }
    } catch (e) {
      console.error('Failed to add model:', e);
    }
  }, [isViewOnly, activeProjectId, showPopup]);

  const handleRenameProjectMetaModel = useCallback(async (model: DrawerModel, name: string) => {
    if (!activeProjectId) throw new Error('No project is open.');
    if (isViewOnly) throw new Error('You do not have permission to rename project meta-models.');
    const sourceId = model.sourceId ?? model.id;
    await apiService.renameVsumMetaModel(activeProjectId, sourceId, { name });
    flowCanvasRef.current?.updateEcoreDisplayName?.(sourceId, name);
    setDrawerModels(prev => prev.map(existing =>
      (existing.sourceId ?? existing.id) === sourceId
        ? { ...existing, name }
        : existing,
    ));
  }, [activeProjectId, isViewOnly]);

  const handleDeleteModel = useCallback(async (model: DrawerModel) => {
    if (isViewOnly) return;
    await apiService.deleteMetaModel(String(model.id));
    const sourceId = model.sourceId ?? model.id;
    const nodes = flowCanvasRef.current?.getNodes?.() ?? [];
    const edges = flowCanvasRef.current?.getEdges?.() ?? [];
    const removeIds = new Set(
      nodes
        .filter((n: Node) => {
          if (n.type !== 'ecoreFile') return false;
          const mmId = n.data?.metaModelId;
          const mmSourceId = n.data?.metaModelSourceId;
          return mmId === model.id || mmId === sourceId || mmSourceId === model.id || mmSourceId === sourceId;
        })
        .map((n: Node) => n.id),
    );
    if (removeIds.size > 0) {
      flowCanvasRef.current?.loadDiagramData?.(
        nodes.filter((n: Node) => !removeIds.has(n.id)),
        edges.filter((e: Edge) => !removeIds.has(e.source) && !removeIds.has(e.target)),
      );
    }
    setMyLibraryModels(prev => prev.filter(m => m.id !== model.id));
    setPublicLibraryModels(prev => prev.filter(m => m.id !== model.id));
    setDrawerModels(prev => prev.filter(m => m.id !== model.id && m.sourceId !== model.id && m.sourceId !== sourceId));
    removePanelsForDeletedModel(model.id, sourceId);
  }, [isViewOnly, removePanelsForDeletedModel]);

  useEffect(() => {
    const handler = (e: Event) => {
      const { fileName, fileContent } = (e as CustomEvent).detail || {};
      if (fileName && fileContent) void handleEcoreFileExpand(fileName, fileContent);
    };
    globalThis.addEventListener('vitruv.expandFileInWorkspace', handler as EventListener);
    return () => globalThis.removeEventListener('vitruv.expandFileInWorkspace', handler as EventListener);
  }, [handleEcoreFileExpand]);

  // ── Canvas event wiring ───────────────────────────────────────────────────

  useEffect(() => {
    const isViewOnlyRef = { current: false };
    const syncViewOnly = () => {
      if (!activeProjectId) {
        isViewOnlyRef.current = false;
        return;
      }
      isViewOnlyRef.current = resolveProjectAccessRole(
        activeProjectId,
        projectApiRolesRef.current.get(activeProjectId),
      ) === 'VIEWER';
    };
    syncViewOnly();

    const handleReset = () => {
      flowCanvasRef.current?.loadDiagramData?.([], []);
    };
    const handleAddFile = (e: Event) => {
      syncViewOnly();
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      if (isViewOnlyRef.current && !detail.fromServerLoad) return;
      const existing = flowCanvasRef.current?.getNodes?.() || [];
      const metaModelId = detail.metaModelId ?? detail.metaModelSourceId;
      if (
        existing.some((n: any) =>
          n.type === 'ecoreFile'
          && (
            n.data.fileName === detail.fileName
            || (metaModelId != null && (
              n.data.metaModelId === metaModelId
              || n.data.metaModelSourceId === metaModelId
            ))
          ),
        )
      ) return;
      flowCanvasRef.current?.addEcoreFile?.(detail.fileName, detail.fileContent, detail);
    };
    globalThis.addEventListener('vitruv.resetWorkspace', handleReset as EventListener);
    globalThis.addEventListener('vitruv.addFileToWorkspace', handleAddFile as EventListener);
    return () => {
      globalThis.removeEventListener('vitruv.resetWorkspace', handleReset as EventListener);
      globalThis.removeEventListener('vitruv.addFileToWorkspace', handleAddFile as EventListener);
    };
  }, [activeProjectId, navAccess?.sharedBy, roleRevision]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<WorkspaceSnapshotRequest>).detail;
      if (!detail?.resolve) return;
      const snapshot: WorkspaceSnapshot =
        flowCanvasRef.current?.getWorkspaceSnapshot?.() ?? { metaModelIds: [], metaModelRelationRequests: [] };
      detail.resolve(snapshot);
    };
    globalThis.addEventListener('vitruv.requestWorkspaceSnapshot', handler as EventListener);
    return () => globalThis.removeEventListener('vitruv.requestWorkspaceSnapshot', handler as EventListener);
  }, []);

  // ── panel helpers ─────────────────────────────────────────────────────────

  // ── Check build ───────────────────────────────────────────────────────────

  const checkBuildRef = useRef<AbortController | null>(null);

  // A running check belongs to the project it was started for.
  useEffect(() => () => {
    checkBuildRef.current?.abort();
    checkBuildRef.current = null;
    setCheckingBuild(false);
  }, [activeProjectId]);

  const reportCheckBuildFailure = useCallback((buildFailure: BuildFailure) => {
    const detail = buildFailure.message;
    const missingReactionFile = detail.toLowerCase().includes('reaction file')
      && detail.toLowerCase().includes('not found');
    if (missingReactionFile) {
      showPopup(
        collaborative
          ? 'Check build needs a reaction file between two models. This project has none, so the build stops.'
          : 'Check build needs a reaction file between two models. This project has none, so the build stops. Use Save to store the canvas.',
        'error',
      );
      return;
    }
    if (buildFailure.problems.length > 0) {
      showBuildFailure(buildFailure, 'Build check failed');
      return;
    }
    const failure = describeBuildFailure(detail);
    const openConstraints = failure.constraintRelated
      ? {
        label: 'Open Constraints mode',
        onClick: () => {
          dismissPopup();
          handleCanvasModeChange('constraints');
        },
      }
      : undefined;
    showPopup(failure.message, 'error', failure.details, openConstraints);
  }, [dismissPopup, handleCanvasModeChange, showPopup, showBuildFailure, collaborative]);

  const handleCheckBuild = useCallback(async () => {
    if (isViewOnly || !activeProjectId || checkBuildRef.current) return;
    const controller = new AbortController();
    checkBuildRef.current = controller;
    setCheckingBuild(true);
    setCanvasBuildProblems([]);
    showPopup('Checking whether this VSUM can be built…', 'info');
    try {
      const started = await apiService.requestVsumBuild(activeProjectId);
      const build = await waitForVsumBuild(activeProjectId, started.data, { signal: controller.signal });
      const buildFailure = buildFailureFromBuildResponse(build, CHECK_BUILD_FAILED);
      if (buildFailure) {
        reportCheckBuildFailure(buildFailure);
        return;
      }
      const viewTypeCount = await fetchStoredViewCount(activeProjectId);
      if (controller.signal.aborted) return;
      showPopup(describeBuildSuccess(build.constraintRuleSets, viewTypeCount), 'success');
    } catch (e: unknown) {
      if (!controller.signal.aborted) reportCheckBuildFailure(buildFailureFromError(e, CHECK_BUILD_FAILED));
    } finally {
      if (checkBuildRef.current === controller) {
        checkBuildRef.current = null;
        setCheckingBuild(false);
      }
    }
  }, [activeProjectId, isViewOnly, showPopup, reportCheckBuildFailure]);

  // ── Downloads ─────────────────────────────────────────────────────────────

  const handleDownloadProject = useCallback(async () => {
    if (!activeProjectId) return;
    setDownloadingProject(true);
    showPopup('Downloading project…', 'info');
    try {
      const blob = await apiService.downloadVsumProject(activeProjectId);
      downloadBlobAsFile(blob, `vsum-${activeProjectId}-project.zip`);
      showPopup('Project downloaded successfully!', 'success');
    } catch (e: unknown) {
      showBuildError(e, 'Download failed.', 'Project export failed');
    } finally {
      setDownloadingProject(false);
    }
  }, [activeProjectId, showPopup, showBuildError]);

  const latestBuildId = latestVersion?.buildId;

  const handleDownloadJar = useCallback(async () => {
    if (!activeProjectId || latestBuildId == null) return;
    setDownloadingJar(true);
    showPopup('Downloading runnable JAR…', 'info');
    try {
      const blob = await apiService.downloadVsumJar(activeProjectId, latestBuildId);
      downloadBlobAsFile(blob, `vsum-${activeProjectId}.jar`);
      showPopup('Runnable JAR downloaded successfully!', 'success');
    } catch (e: unknown) {
      showBuildError(e, 'Download failed.', 'Runnable JAR export failed');
    } finally {
      setDownloadingJar(false);
    }
  }, [activeProjectId, latestBuildId, showPopup, showBuildError]);

  const handleDownloadBundle = useCallback(async () => {
    if (!activeProjectId || latestBuildId == null) return;
    setDownloadingBundle(true);
    showPopup('Downloading easy deploy package…', 'info');
    try {
      const blob = await apiService.downloadVsumBundle(activeProjectId, latestBuildId);
      downloadBlobAsFile(blob, `vsum-${activeProjectId}-easy-deploy.zip`);
      showPopup('Easy deploy package downloaded successfully!', 'success');
    } catch (e: unknown) {
      showBuildError(e, 'Download failed.', 'Easy deploy package export failed');
    } finally {
      setDownloadingBundle(false);
    }
  }, [activeProjectId, latestBuildId, showPopup, showBuildError]);

  /** Opens the file of a build problem: reaction files at the problem's line, metamodels in their UML view. */
  const handleOpenBuildProblem = useCallback((problem: BuildProblem): boolean => {
    if (problem.fileId == null) return false;
    const canvas = flowCanvasRef.current;
    let opened: boolean | undefined;
    if (isReactionsProblem(problem)) {
      const position = problem.line ? { lineNumber: problem.line, column: problem.column } : undefined;
      opened = canvas?.openReactionFileAt?.(problem.fileId, position);
    } else if (isViewsProblem(problem)) {
      const position = problem.line ? { lineNumber: problem.line, column: problem.column } : undefined;
      opened = canvas?.openViewTypeFileAt?.(problem.fileId, position);
    } else {
      opened = canvas?.openMetaModelFile?.(problem.fileId);
    }
    if (opened) {
      setBuildFailure(null);
      setShowValidationProblems(false);
    }
    return Boolean(opened);
  }, []);

  // ── Save changes ──────────────────────────────────────────────────────────

  const handleSaveChanges = useCallback(async () => {
    if (collaborative || isViewOnly || !activeProjectId) return;
    setSavingChanges(true);
    showPopup('Saving changes…', 'info');
    try {
      const snapshot: WorkspaceSnapshot =
        flowCanvasRef.current?.getWorkspaceSnapshot?.() ?? emptyWorkspaceSnapshot();
      const payload = prepareSnapshotForSyncSave(snapshot);
      const { message, savedRelations } = await syncVsumWorkspaceChanges(activeProjectId, payload);
      let savedSnapshot: WorkspaceSnapshot = {
        metaModelIds: payload.metaModelIds,
        metaModelRelationRequests: savedRelations,
        ...(payload.viewRequests !== undefined ? { viewRequests: payload.viewRequests } : {}),
      };
      if (hasVsumDetailsStore(activeProjectId)) {
        try {
          const detailsRes = await apiService.getVsumDetails(activeProjectId);
          setDrawerModels((detailsRes.data.metaModels || []).map(m => metaModelToDrawerModel(m, true)));
          const remote = mapVsumDetailsToEditable(detailsRes.data);
          const store = getVsumDetailsStore(activeProjectId);
          store.setState({
            metaModelsRelation: mergePersistedFineRelationIds(
              store.getState().metaModelsRelation,
              remote.metaModelsRelation,
            ),
          });
          const refreshed = flowCanvasRef.current?.getWorkspaceSnapshot?.();
          if (refreshed) {
            const prepared = prepareSnapshotForSyncSave(refreshed);
            savedSnapshot = {
              metaModelIds: prepared.metaModelIds,
              metaModelRelationRequests: prepared.metaModelRelationRequests ?? [],
              ...(prepared.viewRequests !== undefined ? { viewRequests: prepared.viewRequests } : {}),
            };
          }
        } catch {
          // Save already succeeded; ids will be picked up on the next full reload.
        }
      }
      if (activeInstanceId) {
        setBaselineForInstance(activeInstanceId, savedSnapshot);
        const session = sessionsRef.current.get(activeInstanceId);
        if (session) {
          sessionsRef.current.set(activeInstanceId, {
            ...session,
            workspaceSnapshot: cloneWorkspaceSnapshot(savedSnapshot),
          });
        }
      }
      showPopup(message, 'success');
    } catch (e: unknown) {
      showPopupError(e, 'Save failed.');
    } finally {
      setSavingChanges(false);
    }
  }, [activeProjectId, activeInstanceId, setBaselineForInstance, isViewOnly, showPopup, showPopupError, collaborative]);

  // Cmd/Ctrl+S saves the project instead of opening the browser's "Save Page As" dialog.
  // While an editor or dialog is open, the shortcut is left to it: the UML and reaction
  // editors save their own content. Listens in the capture phase because model cards on the
  // canvas stop every key event while they have the focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (isAnyModalOpen() || savingChanges) return;
      void handleSaveChanges();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [handleSaveChanges, savingChanges]);

  const navigateHome = useCallback(() => navigate('/'), [navigate]);

  const handleReactionModeEnd = useCallback(() => setAddReactionMode(false), []);

  const handleOpenReactionEditor = useCallback(() => {
    const opened = flowCanvasRef.current?.openSelectedReactionEditor?.();
    if (!opened) {
      showPopup(
        'Select a reaction connection on the canvas first, or double-click a connection line.',
        'info',
      );
    }
  }, [showPopup]);

  const handleOpenCorrespondences = useCallback(() => {
    if (flowCanvasRef.current?.openCorrespondences?.()) return;
    showPopup('Connect two meta-models on the canvas first to see which of their classes correspond.', 'info');
  }, [showPopup]);

  const handleHistoryChange = useCallback((undoAvailable: boolean, redoAvailable: boolean) => {
    setCanUndo(undoAvailable);
    setCanRedo(redoAvailable);
  }, []);
  const handleCloseDrawer = useCallback(() => setShowDrawer(false), []);
  const handleDiagramChange = useCallback((_nodes: Node[], _edges: Edge[]) => {
    const ids = new Set<number>();
    for (const n of _nodes) {
      if (n.type !== 'ecoreFile') continue;
      // collect both the VSUM-instance id and the original library source id
      if (n.data?.metaModelId != null) ids.add(Number(n.data.metaModelId));
      if (n.data?.metaModelSourceId != null) ids.add(Number(n.data.metaModelSourceId));
    }
    setAddedModelIds(ids);
  }, []);

  const handleCloseConfirmSave = useCallback(async () => {
    if (isViewOnly || !closeConfirmInstanceId) return;
    setCloseConfirmSaving(true);
    const ok = await saveTabInstance(closeConfirmInstanceId);
    setCloseConfirmSaving(false);
    if (!ok) {
      showPopup('Failed to save changes.', 'error');
      return;
    }
    const instanceId = closeConfirmInstanceId;
    setCloseConfirmInstanceId(null);
    performCloseTab(instanceId);
    showPopup('Changes saved.', 'success');
  }, [closeConfirmInstanceId, saveTabInstance, performCloseTab, isViewOnly, showPopup]);

  const handleCloseWithoutSaving = useCallback(() => {
    if (!closeConfirmInstanceId) return;
    performCloseTab(closeConfirmInstanceId);
    setCloseConfirmInstanceId(null);
  }, [closeConfirmInstanceId, performCloseTab]);

  const handleCloseConfirmCancel = useCallback(() => setCloseConfirmInstanceId(null), []);

  const handleRetryProjectLoad = useCallback(() => {
    if (activeProjectId) void loadVsum(activeProjectId, activeInstanceId ?? undefined);
  }, [activeProjectId, activeInstanceId, loadVsum]);

  const canvasProps = canvasCollaborationProps(collaboration, isViewOnly, handleSaveChanges);
  const sidebarVisible = showsCanvasSidebar(canvasMode);
  const shouldRenderCanvasShell =
    projectLoadState.status === 'loading' ||
    projectLoadState.status === 'hydrating' ||
    projectLoadState.status === 'ready';

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <style>{`@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}`}</style>

      {shouldRenderCanvasShell && (
      <div style={{
        width: '100%',
        height: '100%',
        visibility: shownState.status === 'ready' ? 'visible' : 'hidden',
      }}>

      <FlowCanvas
        key={activeInstanceId ?? `canvas-${activeProjectId ?? 'new'}`}
        ref={flowCanvasRef}
        // The canvas is new for every tab; start it with the view and lock the tab had when it was left.
        initialViewport={activeInstanceId ? sessionsRef.current.get(activeInstanceId)?.viewport : undefined}
        initialLocked={activeInstanceId ? sessionsRef.current.get(activeInstanceId)?.locked : undefined}
        vsumId={activeProjectId?.toString()}
        {...canvasProps}
        onMetaModelGroupsChange={handleMetaModelGroupsChange}
        awareness={collaboration.connection?.awareness ?? null}
        cursorName={cursorDisplayName({ givenName: user?.givenName, familyName: user?.familyName, username: user?.username })}
        canvasMode={canvasMode}
        onDiagramChange={handleDiagramChange}
        onEcoreFileExpand={handleEcoreFileExpand}
        umlModalOpen={umlPanels.length > 0}
        addReactionMode={addReactionMode}
        onReactionModeEnd={handleReactionModeEnd}
        onToggleReactionMode={() => setAddReactionMode(v => !v)}
        onHistoryChange={handleHistoryChange}
        onCanvasModeChange={handleCanvasModeChange}
        constraintHighlightNodeId={constraintHighlightNodeId}
        constraintFilterNodeId={constraintFilterNodeId}
        onConstraintNodeFilter={setConstraintFilterNodeId}
        buildProblems={markedProblems}
        projectTabsBelowModeToggle={
          openTabs.length > 0 ? (
            <CanvasProjectTabs
              tabs={openTabs}
              activeInstanceId={activeInstanceId}
              activeProjectId={activeProjectId}
              openProjectIds={openTabs.map(t => t.projectId)}
              dirtyInstanceIds={dirtyInstanceIds}
              loading={loadingProject}
              onActivate={switchToTab}
              onRequestClose={requestCloseTab}
              onSelectProject={handleSelectProject}
            />
          ) : null
        }
      />

      <CanvasUmlPanelLayer
        panels={umlPanels}
        vsumName={vsumName}
        activeProjectId={activeProjectId}
        topPanelId={topPanelId}
        panelZBase={panelZBase}
        viewOnly={isViewOnly}
        buildSaveContext={buildUmlSaveContext}
        onClose={closePanel}
        onFocus={focusPanel}
        onHome={navigateHome}
        onEcoreContentUpdated={handleUmlPanelEcoreContentUpdated}
        fetchEcoreFile={fetchEcoreFileById}
        collaboration={umlPanelCollaboration(collaboration, isViewOnly)}
        awareness={collaboration.connection?.awareness ?? null}
        cursorName={cursorDisplayName({ givenName: user?.givenName, familyName: user?.familyName, username: user?.username })}
      />

      {/* Model drawer modal */}
      {showDrawer && !isViewOnly && (
        <ModelDrawerModal
          models={drawerModels}
          addedModelIds={addedModelIds}
          loading={loadingProject}
          myLibraryModels={myLibraryModels}
          publicLibraryModels={publicLibraryModels}
          onClose={handleCloseDrawer}
          onAddModel={handleAddModel}
          onDeleteModel={handleDeleteModel}
          onRenameProjectModel={handleRenameProjectMetaModel}
          onSaveProjectModel={handleSaveProjectModel}
          onFetchFile={fetchEcoreFileById}
        />
      )}

      <UtilityMethodsModal
        isOpen={showUtilityMethods}
        vsumId={activeProjectId ?? null}
        readOnly={isViewOnly}
        onClose={() => setShowUtilityMethods(false)}
      />

      <ScenariosModal
        isOpen={scenarioNodes !== null}
        vsumId={activeProjectId ?? null}
        canvasNodes={scenarioNodes ?? []}
        readOnly={isViewOnly}
        onClose={() => setScenarioNodes(null)}
      />

      <CanvasConstraintsOverlay
        projectId={activeProjectId}
        visible={canvasMode === 'constraints' && !isViewOnly}
        canvasNodes={constraintsNodes}
        onHighlightNode={setConstraintHighlightNodeId}
        filterNodeId={constraintFilterNodeId}
        sharedRuleSets={sharedRuleSets(collaboration)}
      />

      <CanvasMetricsOverlay
        projectId={activeProjectId}
        projectName={vsumName}
        visible={canvasMode === 'metrics'}
        canvasNodes={metricsNodes}
        canvasEdges={metricsEdges}
        viewTypes={metricsViewTypes}
        onClose={() => handleCanvasModeChange('modeling')}
      />

      {/* Left sidebar toolbar. Hidden on the full-page constraints and metrics views. */}
      {sidebarVisible && <CanvasSidebarToolbar
        readOnly={isViewOnly}
        addReactionMode={addReactionMode}
        onToggleReactionMode={() => setAddReactionMode(v => !v)}
        onOpenReactionEditor={handleOpenReactionEditor}
        onOpenCorrespondences={handleOpenCorrespondences}
        onToggleModelDrawer={() => setShowDrawer(d => !d)}
        onOpenUtilityMethods={activeProjectId ? () => setShowUtilityMethods(true) : undefined}
        onOpenScenarios={openScenarios}
        onDownloadProject={handleDownloadProject}
        onDownloadJar={handleDownloadJar}
        onDownloadBundle={handleDownloadBundle}
        onSaveChanges={handleSaveChanges}
        collaborative={collaborative}
        onCheckBuild={handleCheckBuild}
        onUndo={() => flowCanvasRef.current?.undo?.()}
        onRedo={() => flowCanvasRef.current?.redo?.()}
        canUndo={canUndo}
        canRedo={canRedo}
        downloadingProject={downloadingProject}
        downloadingJar={downloadingJar}
        downloadingBundle={downloadingBundle}
        savingChanges={savingChanges}
        checkingBuild={checkingBuild}
        hasPublishedVersion={latestVersion != null}
      />}

      <CanvasProjectControls
        avoidSidebar={sidebarVisible}
        readOnly={isViewOnly}
        sharedByLabel={
          isSharedAccess && displayProjectSharer
            ? getCanvasPanelMemberName(displayProjectSharer)
            : undefined
        }
        projectName={vsumName || (loadingProject ? 'Loading…' : 'Project')}
        projectId={activeProjectId}
        openProjectIds={openTabs.map(t => t.projectId)}
        editingName={editingName}
        nameInput={nameInput}
        savingName={savingName}
        onBack={() => navigate('/')}
        onRefresh={() => activeProjectId && loadVsum(activeProjectId, activeInstanceId ?? undefined)}
        onSelectProject={handleSelectProject}
        onStartRename={startRename}
        onNameInputChange={setNameInput}
        onConfirmRename={confirmRename}
        onCancelRename={cancelRename}
        loading={loadingProject}
        addReactionMode={addReactionMode}
        onToggleReactionMode={() => setAddReactionMode(v => !v)}
        reactionLineStyle={reactionLineStyle}
        onReactionLineStyleChange={handleReactionLineStyleChange}
        validationProblemCount={validationProblems.length}
        onShowValidationProblems={() => setShowValidationProblems(true)}
        onPublish={() => { void publish(); }}
        publishing={publishing}
        publishingBy={publishingBy}
        latestVersionLabel={formatVersionLabel(latestVersion)}
        onOpenLatestVersion={openLatestVersion}
      />

      <UnsavedTabCloseDialog
        isOpen={closeConfirmInstanceId !== null}
        projectName={openTabs.find(t => t.instanceId === closeConfirmInstanceId)?.name}
        saving={closeConfirmSaving}
        onSave={handleCloseConfirmSave}
        onCloseWithoutSaving={handleCloseWithoutSaving}
        onCancel={handleCloseConfirmCancel}
      />

      {collaborationStatus && <CollaborationStatus {...collaborationStatus} />}

      <CanvasProjectAccessControls
        projectMembers={projectMembers}
        projectSharer={displayProjectSharer}
        canShare={canShare}
        isViewOnly={isViewOnly}
        isSharedAccess={isSharedAccess}
        membersLoading={membersLoading}
        currentUserEmail={user?.email}
        currentUserName={[user?.givenName, user?.familyName].filter(Boolean).join(' ') || user?.username}
        onRefreshMembers={refreshProjectMembers}
        onRemoveMember={canShare ? handleRemoveMember : undefined}
        onShareClick={() => setShowShareModal(true)}
      />

      {canShare && (
      <ShareProjectModal
        isOpen={showShareModal}
        vsumId={activeProjectId}
        projectName={vsumName}
        onClose={() => setShowShareModal(false)}
        onInvited={refreshProjectMembers}
      />
      )}
      </div>
      )}

      {shownState.status !== 'ready' && (
        <CanvasProjectLoadStateOverlay
          state={shownState}
          projectId={activeProjectId}
          onBack={() => navigate('/')}
          onRetry={handleRetryProjectLoad}
        />
      )}

      <BuildProblemsDialog
        failure={buildFailure?.failure ?? null}
        title={buildFailure?.title ?? ''}
        onClose={closeBuildFailure}
        onOpenProblem={handleOpenBuildProblem}
      />

      <ValidationProblemsDialog
        open={showValidationProblems}
        failure={validationFailure}
        onClose={() => setShowValidationProblems(false)}
        onOpenProblem={handleOpenBuildProblem}
      />

      {/* First-visit tour of the project page; hidden while Constraints or Metrics cover the canvas. */}
      {shownState.status === 'ready' && (
        <ProductTour
          key={isViewOnly ? 'viewer' : 'editor'}
          readOnly={isViewOnly}
          autoStart={canvasMode === 'modeling'}
          suspended={canvasMode === 'constraints' || canvasMode === 'metrics'}
        />
      )}

      {/* Popup notification */}
      {popup && (
        <CanvasPopupNotification
          message={popup.message}
          type={popup.type}
          details={popup.details}
          action={popup.action}
          onClose={dismissPopup}
        />
      )}
    </div>
  );
};
