import React, { useEffect, useRef, useState } from 'react';
import { UMLDiagram, UMLDiagramHandle, UmlDiagramSaveContext } from './UMLDiagram';
import { FloatingUMLPanel } from './FloatingUMLPanel';
import { MetaModelFileDownloads } from '../ui/MetaModelFileDownloads';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import {
  METAMODEL_PREVIEW_LAYOUT_SCOPE,
  metaModelPreviewLayoutFileName,
} from '../../utils/metaModelPreview';
import { displayMetaModelVersion } from '../../utils/metaModelVersion';

const FONT = 'var(--v-font-sans)';
const DARK = '#1e293b';
const T = {
  text: 'var(--v-text)',
  secondary: 'var(--v-text-secondary)',
  muted: 'var(--v-text-muted)',
  faint: 'var(--v-text-faint)',
  surface: 'var(--v-surface)',
  mutedBg: 'var(--v-surface-muted)',
  hover: 'var(--v-chrome-hover)',
  border: 'var(--v-border)',
  borderSubtle: 'var(--v-border-subtle)',
  inputBg: 'var(--v-input-bg)',
  workspace: 'var(--v-workspace-bg)',
};

export interface DrawerModel {
  id: number;
  name: string;
  version?: string;
  sourceId?: number;
  domain?: string;
  ecoreFileId?: number;
  genModelFileId?: number;
  ecoreContent?: string;
  inProject?: boolean;
  description?: string;
  keyword?: string[];
  createdAt?: string;
}

/** Resolves with the project copy's file id when saving gave it a new one. */
export type SaveProjectModel = (
  model: DrawerModel,
  ecoreContent: string,
) => Promise<{ ecoreFileId?: number } | undefined>;

interface ModelDrawerProps {
  models: DrawerModel[];
  addedModelIds?: Set<number>;
  loading?: boolean;
  onClose: () => void;
  onAddModel: (model: DrawerModel) => void;
  myLibraryModels?: DrawerModel[];
  publicLibraryModels?: DrawerModel[];
  /** Callback to fetch raw ecore content by file id */
  onFetchFile?: (fileId: number) => Promise<string>;
  /** Delete a metamodel from the user's library (My Library tab only) */
  onDeleteModel?: (model: DrawerModel) => Promise<void>;
  /** Rename a meta model only in the currently open project. */
  onRenameProjectModel?: (model: DrawerModel, name: string) => Promise<void>;
  /**
   * Save edits of a model that is part of the open project to the project's own copy. Without it,
   * edits go to the model library.
   */
  onSaveProjectModel?: SaveProjectModel;
}

// ── color scheme per domain ───────────────────────────────────────────────────

interface DomainTheme {
  bg: string;
  icon: string;
  badge: string;
  badgeText: string;
}

const THEMES: Record<string, DomainTheme> = {
  default: { bg: '#eef2ff', icon: '#6366f1', badge: '#e0e7ff', badgeText: '#4338ca' },
  computer: { bg: '#eff6ff', icon: '#3b82f6', badge: '#dbeafe', badgeText: '#1d4ed8' },
  target: { bg: '#f0fdf4', icon: '#10b981', badge: '#d1fae5', badgeText: '#065f46' },
  modell: { bg: '#faf5ff', icon: '#8b5cf6', badge: '#ede9fe', badgeText: '#5b21b6' },
  model: { bg: '#faf5ff', icon: '#8b5cf6', badge: '#ede9fe', badgeText: '#5b21b6' },
  red: { bg: '#fef2f2', icon: '#ef4444', badge: '#fee2e2', badgeText: '#b91c1c' },
  orange: { bg: '#fff7ed', icon: '#f97316', badge: '#fed7aa', badgeText: '#9a3412' },
  teal: { bg: '#f0fdfa', icon: '#14b8a6', badge: '#ccfbf1', badgeText: '#0f766e' },
};

const FALLBACK_PALETTE: DomainTheme[] = [
  { bg: '#fef9ec', icon: '#d97706', badge: '#fef3c7', badgeText: '#92400e' },
  { bg: '#fdf4ff', icon: '#a855f7', badge: '#f3e8ff', badgeText: '#7e22ce' },
  { bg: '#f0f9ff', icon: '#0ea5e9', badge: '#e0f2fe', badgeText: '#0369a1' },
  { bg: '#fff0f5', icon: '#ec4899', badge: '#fce7f3', badgeText: '#9d174d' },
];

function getTheme(domain?: string): DomainTheme {
  const key = domain?.toLowerCase().trim() || 'default';
  if (THEMES[key]) return THEMES[key];
  let h = 0;
  for (const char of key) {
    h = (char.codePointAt(0) ?? 0) + ((h << 5) - h);
  }
  return FALLBACK_PALETTE[Math.abs(h) % FALLBACK_PALETTE.length];
}

