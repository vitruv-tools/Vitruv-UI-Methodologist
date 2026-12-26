import React, { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { MODAL_Z_INDEX, getAppPortalRoot, useModalBodyLock } from '../ui/modalUtils';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ThemeToggle } from '../ui/ThemeToggle';
import { UMLDiagram, UMLDiagramHandle, UmlDiagramSaveContext, WORKSPACE_DOT_BACKGROUND } from './UMLDiagram';
import { DIAGRAM_TOP_INSET_VAR } from './umlDiagramTheme';
import type { UmlSharedDocument } from '../../hooks/useUmlSharedDocument';
import type { Awareness } from 'y-protocols/awareness';

interface FloatingUMLPanelProps {
  id: string;
  title: string;
  fileName: string;
  layoutScopeId: string;
  ecoreContent: string;
  saveContext?: UmlDiagramSaveContext;
  /**
   * In a project: the diagram shows and changes the metamodel in the shared document, live for
   * everyone. There is nothing to reload or save, so Reload is left out.
   */
  shared?: UmlSharedDocument;
  /** Legacy props — no longer used, kept for call-site compatibility */
  initialTop?: number;
  initialRight?: number;
  panelWidth?: number;
  panelHeight?: number;
  zIndex: number;
  onFocus: (id: string) => void;
  onClose: (id: string) => void;
  /** Navigate to the app home/overview page (e.g. `/`). */
  onHome?: () => void;
  /** Reload diagram content; return fresh ecore XML when fetched from API. */
  onRefresh?: () => string | void | Promise<string | void>;
  /** File id used to fetch the latest ecore from the API on reload. */
  ecoreFileId?: number;
  /** Fetch ecore XML by file id (defaults to api wiring at call sites). */
  fetchEcoreFile?: (fileId: number) => Promise<string>;
  /** Called after a successful server fetch so parent state stays in sync. */
  onEcoreContentUpdated?: (content: string) => void;
  refreshing?: boolean;
  /** When true, UML diagram is view-only (no class/relationship edits). */
  viewOnly?: boolean;
  /** When true, Cmd/Ctrl+S saves the diagram instead of opening the browser's "Save Page As" dialog. */
  saveShortcutEnabled?: boolean;
  awareness?: Awareness | null;
  cursorName?: string;
}

const PAGE_TOOLBAR_TOP = 12;
const PAGE_TOOLBAR_HEIGHT = 44;

/** The page toolbar floats over the diagram, so the diagram's own toolbars start below it. */
const DIAGRAM_AREA_STYLE = {
  flex: 1,
  overflow: 'hidden',
  position: 'relative',
  minHeight: 0,
  [DIAGRAM_TOP_INSET_VAR]: `${PAGE_TOOLBAR_TOP + PAGE_TOOLBAR_HEIGHT}px`,
} as CSSProperties;

/** Vitruv toolbar tokens — aligned with UMLDiagram / canvas */
const V = {
  primary: 'var(--v-brand)',
  primarySoft: 'var(--v-uml-primary-soft)',
  primaryBorder: 'var(--v-uml-primary-border)',
  primaryRing: 'color-mix(in srgb, var(--v-brand) 15%, transparent)',
  ink: 'var(--v-text)',
  text: 'var(--v-text-secondary)',
  textMuted: 'var(--v-text-muted)',
  border: 'var(--v-border)',
  surface: 'var(--v-surface)',
  surfaceHover: 'var(--v-surface-hover)',
} as const;

const ToolbarDivider = () => (
  <div style={{ width: 1, height: 22, background: V.border, margin: '0 5px', flexShrink: 0 }} />
);

const BackIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
);

const RefreshIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
);

