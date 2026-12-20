import { useCallback, useEffect, useRef, useState } from 'react';
import type { MetaModelRelationRequest } from '../services/api';
import { apiService } from '../services/api';
import type { VsumView } from '../types/vsum';
import { buildNeoJoinSkeleton, createNeoJoinFile } from '../utils/neoJoinFile';
import { syncVsumWorkspaceChanges } from '../utils/vsumSyncSave';
import {
  defaultViewAngle,
  legacyViewsToCreate,
  readLegacyViewTypes,
  readViewTypeAngles,
  toViewRequests,
  viewTypesFromRemote,
  viewTypesFromShared,
  writeLegacyViewTypes,
  writeViewTypeAngles,
  type SharedViewSnapshot,
  type ViewType,
  type ViewTypeMetamodelRef,
  type ViewTypeScope,
} from '../utils/viewTypeSync';

export type { ViewType, ViewTypeScope };

export interface ViewSyncBase {
  metaModelIds: number[];
  metaModelRelationRequests: MetaModelRelationRequest[] | null;
}

/**
 * The views of the shared project. While this is set, creating and deleting a view is written
 * into it, and the circle follows it, instead of saving the view list through sync-changes.
 * A sync-changes from one browser would change the backend without telling the others.
 */
export interface SharedViewsApi {
  read(): SharedViewSnapshot[];
  subscribe(listener: (views: SharedViewSnapshot[]) => void): () => void;
  /** Returns the new view's key, or `null` if the project is not ready. */
  addView(input: { name: string; description?: string; fileStorageId: number; metaModelIds: number[] }): string | null;
  removeView(key: string): void;
}

export interface AddViewTypeInput {
  label: string;
  scope: ViewTypeScope;
  angle: number;
  linkedNodeIds: string[];
  editable: boolean;
  metamodels: ViewTypeMetamodelRef[];
}

const emptySyncBase = (): ViewSyncBase => ({ metaModelIds: [], metaModelRelationRequests: null });

/** The shared views of a collaboration session, or nothing when the canvas works on its own. */
export function sharedViewsFromCollaboration(collaboration: {
  readViews(): SharedViewSnapshot[];
  onViewsChange(listener: (views: SharedViewSnapshot[]) => void): () => void;
  addView(input: { name: string; description?: string; fileStorageId: number; metaModelIds: number[] }): string | null;
  removeView(key: string): void;
} | undefined): SharedViewsApi | undefined {
  if (!collaboration) return undefined;
  return {
    read: () => collaboration.readViews(),
    subscribe: (listener) => collaboration.onViewsChange(listener),
    addView: (input) => collaboration.addView(input),
    removeView: (key) => collaboration.removeView(key),
  };
}

function generateId() {
  return `vt-${crypto.randomUUID()}`;
}

function updateAngleUpdater(id: string, angle: number) {
  return (prev: ViewType[]): ViewType[] => prev.map(vt => vt.id === id ? { ...vt, angle } : vt);
}

function unlinkNodeUpdater(viewTypeId: string, nodeId: string) {
  return (prev: ViewType[]): ViewType[] => prev.map(vt =>
    vt.id === viewTypeId
      ? { ...vt, linkedNodeIds: vt.linkedNodeIds.filter(n => n !== nodeId) }
      : vt
  );
}

function updateQueryUpdater(id: string, query: string, fileId?: number | null) {
  return (prev: ViewType[]): ViewType[] => prev.map(vt => {
    if (vt.id !== id) return vt;
    return typeof fileId === 'number' ? { ...vt, query, fileId } : { ...vt, query };
  });
}

/** Reads view types left in localStorage by older builds. Metrics still falls back to this. */
export function readStoredViewTypes(vsumId: string): ViewType[] {
  return readLegacyViewTypes(vsumId);
}

function rememberAngles(vsumId: string, viewTypes: ViewType[]): void {
  writeViewTypeAngles(vsumId, viewTypes);
}