const formatDate = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};


// ── ModelDrawer ───────────────────────────────────────────────────────────────

export const ModelDrawer: React.FC<ModelDrawerProps> = ({
  models, addedModelIds = new Set(), loading, onClose, onAddModel,
  myLibraryModels = [], publicLibraryModels = [], onFetchFile, onDeleteModel, onRenameProjectModel,
  onSaveProjectModel,
}) => {
  const [libTab, setLibTab] = useState<'my' | 'public'>('my');
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<string | null>(null);
  const [detailModel, setDetailModel] = useState<DrawerModel | null>(null);
  const [deletingModel, setDeletingModel] = useState<DrawerModel | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const onCanvas = models.filter(m => addedModelIds.has(m.id));
  const rawLib = libTab === 'my' ? myLibraryModels : publicLibraryModels;

  const domains = Array.from(
    new Set(rawLib.filter(m => !addedModelIds.has(m.id) && m.domain).map(m => m.domain!))
  ).sort((a, b) => a.localeCompare(b));

  const fromLibrary = rawLib
    .filter(m => !addedModelIds.has(m.id))
    .filter(m => {
      if (!search) return true;
      const query = search.toLowerCase();
      return m.name.toLowerCase().includes(query)
        || displayMetaModelVersion(m.version).toLowerCase().includes(query);
    })
    .filter(m => !domainFilter || m.domain === domainFilter);

  const switchTab = (tab: 'my' | 'public') => {
    setLibTab(tab);
    setSearch('');
    setDomainFilter(null);
  };

  const openDetail = (model: DrawerModel) => setDetailModel(model);
  const closeDetail = () => setDetailModel(null);

  const handleConfirmDelete = async () => {
    if (!deletingModel || !onDeleteModel) return;
    try {
      await onDeleteModel(deletingModel);
      setDeletingModel(null);
      setDeleteError('');
      closeDetail();
    } catch (e: any) {
      setDeleteError(e?.message || 'Failed to delete');
    }
  };

  const handleRenameProjectModel = async (model: DrawerModel, name: string) => {
    if (!onRenameProjectModel) return;
    await onRenameProjectModel(model, name);
    setDetailModel(current => current?.id === model.id ? { ...current, name } : current);
  };

  return (
    <div style={{ width: '100%', height: '100%', background: T.surface, display: 'flex', flexDirection: 'column', fontFamily: FONT }}>

      {/* ── Header ── */}
      <div style={{
        padding: '12px 14px',
        borderBottom: `1px solid ${T.border}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
        gap: 8,
      }}>
        {detailModel ? (
          <button type="button"
            onClick={closeDetail}
            style={{
              display: 'flex', alignItems: 'center', gap: 5,
              border: 'none', background: 'none', cursor: 'pointer',
              color: T.text, fontSize: 13, fontWeight: 600, padding: '2px 0',
            }}
          >
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>
        ) : (
          <span style={{ fontSize: 13, fontWeight: 700, color: T.text, letterSpacing: '-0.01em' }}>
            Model Library
          </span>
        )}

        <button type="button"
          onClick={onClose}
          style={{
            border: 'none', background: 'transparent', cursor: 'pointer',
            color: T.muted, fontSize: 14, lineHeight: 1, padding: '3px 5px',
            borderRadius: 5, transition: 'all 0.1s', marginLeft: 'auto',
          }}
          onMouseEnter={e => {
            const button = e.currentTarget;
            button.style.background = T.hover;
            button.style.color = T.secondary;
          }}
          onMouseLeave={e => {
            const button = e.currentTarget;
            button.style.background = 'transparent';
            button.style.color = T.muted;
          }}
          title="Close"
        >
          ✕
        </button>
      </div>

      {/* ── Body ── */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {detailModel ? (
          <DetailView
            model={detailModel}
            onFetchFile={onFetchFile}
            onAddModel={onAddModel}
            addedModelIds={addedModelIds}
            onDelete={libTab === 'my' && onDeleteModel ? () => setDeletingModel(detailModel) : undefined}
            onRenameProjectModel={onRenameProjectModel ? handleRenameProjectModel : undefined}
            onSaveProjectModel={onSaveProjectModel}
          />
        ) : (
          <LibraryView
            loading={!!loading}
            onCanvas={onCanvas}
            libTab={libTab}
            switchTab={switchTab}
            search={search}
            setSearch={setSearch}
            domains={domains}
            domainFilter={domainFilter}
            setDomainFilter={setDomainFilter}
            fromLibrary={fromLibrary}
            onAddModel={onAddModel}
            onOpenDetail={openDetail}
          />
        )}
      </div>

      <ConfirmDialog
        isOpen={!!deletingModel}
        title="Delete model"
        message={deleteError || `Do you really want to delete "${deletingModel?.name}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => { setDeletingModel(null); setDeleteError(''); }}
      />
    </div>
  );
};

// ── LibraryView ───────────────────────────────────────────────────────────────

interface LibraryViewProps {
  loading: boolean;
  onCanvas: DrawerModel[];
  libTab: 'my' | 'public';
  switchTab: (t: 'my' | 'public') => void;
  search: string;
  setSearch: (v: string) => void;
  domains: string[];
  domainFilter: string | null;
  setDomainFilter: (d: string | null) => void;
  fromLibrary: DrawerModel[];
  onAddModel: (m: DrawerModel) => void;
  onOpenDetail: (m: DrawerModel) => void;
}

const LibraryView: React.FC<LibraryViewProps> = ({
  loading, onCanvas, libTab, switchTab, search, setSearch,
  domains, domainFilter, setDomainFilter, fromLibrary, onAddModel, onOpenDetail,
}) => (
  <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
    {loading ? (
      <div style={{ padding: '32px 0', textAlign: 'center', color: T.muted }}>
        <div style={{ width: 22, height: 22, border: '2.5px solid #e2e8f0', borderTop: `2.5px solid ${DARK}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 10px' }} />
        <span style={{ fontSize: 12 }}>Loading...</span>
      </div>
    ) : (
      <>
        {/* On canvas */}
        <div style={{ padding: '10px 14px 0' }}>
          <SectionLabel>On canvas</SectionLabel>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 12 }}>
            {onCanvas.length === 0 ? (
              <div style={{ padding: '8px 4px', textAlign: 'center', color: T.faint, fontSize: 11 }}>
                No models on canvas
              </div>
            ) : (
              <>
                <ModelListHeader />
                {onCanvas.map(m => (
                  <ModelCard key={m.id} model={m} onCanvas onAdd={onAddModel} onOpenDetail={onOpenDetail} />
                ))}
              </>
            )}
          </div>
        </div>

        {/* Library */}
        <div style={{ borderTop: `1px solid ${T.border}`, display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ padding: '10px 14px 0', flexShrink: 0 }}>
            {/* Tab strip */}
            <div style={{ display: 'flex', borderRadius: 'var(--v-radius-control)', overflow: 'hidden', border: `1px solid ${T.border}`, marginBottom: 10 }}>
              {(['my', 'public'] as const).map(tab => (
                <button type="button" key={tab} onClick={() => switchTab(tab)} style={{
                  flex: 1, padding: '7px 0', border: 'none', fontSize: 11, fontWeight: 600,
                  cursor: 'pointer', letterSpacing: '0.04em', textTransform: 'uppercase',
                  background: libTab === tab ? DARK : T.mutedBg,
                  color: libTab === tab ? '#fff' : T.muted,
                  transition: 'all 0.15s',
                }}>
                  {tab === 'my' ? 'My Library' : 'Public Library'}
                </button>
              ))}
            </div>

            {/* Search */}
            <div style={{ position: 'relative', marginBottom: 8 }}>
              <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--v-text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Search models…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{
                  width: '100%', boxSizing: 'border-box',
                  padding: '8px 28px 8px 30px',
                  border: `1.5px solid ${T.border}`, borderRadius: 'var(--v-radius-control)',
                  fontSize: 12, color: T.text, background: T.inputBg,
                  outline: 'none', fontFamily: FONT, transition: 'border-color 0.15s',
                }}
                onFocus={e => (e.currentTarget.style.borderColor = DARK)}
                onBlur={e => (e.currentTarget.style.borderColor = T.border)}
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} style={{
                  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  border: 'none', background: 'none', cursor: 'pointer',
                  color: T.muted, fontSize: 14, lineHeight: 1, padding: 2,
                }}>✕</button>
              )}
            </div>

            {/* Domain chips */}
            {domains.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
                {domains.map(domain => {
                  const active = domainFilter === domain;
                  const theme = getTheme(domain);
                  return (
                    <button type="button" key={domain} onClick={() => setDomainFilter(active ? null : domain)} style={{
                      padding: '3px 9px', border: 'none', borderRadius: 20,
                      fontSize: 10, fontWeight: 600, cursor: 'pointer', letterSpacing: '0.03em',
                      background: active ? theme.badge : T.hover,
                      color: active ? theme.badgeText : T.muted,
                      transition: 'all 0.12s',
                      outline: active ? `1.5px solid ${theme.icon}40` : 'none',
                    }}>
                      {domain}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Results */}
          <div style={{ padding: '0 14px 14px', flex: 1 }}>
            {fromLibrary.length === 0 ? (
              <div style={{ padding: '24px 4px', textAlign: 'center', color: T.faint, fontSize: 11 }}>
                {search || domainFilter ? 'No models match your filter' : 'No models available'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <ModelListHeader />
                {fromLibrary.map(m => (
                  <ModelCard key={m.id} model={m} onCanvas={false} onAdd={onAddModel} onOpenDetail={onOpenDetail} />
                ))}
              </div>
            )}
          </div>
        </div>
      </>
    )}
  </div>
);

// ── DetailView ────────────────────────────────────────────────────────────────

interface DetailViewProps {
  model: DrawerModel;
  onFetchFile?: (fileId: number) => Promise<string>;
  onAddModel: (m: DrawerModel) => void;
  addedModelIds: Set<number>;
  onDelete?: () => void;
  onRenameProjectModel?: (model: DrawerModel, name: string) => Promise<void>;
  onSaveProjectModel?: SaveProjectModel;
}

/** Editing state of the project-name field in the detail view. */
function useProjectRename(
  model: DrawerModel,
  onRenameProjectModel?: (model: DrawerModel, name: string) => Promise<void>,
) {
  const [editingProjectName, setEditingProjectName] = useState(false);
  const [projectName, setProjectName] = useState(model.name);
  const [renameError, setRenameError] = useState('');
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    setProjectName(model.name);
    setEditingProjectName(false);
    setRenameError('');
  }, [model.id, model.name]);

  const saveProjectName = async () => {
    const name = projectName.trim();
    if (!name) {
      setRenameError('Please enter a name.');
      return;
    }
    if (name === model.name) {
      setEditingProjectName(false);
      return;
    }
    if (!onRenameProjectModel) return;

    setRenaming(true);
    setRenameError('');
    try {
      await onRenameProjectModel(model, name);
      setEditingProjectName(false);
    } catch (error: any) {
      setRenameError(error?.message || 'Could not rename this project meta-model.');
    } finally {
      setRenaming(false);
    }
  };

  return {
    editingProjectName,
    setEditingProjectName,
    projectName,
    setProjectName,
    renameError,
    setRenameError,
    renaming,
    saveProjectName,
  };
}

/** Save target for the detail view's diagram: project models save to the project's copy. */
function buildDetailSaveContext(
  model: DrawerModel,
  ecoreFileId: number | undefined,
  onSaveProjectModel: SaveProjectModel | undefined,
  onSaved: NonNullable<UmlDiagramSaveContext['onSaved']>,
): UmlDiagramSaveContext | undefined {
  if (!model.id || !ecoreFileId) return undefined;
  const saveToProject = model.inProject ? onSaveProjectModel : undefined;
  return {
    metaModelId: String(model.id),
    ecoreFileId,
    modelName: model.name,
    saveTarget: saveToProject ? 'workspace' : 'library',
    persistWorkspaceEcore: saveToProject
      ? ecoreContent => saveToProject(model, ecoreContent)
      : undefined,
    metaModelMetadata: {
      description: model.description || '',
      domain: model.domain || '',
      keyword: model.keyword || [],
    },
    onSaved,
  };
}

const DetailView: React.FC<DetailViewProps> = ({
  model, onFetchFile, onAddModel, addedModelIds, onDelete, onRenameProjectModel, onSaveProjectModel,
}) => {
  const [ecoreContent, setEcoreContent] = useState<string | null>(model.ecoreContent ?? null);
  const [ecoreFileId, setEcoreFileId] = useState<number | undefined>(model.ecoreFileId);
  const [fetchError, setFetchError] = useState(false);
  const [fetchingUml, setFetchingUml] = useState(false);
  const [umlExpanded, setUmlExpanded] = useState(false);
  const {
    editingProjectName,
    setEditingProjectName,
    projectName,
    setProjectName,
    renameError,
    setRenameError,
    renaming,
    saveProjectName,
  } = useProjectRename(model, onRenameProjectModel);
  const diagramRef = useRef<UMLDiagramHandle>(null);
  const projectNameInputRef = useRef<HTMLInputElement>(null);
  const theme = getTheme(model.domain);
  const isOnCanvas = addedModelIds.has(model.id);
  const canRenameProjectModel = model.inProject && !!onRenameProjectModel;

  const umlSaveContext = buildDetailSaveContext(
    model,
    ecoreFileId,
    onSaveProjectModel,
    ({ ecoreContent: saved, ecoreFileId: newFileId }) => {
      setEcoreContent(saved);
      setEcoreFileId(newFileId);
    },
  );

  useEffect(() => {
    if (ecoreContent || !model.ecoreFileId || !onFetchFile) return;
    setFetchingUml(true);
    onFetchFile(model.ecoreFileId)
      .then(c => setEcoreContent(c))
      .catch(() => setFetchError(true))
      .finally(() => setFetchingUml(false));
  }, [model.ecoreFileId, ecoreContent, onFetchFile]);

  useEffect(() => {
    if (editingProjectName) projectNameInputRef.current?.focus();
  }, [editingProjectName]);

  useEffect(() => {
    if (!ecoreContent) return;
    const t = setTimeout(() => diagramRef.current?.fitToView(), 150);
    return () => clearTimeout(t);
  }, [ecoreContent, model.id, model.name]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* ── Banner ── */}
      <div style={{ padding: '14px 16px', background: T.surface, borderBottom: `1px solid ${T.border}`, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, overflow: 'hidden' }}>
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 32 32" fill="none" style={{ flexShrink: 0 }}>
          <path d="M16 5L27 11V21L16 27L5 21V11L16 5Z" stroke="var(--v-brand)" strokeWidth="1.6" fill="color-mix(in srgb, var(--v-brand) 13.3%, transparent)" strokeLinejoin="round" />
          <path d="M16 5V27" stroke="var(--v-brand)" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M5 11L27 11" stroke="var(--v-brand)" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M16 5L5 11L16 17L27 11L16 5Z" stroke="var(--v-brand)" strokeWidth="1.3" fill="color-mix(in srgb, var(--v-brand) 9.4%, transparent)" strokeLinejoin="round" />
        </svg>
        <div style={{ fontSize: 15, fontWeight: 700, color: T.text, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
          Model Preview: <span style={{ color: T.secondary, fontWeight: 600 }}>{model.name}</span>
        </div>
      </div>

      {/* ── Two-column body ── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* Left — fields */}
        <div style={{
          width: 280, flexShrink: 0,
          borderRight: `1px solid ${T.border}`,
          overflowY: 'auto',
          padding: '20px 22px',
          display: 'flex', flexDirection: 'column', gap: 20,
        }}>

          {/* Name */}
          <div>
            <FieldLabel>{canRenameProjectModel ? 'Project name' : 'Name'}</FieldLabel>
            {canRenameProjectModel && editingProjectName ? (
              <>
                <input
                  aria-label="Project meta-model name"
                  value={projectName}
                  onChange={e => setProjectName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      void saveProjectName();
                    }
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setProjectName(model.name);
                      setEditingProjectName(false);
                      setRenameError('');
                    }
                  }}
                  disabled={renaming}
                  ref={projectNameInputRef}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '7px 8px', borderRadius: 6, border: `1px solid ${T.border}`, background: T.inputBg, color: T.text, fontFamily: FONT, fontSize: 13 }}
                />
                {renameError && <div role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 5 }}>{renameError}</div>}
                <div style={{ display: 'flex', gap: 6, marginTop: 7 }}>
                  <button type="button" onClick={() => void saveProjectName()} disabled={renaming} style={{ border: 'none', borderRadius: 6, padding: '6px 9px', background: DARK, color: '#fff', fontSize: 11, fontWeight: 600, cursor: renaming ? 'wait' : 'pointer' }}>
                    {renaming ? 'Saving…' : 'Save'}
                  </button>
                  <button type="button" onClick={() => { setProjectName(model.name); setEditingProjectName(false); setRenameError(''); }} disabled={renaming} style={{ border: `1px solid ${T.border}`, borderRadius: 6, padding: '6px 9px', background: T.surface, color: T.secondary, fontSize: 11, cursor: 'pointer' }}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 14, fontWeight: 600, color: T.text, fontFamily: FONT, lineHeight: 1.4 }}>
                  {model.name}
                </div>
                {canRenameProjectModel && (
                  <button type="button" onClick={() => setEditingProjectName(true)} style={{ border: 'none', background: 'none', padding: '5px 0 0', color: 'var(--v-brand)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                    Rename in this project
                  </button>
                )}
              </>
            )}
            {canRenameProjectModel && !editingProjectName && (
              <div style={{ color: T.muted, fontSize: 11, marginTop: 5, lineHeight: 1.4 }}>
                This does not change the model-library name.
              </div>
            )}
          </div>

          <div>
            <FieldLabel>Version</FieldLabel>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.text, fontFamily: FONT, lineHeight: 1.4 }}>
              {displayMetaModelVersion(model.version)}
            </div>
          </div>

          {/* Keywords */}
          {model.keyword && model.keyword.length > 0 && (
            <div>
              <FieldLabel>Keywords</FieldLabel>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {model.keyword.map(kw => (
                  <span key={kw} style={{
                    padding: '3px 10px', borderRadius: 20,
                    background: theme.badge, color: theme.badgeText,
                    fontSize: 11, fontWeight: 600,
                  }}>{kw}</span>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          <div style={{ flex: 1 }}>
            <FieldLabel>Description</FieldLabel>
            <div style={{ fontSize: 13, color: T.secondary, fontFamily: FONT, lineHeight: 1.7 }}>
              {model.description || <span style={{ color: T.faint }}>—</span>}
            </div>
          </div>

          <MetaModelFileDownloads
            modelName={model.name}
            ecoreFileId={model.ecoreFileId}
            genModelFileId={model.genModelFileId}
            labelStyle={{
              fontSize: 11, fontWeight: 700, color: T.secondary,
              marginBottom: 5, letterSpacing: '0.01em', fontFamily: FONT,
            }}
          />

          {/* Created */}
          {model.createdAt && (
            <div style={{ borderTop: `1px solid ${T.border}`, paddingTop: 12 }}>
              <FieldLabel>Created</FieldLabel>
              <div style={{ fontSize: 13, color: T.muted }}>{formatDate(model.createdAt)}</div>
            </div>
          )}

          {/* Add / on canvas / delete */}
          <div style={{ paddingTop: model.createdAt ? 0 : 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {isOnCanvas ? (
              <div style={{
                padding: '9px 0', borderRadius: 'var(--v-radius-control)',
                background: 'var(--v-success-bg)', border: '1px solid var(--v-success-border)',
                color: 'var(--v-success-text)', fontSize: 12, fontWeight: 600,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}>
                <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="7" fill="#dcfce7" stroke="#86efac" strokeWidth="1.2" />
                  <polyline points="5,8.5 7,10.5 11,6" stroke="#16a34a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </svg>
                Already on canvas
              </div>
            ) : (
              <button type="button"
                onClick={() => onAddModel(model)}
                style={{
                  width: '100%', padding: '9px 0', border: 'none', borderRadius: 'var(--v-radius-control)',
                  background: DARK, color: '#fff', fontSize: 12, fontWeight: 600,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  transition: 'background 0.15s', fontFamily: FONT,
                }}
                onMouseEnter={e => (e.currentTarget.style.background = '#1e293b')}
                onMouseLeave={e => (e.currentTarget.style.background = DARK)}
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="6" y1="1" x2="6" y2="11" /><line x1="1" y1="6" x2="11" y2="6" />
                </svg>
                Add to canvas
              </button>
            )}
            {onDelete && (
              <button type="button"
                onClick={onDelete}
                title="Delete meta-model"
                style={{
                  width: '100%', padding: '9px 0', border: '1px solid #fecaca', borderRadius: 'var(--v-radius-control)',
                  background: T.surface, color: '#dc2626', fontSize: 12, fontWeight: 600,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  transition: 'background 0.15s', fontFamily: FONT,
                }}
                onMouseEnter={e => (e.currentTarget.style.background = '#fef2f2')}
                onMouseLeave={e => (e.currentTarget.style.background = T.surface)}
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                Delete model
              </button>
            )}
          </div>
        </div>

        {/* Right — UML preview */}
        {/* Right — UML preview */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: T.workspace }}>
          {/* Label + zoom controls */}
          <div style={{ padding: '14px 18px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: T.secondary, fontFamily: FONT }}>UML</span>
            {ecoreContent && (
              <div style={{ display: 'flex', gap: 4 }}>
                <PreviewBtn title="Open full-screen UML editor" onClick={() => setUmlExpanded(true)}>
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" />
                    <line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" />
                  </svg>
                </PreviewBtn>
                <PreviewBtn title="Zoom in" onClick={() => diagramRef.current?.zoomIn()}>
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </PreviewBtn>
                <PreviewBtn title="Zoom out" onClick={() => diagramRef.current?.zoomOut()}>
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </PreviewBtn>
                <PreviewBtn title="Fit to view" onClick={() => diagramRef.current?.fitToView()}>
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                    <path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                  </svg>
                </PreviewBtn>
              </div>
            )}
          </div>

          {/* Diagram card */}
          <div style={{ flex: 1, padding: '0 18px 18px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ flex: 1, position: 'relative', background: T.workspace, borderRadius: 10, border: `1px solid ${T.border}`, overflow: 'hidden', boxShadow: 'var(--v-card-shadow)' }}>
              {fetchingUml && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, color: T.muted }}>
                  <div style={{ width: 24, height: 24, border: `2.5px solid ${T.border}`, borderTop: `2.5px solid ${theme.icon}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                  <span style={{ fontSize: 12, fontFamily: FONT }}>Loading preview…</span>
                </div>
              )}
              {!fetchingUml && fetchError && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.faint, fontSize: 12, fontFamily: FONT }}>
                  Could not load UML preview
                </div>
              )}
              {!fetchingUml && !fetchError && !ecoreContent && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.faint, fontSize: 12, fontFamily: FONT }}>
                  No diagram available
                </div>
              )}
              {ecoreContent && (
                <UMLDiagram
                  ref={diagramRef}
                  ecoreContent={ecoreContent}
                  fileName={metaModelPreviewLayoutFileName(model.id, model.name)}
                  layoutScopeId={METAMODEL_PREVIEW_LAYOUT_SCOPE}
                  saveContext={umlSaveContext}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      {umlExpanded && ecoreContent && (
        <FloatingUMLPanel
          id={`metamodel-drawer-${model.id}`}
          title={model.name}
          fileName={metaModelPreviewLayoutFileName(model.id, model.name)}
          layoutScopeId={METAMODEL_PREVIEW_LAYOUT_SCOPE}
          ecoreContent={ecoreContent}
          saveContext={umlSaveContext}
          saveShortcutEnabled
          onClose={() => {
            setUmlExpanded(false);
            // The preview shares the layout key; pick up classes moved in the full-screen editor.
            diagramRef.current?.reloadLayout();
          }}
          onFocus={() => {}}
          ecoreFileId={ecoreFileId}
          fetchEcoreFile={onFetchFile}
          onEcoreContentUpdated={(content) => setEcoreContent(content)}
          zIndex={10001}
        />
      )}
    </div>
  );
};