export const FloatingUMLPanel: React.FC<FloatingUMLPanelProps> = ({
  id, title, fileName, layoutScopeId, ecoreContent, saveContext, shared, zIndex = MODAL_Z_INDEX, onClose,
  onHome, onRefresh, ecoreFileId, fetchEcoreFile, onEcoreContentUpdated, refreshing = false,
  viewOnly = false, saveShortcutEnabled = false, awareness = null, cursorName = 'User',
}) => {
  const diagramRef = useRef<UMLDiagramHandle>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const ecoreContentRef = useRef(ecoreContent);
  ecoreContentRef.current = ecoreContent;
  const ecoreFileIdRef = useRef(ecoreFileId);
  ecoreFileIdRef.current = ecoreFileId;
  const panelZ = Math.max(zIndex, MODAL_Z_INDEX);
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const pendingCloseRef = useRef<(() => void) | null>(null);

  useModalBodyLock(true);

  // Move the keyboard focus into the editor when it opens. Otherwise it stays
  // on whatever opened it, e.g. a model card on the project canvas, which
  // stops every key, so the editor's shortcuts (copy, paste, undo) never fire.
  useEffect(() => {
    const page = pageRef.current;
    if (page && !page.contains(document.activeElement)) {
      page.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => () => {
    diagramRef.current?.flushLayout?.();
  }, []);

  useEffect(() => {
    if (ecoreContent?.trim() || ecoreFileId == null || !fetchEcoreFile) return;
    let cancelled = false;
    void (async () => {
      try {
        const next = await fetchEcoreFile(ecoreFileId);
        if (cancelled || !next?.trim()) return;
        onEcoreContentUpdated?.(next);
        diagramRef.current?.reload?.(next);
      } catch {
        // Parent may show an error when the user opens the panel manually.
      }
    })();
    return () => { cancelled = true; };
  }, [ecoreContent, ecoreFileId, fetchEcoreFile, onEcoreContentUpdated]);

  const doClose = useCallback(() => {
    diagramRef.current?.flushLayout?.();
    onClose(id);
  }, [id, onClose]);

  const requestClose = useCallback((afterClose?: () => void) => {
    diagramRef.current?.flushLayout?.();
    if (diagramRef.current?.isDirty?.()) {
      pendingCloseRef.current = afterClose ?? doClose;
      setShowUnsavedDialog(true);
      return;
    }
    if (afterClose) {
      afterClose();
    } else {
      doClose();
    }
  }, [doClose]);

  const handleBack = useCallback(() => {
    requestClose();
  }, [requestClose]);

  const handleLogoClick = useCallback(() => {
    if (onHome) {
      requestClose(onHome);
    }
  }, [onHome, requestClose]);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing || refreshing) return;
    setIsRefreshing(true);
    setRefreshMessage('');
    try {
      let next = ecoreContentRef.current;
      const fileId = ecoreFileIdRef.current;

      if (fetchEcoreFile && fileId != null) {
        next = await fetchEcoreFile(fileId);
        onEcoreContentUpdated?.(next);
      } else if (onRefresh) {
        const fresh = await onRefresh();
        if (typeof fresh === 'string' && fresh.length > 0) {
          next = fresh;
        }
      }

      diagramRef.current?.reload?.(next);
      setRefreshMessage('Reloaded');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reload failed';
      setRefreshMessage(msg);
      diagramRef.current?.reload?.(ecoreContentRef.current);
    } finally {
      setIsRefreshing(false);
      setTimeout(() => setRefreshMessage(''), 3000);
    }
  }, [fetchEcoreFile, onRefresh, onEcoreContentUpdated, isRefreshing, refreshing]);

  const saveFromShortcut = useCallback((focusedField: HTMLElement | null) => {
    if (viewOnly || !saveContext) return;
    // Inline inputs commit their value on blur, just like when the Save button is clicked.
    focusedField?.blur();
    // Save on the next tick so that the committed edit is part of the saved model.
    setTimeout(() => {
      const diagram = diagramRef.current;
      if (diagram?.isDirty?.()) void diagram.save?.();
    }, 0);
  }, [saveContext, viewOnly]);

  // Undo/redo shortcuts are handled by UMLDiagram itself; handling them here
  // too would undo two steps per Ctrl/Cmd+Z.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const mod = e.ctrlKey || e.metaKey;

      if (saveShortcutEnabled && mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        saveFromShortcut(inField ? e.target as HTMLElement : null);
        return;
      }

      if (e.key === 'Escape') {
        if (diagramRef.current?.tryEscape?.()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        handleBack();
      }
    };
    globalThis.addEventListener('keydown', onKeyDown);
    return () => globalThis.removeEventListener('keydown', onKeyDown);
  }, [handleBack, saveFromShortcut, saveShortcutEnabled]);

  const showSpinner = refreshing || isRefreshing;
  const appPortalRoot = getAppPortalRoot();

  return ReactDOM.createPortal(
    <div
      ref={pageRef}
      tabIndex={-1}
      data-testid="uml-fullscreen-page"
      style={{
        outline: 'none',
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: panelZ,
        pointerEvents: 'auto',
        ...WORKSPACE_DOT_BACKGROUND,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <style>{`@keyframes uml-spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}`}</style>

      <div
        data-testid="uml-page-toolbar"
        style={{
          position: 'absolute',
          top: PAGE_TOOLBAR_TOP,
          left: 12,
          zIndex: 40,
          background: 'var(--v-chrome-bg)',
          border: `1px solid ${V.primaryBorder}`,
          boxShadow: `0 4px 14px ${V.primaryRing}, 0 0 0 1px color-mix(in srgb, var(--v-brand) 5%, transparent)`,
          display: 'flex',
          alignItems: 'center',
          height: PAGE_TOOLBAR_HEIGHT,
          padding: '0 8px',
          gap: 3,
          borderRadius: 10,
          maxWidth: 'calc(100vw - 28px)',
        }}
      >
        {onHome ? (
          <button
            type="button"
            data-testid="uml-toolbar-logo"
            title="Back to overview"
            aria-label="Back to overview"
            onClick={handleLogoClick}
            style={{
              border: 'none',
              background: 'transparent',
              padding: 0,
              margin: '0 2px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0,
              transition: 'opacity 0.15s, transform 0.15s',
              opacity: 1,
            }}
            onMouseEnter={e => {
              const button = e.currentTarget;
              button.style.opacity = '0.8';
              button.style.transform = 'scale(1.04)';
            }}
            onMouseLeave={e => {
              const button = e.currentTarget;
              button.style.opacity = '1';
              button.style.transform = 'scale(1)';
            }}
          >
            <img
              src={`${process.env.PUBLIC_URL}/assets/vitruvius1.png`}
              alt=""
              aria-hidden="true"
              style={{
                width: 26,
                height: 26,
                borderRadius: 7,
                display: 'block',
              }}
            />
          </button>
        ) : (
          <img
            src={`${process.env.PUBLIC_URL}/assets/vitruvius1.png`}
            alt="Vitruvius"
            title="Vitruvius"
            data-testid="uml-toolbar-logo"
            style={{
              width: 26,
              height: 26,
              borderRadius: 7,
              flexShrink: 0,
              margin: '0 2px',
              cursor: 'default',
              opacity: 0.95,
            }}
          />
        )}

        <ToolbarDivider />

        <button
          type="button"
          data-testid="uml-page-back"
          title="Back"
          onClick={handleBack}
          style={{
            width: 34,
            height: 34,
            border: `1px solid ${V.border}`,
            borderRadius: 'var(--v-radius-control)',
            background: V.surface,
            color: V.ink,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            transition: 'all 0.12s',
          }}
          onMouseEnter={e => {
            const b = e.currentTarget;
            b.style.background = V.surfaceHover;
            b.style.borderColor = V.primaryBorder;
            b.style.color = V.primary;
          }}
          onMouseLeave={e => {
            const b = e.currentTarget;
            b.style.background = V.surface;
            b.style.borderColor = V.border;
            b.style.color = V.ink;
          }}
        >
          <BackIcon />
        </button>

        <ToolbarDivider />

        <span
          data-testid="uml-toolbar-badge"
          style={{
            padding: '4px 11px',
            borderRadius: 7,
            background: V.primarySoft,
            border: `1px solid ${V.primaryBorder}`,
            color: V.primary,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            flexShrink: 0,
          }}
        >
          UML
        </span>

        <ToolbarDivider />

        <span
          title={title}
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: V.ink,
            maxWidth: 240,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            padding: '0 6px',
            flexShrink: 1,
            minWidth: 0,
          }}
        >
          {title}
        </span>

        {!shared && (
          <>
            <ToolbarDivider />

            <ToolbarBtn
              title="Reload diagram"
              label="Reload"
              data-testid="uml-toolbar-reload"
              onClick={() => { void handleRefresh(); }}
              spinning={showSpinner}
            >
              <RefreshIcon />
            </ToolbarBtn>
          </>
        )}
        {refreshMessage && (
          <span
            data-testid="uml-reload-message"
            style={{
              fontSize: 12,
              color: refreshMessage === 'Reloaded' ? V.primary : '#dc2626',
              fontWeight: 600,
              padding: '0 8px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {refreshMessage}
          </span>
        )}

        <ToolbarDivider />
        <ThemeToggle />
      </div>

      <div style={DIAGRAM_AREA_STYLE}>
        <UMLDiagram
          ref={diagramRef}
          ecoreContent={ecoreContent}
          fileName={fileName}
          layoutScopeId={layoutScopeId}
          saveContext={saveContext}
          shared={shared}
          interactive={!viewOnly}
          awareness={awareness}
          cursorName={cursorName}
        />

        <div style={{
          position: 'absolute',
          bottom: 16,
          right: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          zIndex: 30,
        }}>
          <ZoomButton title="Zoom in" onClick={() => diagramRef.current?.zoomIn()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </ZoomButton>

          <ZoomButton title="Zoom out" onClick={() => diagramRef.current?.zoomOut()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </ZoomButton>

          <ZoomButton title="Fit to view" onClick={() => diagramRef.current?.fitToView()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3H5a2 2 0 0 0-2 2v3" />
              <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
              <path d="M3 16v3a2 2 0 0 0 2 2h3" />
              <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
          </ZoomButton>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showUnsavedDialog}
        title="Unsaved Changes"
        message="You have unsaved changes. Are you sure you want to close without saving?"
        confirmText="Close without saving"
        cancelText="Keep editing"
        variant="danger"
        zIndex={panelZ + 1}
        onConfirm={() => {
          setShowUnsavedDialog(false);
          const action = pendingCloseRef.current ?? doClose;
          pendingCloseRef.current = null;
          action();
        }}
        onCancel={() => {
          setShowUnsavedDialog(false);
          pendingCloseRef.current = null;
        }}
      />
    </div>,
    appPortalRoot,
  );
};

const getToolbarBtnStyle = (
  disabled: boolean,
  hov: boolean,
  label?: string,
): React.CSSProperties => {
  let borderColor: string = V.border;
  if (!disabled && hov) {
    borderColor = V.primaryBorder;
  }

  let background: string = V.surface;
  if (disabled) {
    background = 'var(--v-surface-muted)';
  } else if (hov) {
    background = V.surfaceHover;
  }

  let color: string = V.ink;
  if (disabled) {
    color = '#cbd5e1';
  } else if (hov) {
    color = V.primary;
  }

  return {
    height: 34,
    minWidth: label ? 88 : 34,
    padding: label ? '0 10px' : 0,
    border: `1px solid ${borderColor}`,
    borderRadius: 'var(--v-radius-control)',
    background,
    color,
    cursor: disabled ? 'default' : 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    fontSize: 11,
    fontWeight: 600,
    transition: 'all 0.12s',
    flexShrink: 0,
    opacity: disabled ? 0.55 : 1,
    boxShadow: hov && !disabled ? `0 0 0 2px ${V.primaryRing}` : 'none',
  };
};

const renderToolbarBtnContent = (
  spinning: boolean | undefined,
  children: React.ReactNode,
  label?: string,
): React.ReactNode => {
  if (spinning) {
    return (
      <span style={{
        width: 14,
        height: 14,
        border: '2px solid var(--v-border)',
        borderTopColor: V.primary,
        borderRadius: '50%',
        animation: 'uml-spin 0.7s linear infinite',
        display: 'inline-block',
      }} />
    );
  }

  return (
    <>
      {children}
      {label ? <span>{label}</span> : null}
    </>
  );
};

const ToolbarBtn: React.FC<{
  title: string;
  label?: string;
  onClick: () => void;
  children: React.ReactNode;
  spinning?: boolean;
  disabled?: boolean;
  'data-testid'?: string;
}> = ({ title, onClick, children, spinning, disabled = false, label, 'data-testid': testId }) => {
  const [hov, setHov] = useState(false);
  return (
    <button
      type="button"
      title={title}
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={getToolbarBtnStyle(disabled, hov, label)}
    >
      {renderToolbarBtnContent(spinning, children, label)}
    </button>
  );
};

const ZoomButton: React.FC<{ title: string; onClick: () => void; children: React.ReactNode }> = ({
  title, onClick, children,
}) => {
  const [hov, setHov] = React.useState(false);
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        width: 32, height: 32,
        border: '1px solid var(--v-border)',
        borderRadius: 'var(--v-radius-control)',
        background: hov ? 'var(--v-chrome-hover)' : 'var(--v-chrome-bg)',
        color: hov ? 'var(--v-chrome-icon-hover)' : 'var(--v-chrome-icon)',
        boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
        cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.12s',
      }}
    >
      {children}
    </button>
  );
};