export function useViewTypes(
  vsumId: string | undefined,
  getSyncBase: () => ViewSyncBase = emptySyncBase,
  shared?: SharedViewsApi,
) {
  const [viewTypes, setViewTypes] = useState<ViewType[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const viewTypesRef = useRef<ViewType[]>([]);
  viewTypesRef.current = viewTypes;
  const getSyncBaseRef = useRef(getSyncBase);
  getSyncBaseRef.current = getSyncBase;
  const migrationInFlight = useRef(false);
  const sharedRef = useRef(shared);
  sharedRef.current = shared;

  const applyRemote = useCallback((views: VsumView[], previous: ViewType[]) => {
    if (!vsumId) return [] as ViewType[];
    const next = viewTypesFromRemote(views, readViewTypeAngles(vsumId), previous);
    rememberAngles(vsumId, next);
    return next;
  }, [vsumId]);

  const reloadFromDetails = useCallback(async (previous: ViewType[]) => {
    if (!vsumId) return previous;
    const response = await apiService.getVsumDetails(vsumId);
    if (!Array.isArray(response.data.views)) return previous;
    const next = applyRemote(response.data.views, previous);
    setViewTypes(next);
    return next;
  }, [applyRemote, vsumId]);

  const syncViewList = useCallback(async (next: ViewType[]) => {
    if (!vsumId) return;
    const base = getSyncBaseRef.current();
    await syncVsumWorkspaceChanges(Number(vsumId), {
      metaModelIds: base.metaModelIds,
      metaModelRelationRequests: base.metaModelRelationRequests,
      viewRequests: toViewRequests(next),
    });
    await reloadFromDetails(next);
  }, [reloadFromDetails, vsumId]);

  useEffect(() => {
    if (!vsumId) {
      setViewTypes([]);
      setIsLoaded(false);
      return;
    }
    if (shared) {
      let cancelled = false;
      const apply = (views?: SharedViewSnapshot[]) => {
        if (cancelled) return;
        const current = views ?? shared.read();
        setViewTypes(prev => viewTypesFromShared(current, readViewTypeAngles(vsumId), prev));
        setIsLoaded(true);
      };
      apply();
      const stop = shared.subscribe(apply);
      return () => {
        cancelled = true;
        stop();
      };
    }
    let cancelled = false;
    setIsLoaded(false);
    Promise.resolve(apiService.getVsumDetails(vsumId))
      .then(response => {
        if (cancelled || !response?.data) return;
        if (!Array.isArray(response.data.views)) {
          setViewTypes([]);
          setIsLoaded(false);
          return;
        }
        setViewTypes(applyRemote(response.data.views, []));
        setIsLoaded(true);
      })
      .catch(error => {
        console.error('Failed to load view types', error);
        if (!cancelled) {
          setViewTypes([]);
          setIsLoaded(false);
        }
      });
    return () => { cancelled = true; };
  }, [applyRemote, shared, vsumId]);

  const addViewType = useCallback(async (input: AddViewTypeInput) => {
    if (!vsumId) return;
    if (!isLoaded) throw new Error('View types are still loading');
    const metamodels = input.metamodels.filter(model => input.linkedNodeIds.includes(model.nodeId));
    if (metamodels.length === 0) {
      throw new Error('A view type needs at least one metamodel from this project');
    }
    const importUris = metamodels.map(model => model.nsUri).filter((uri): uri is string => Boolean(uri));
    const query = buildNeoJoinSkeleton(input.label, importUris);
    const fileId = await createNeoJoinFile(query, input.label);
    const project = sharedRef.current;
    if (project) {
      const key = project.addView({
        name: input.label,
        fileStorageId: fileId,
        metaModelIds: metamodels.map(model => model.sourceId),
      });
      if (!key) throw new Error('The shared project is not ready for a new view');
      setViewTypes(prev => {
        const createdView: ViewType = {
          id: key,
          label: input.label,
          scope: metamodels.length > 1 ? 'multi' : 'single',
          angle: input.angle,
          linkedNodeIds: input.linkedNodeIds,
          metaModelSourceIds: metamodels.map(model => model.sourceId),
          editable: input.editable,
          query,
          fileId,
        };
        const next = prev.some(vt => vt.id === key)
          ? prev.map(vt => vt.id === key ? { ...vt, ...createdView } : vt)
          : [...prev, createdView];
        rememberAngles(vsumId, next);
        return next;
      });
      return;
    }
    const created: ViewType = {
      id: generateId(),
      label: input.label,
      scope: metamodels.length > 1 ? 'multi' : 'single',
      angle: input.angle,
      linkedNodeIds: input.linkedNodeIds,
      metaModelSourceIds: metamodels.map(model => model.sourceId),
      editable: input.editable,
      query,
      fileId,
    };
    const next = [...viewTypesRef.current, created];
    setViewTypes(next);
    if (vsumId) rememberAngles(vsumId, next);
    try {
      await syncViewList(next);
    } catch (error) {
      setViewTypes(viewTypesRef.current.filter(vt => vt.id !== created.id));
      throw error;
    }
  }, [isLoaded, syncViewList, vsumId]);

  const deleteViewType = useCallback(async (id: string) => {
    const project = sharedRef.current;
    if (project) {
      project.removeView(id);
      setViewTypes(prev => {
        const next = prev.filter(vt => vt.id !== id);
        if (vsumId) rememberAngles(vsumId, next);
        return next;
      });
      return;
    }
    const next = viewTypesRef.current.filter(vt => vt.id !== id);
    setViewTypes(next);
    if (vsumId) rememberAngles(vsumId, next);
    if (!isLoaded || !vsumId) return;
    await syncViewList(next);
  }, [isLoaded, syncViewList, vsumId]);

  const updateAngle = useCallback((id: string, angle: number) => {
    setViewTypes(prev => {
      const next = updateAngleUpdater(id, angle)(prev);
      if (vsumId) rememberAngles(vsumId, next);
      return next;
    });
  }, [vsumId]);

  const unlinkNode = useCallback((viewTypeId: string, nodeId: string) => {
    setViewTypes(unlinkNodeUpdater(viewTypeId, nodeId));
  }, []);

  const updateViewTypeQuery = useCallback((id: string, query: string, fileId?: number | null) => {
    setViewTypes(updateQueryUpdater(id, query, fileId));
  }, []);

  const migrateLegacyViewTypes = useCallback(async (metamodels: ViewTypeMetamodelRef[]) => {
    if (!vsumId || !isLoaded || migrationInFlight.current) return;
    const legacy = readLegacyViewTypes(vsumId);
    if (legacy.length === 0) return;
    const remoteNames = new Set(viewTypesRef.current.map(vt => vt.label));
    const plans = legacyViewsToCreate(legacy, remoteNames, metamodels);
    const stillWaiting = legacy.filter(view =>
      !remoteNames.has(view.label) && !plans.some(plan => plan.legacy.id === view.id));
    if (plans.length === 0) {
      writeLegacyViewTypes(vsumId, stillWaiting);
      return;
    }
    migrationInFlight.current = true;
    try {
      const base = viewTypesRef.current;
      const uploaded = await Promise.all(plans.map(async (plan, index) => {
        const query = plan.legacy.query?.trim()
          ? plan.legacy.query
          : buildNeoJoinSkeleton(plan.legacy.label, plan.importUris);
        const fileId = typeof plan.legacy.fileId === 'number'
          ? plan.legacy.fileId
          : await createNeoJoinFile(query, plan.legacy.label);
        const created: ViewType = {
          id: plan.legacy.id || generateId(),
          label: plan.legacy.label,
          scope: plan.sourceIds.length > 1 ? 'multi' : 'single',
          angle: plan.legacy.angle ?? defaultViewAngle(base.length + index),
          linkedNodeIds: plan.legacy.linkedNodeIds ?? [],
          metaModelSourceIds: plan.sourceIds,
          editable: plan.legacy.editable ?? false,
          query,
          fileId,
        };
        return created;
      }));
      const project = sharedRef.current;
      if (project) {
        for (const created of uploaded) {
          if (typeof created.fileId !== 'number') continue;
          const key = project.addView({
            name: created.label,
            fileStorageId: created.fileId,
            metaModelIds: created.metaModelSourceIds ?? [],
          });
          if (!key) continue;
          setViewTypes(prev => {
            const next = prev.map(vt => vt.id === key
              ? { ...vt, angle: created.angle, editable: created.editable, query: created.query }
              : vt);
            rememberAngles(vsumId, next);
            return next;
          });
        }
        writeLegacyViewTypes(vsumId, stillWaiting);
        return;
      }
      const next = [...base, ...uploaded];
      setViewTypes(next);
      rememberAngles(vsumId, next);
      await syncViewList(next);
      writeLegacyViewTypes(vsumId, stillWaiting);
    } finally {
      migrationInFlight.current = false;
    }
  }, [isLoaded, syncViewList, vsumId]);

  return {
    viewTypes,
    isLoaded,
    addViewType,
    deleteViewType,
    updateAngle,
    unlinkNode,
    updateViewTypeQuery,
    migrateLegacyViewTypes,
  };
}