// ── FieldLabel / PreviewBtn ───────────────────────────────────────────────────

const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{
    fontSize: 11, fontWeight: 700, color: T.secondary,
    marginBottom: 5, letterSpacing: '0.01em', fontFamily: FONT,
  }}>
    {children}
  </div>
);

const PreviewBtn: React.FC<{ title: string; onClick: () => void; children: React.ReactNode }> = ({ title, onClick, children }) => {
  const [hov, setHov] = React.useState(false);
  return (
    <button type="button"
      title={title} onClick={onClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        width: 24, height: 24, border: `1px solid ${T.border}`, borderRadius: 6,
        background: hov ? T.hover : T.surface, color: hov ? T.text : T.muted,
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.12s',
      }}
    >
      {children}
    </button>
  );
};

// ── SectionLabel ──────────────────────────────────────────────────────────────

const SectionLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{
    fontSize: 10, fontWeight: 700, color: T.muted,
    letterSpacing: '0.06em', textTransform: 'uppercase',
    padding: '2px 2px 6px',
  }}>
    {children}
  </div>
);

const MODEL_LIST_COLUMNS = {
  name: { flex: '1 1 0', minWidth: 0 } as React.CSSProperties,
  version: { flex: '0 0 72px', minWidth: 0 } as React.CSSProperties,
  domain: { flex: '0 0 110px', minWidth: 0 } as React.CSSProperties,
  date: { flex: '0 0 76px' } as React.CSSProperties,
  keywords: { flex: '0 0 48px' } as React.CSSProperties,
};

const MODEL_LIST_HEADER_COLUMNS = {
  Name: 'name',
  Version: 'version',
  Domain: 'domain',
  Created: 'date',
  Keywords: 'keywords',
} as const;

const ModelListHeader: React.FC = () => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 10px 2px' }}>
    <div style={{ width: 26, flexShrink: 0 }} />
    {(Object.keys(MODEL_LIST_HEADER_COLUMNS) as (keyof typeof MODEL_LIST_HEADER_COLUMNS)[]).map((label) => (
      <span
        key={label}
        style={{
          ...MODEL_LIST_COLUMNS[MODEL_LIST_HEADER_COLUMNS[label]],
          fontSize: 10,
          fontWeight: 700,
          color: T.muted,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
        }}
      >
        {label}
      </span>
    ))}
  </div>
);

// ── ModelCard ─────────────────────────────────────────────────────────────────

interface ModelCardProps {
  model: DrawerModel;
  onCanvas: boolean;
  onAdd: (model: DrawerModel) => void;
  onOpenDetail: (model: DrawerModel) => void;
}

const cardEllipsis: React.CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const ModelCardFields: React.FC<{ model: DrawerModel; nameColor: string; metaColor: string }> = ({
  model, nameColor, metaColor,
}) => {
  const version = displayMetaModelVersion(model.version);
  const theme = getTheme(model.domain);
  return (
    <>
      <span title={model.name} style={{ ...MODEL_LIST_COLUMNS.name, ...cardEllipsis, fontSize: 12, fontWeight: 700, color: nameColor }}>
        {model.name}
      </span>
      <span title={version} style={{ ...MODEL_LIST_COLUMNS.version, ...cardEllipsis, fontSize: 12, fontWeight: 700, color: nameColor, fontVariantNumeric: 'tabular-nums' }}>
        {version}
      </span>
      <div style={{ ...MODEL_LIST_COLUMNS.domain, ...cardEllipsis }}>
        {model.domain ? (
          <span style={{
            padding: '2px 7px', borderRadius: 20,
            background: theme.badge, color: theme.badgeText,
            fontSize: 9, fontWeight: 700, letterSpacing: '0.03em', textTransform: 'uppercase',
          }}>{model.domain}</span>
        ) : <span style={{ color: T.faint, fontSize: 10 }}>—</span>}
      </div>
      <div style={{ ...MODEL_LIST_COLUMNS.date, fontSize: 10, color: metaColor, whiteSpace: 'nowrap' }}>
        {formatDate(model.createdAt) ?? '—'}
      </div>
      <div style={{ ...MODEL_LIST_COLUMNS.keywords, fontSize: 10, color: metaColor, whiteSpace: 'nowrap' }}>
        {model.keyword && model.keyword.length > 0 ? `${model.keyword.length} kw` : '—'}
      </div>
    </>
  );
};

const ModelCard: React.FC<ModelCardProps> = ({ model, onCanvas, onAdd, onOpenDetail }) => {
  const [hovered, setHovered] = React.useState(false);
  const theme = getTheme(model.domain);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onOpenDetail(model);
  };

  const openDetailsFromKeyboard = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenDetail(model);
    }
  };

  if (onCanvas) {
    return (
      <button
        type="button"
        title="Right-click for details"
        aria-label={`View details for ${model.name}`}
        onContextMenu={handleContextMenu}
        onKeyDown={openDetailsFromKeyboard}
        style={{
          display: 'flex', flexDirection: 'row', alignItems: 'center',
          gap: 10, padding: '7px 10px', borderRadius: 'var(--v-radius-control)',
          background: T.mutedBg, border: `1.5px solid ${T.border}`,
          width: '100%', boxSizing: 'border-box', cursor: 'context-menu',
          fontFamily: 'inherit', textAlign: 'left',
        }}
      >
        {/* Same BoxIcon as library cards, muted */}
        <div style={{ flexShrink: 0 }}>
          <BoxIcon color={theme.icon} size={26} />
        </div>

        <ModelCardFields model={model} nameColor={T.text} metaColor={T.muted} />

        {/* Checkmark */}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, marginLeft: 'auto' }}>
          <circle cx="8" cy="8" r="7" fill="#dcfce7" stroke="#86efac" strokeWidth="1.2" />
          <polyline points="5,8.5 7,10.5 11,6" stroke="#16a34a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      </button>
    );
  }

  return (
    <button type="button"
      onClick={() => onAdd(model)}
      onContextMenu={handleContextMenu}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title="Click to add · Right-click for details"
      style={{
        display: 'flex', flexDirection: 'row', alignItems: 'center',
        gap: 10, padding: '7px 10px', border: 'none', borderRadius: 'var(--v-radius-control)',
        background: hovered ? shadeDown(theme.bg) : theme.bg,
        cursor: 'pointer', transition: 'all 0.14s',
        boxShadow: hovered ? '0 3px 10px rgba(0,0,0,0.10)' : '0 1px 3px rgba(0,0,0,0.05)',
        width: '100%', textAlign: 'left', overflow: 'hidden', boxSizing: 'border-box',
      }}
    >
      {/* BoxIcon */}
      <div style={{ flexShrink: 0 }}>
        <BoxIcon color={theme.icon} size={26} />
      </div>

      <ModelCardFields model={model} nameColor="#1e293b" metaColor="#475569" />
    </button>
  );
};

// ── helpers ───────────────────────────────────────────────────────────────────

// ── BoxIcon ───────────────────────────────────────────────────────────────────

const BoxIcon: React.FC<{ color: string; size?: number }> = ({ color, size = 38 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none">
    <path d="M16 5L27 11V21L16 27L5 21V11L16 5Z" stroke={color} strokeWidth="1.6" fill={color + '22'} strokeLinejoin="round" />
    <path d="M16 5V27" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
    <path d="M5 11L27 11" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
    <path d="M16 5L5 11L16 17L27 11L16 5Z" stroke={color} strokeWidth="1.3" fill={color + '18'} strokeLinejoin="round" />
  </svg>
);

// ── helpers ───────────────────────────────────────────────────────────────────

function shadeDown(hex: string): string {
  try {
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    const d = (v: number) => Math.max(0, v - 12).toString(16).padStart(2, '0');
    return `#${d(r)}${d(g)}${d(b)}`;
  } catch { return hex; }
}
