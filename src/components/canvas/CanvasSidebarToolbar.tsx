import React, { useEffect, useRef, useState } from 'react';
import { HoverTooltip } from '../ui/HoverTooltip';

interface CanvasSidebarToolbarProps {
  readOnly?: boolean;
  addReactionMode: boolean;
  onToggleReactionMode: () => void;
  onOpenReactionEditor?: () => void;
  onOpenCorrespondences?: () => void;
  onToggleModelDrawer: () => void;
  onOpenUtilityMethods?: () => void;
  onOpenScenarios?: () => void;
  onDownloadProject: () => void;
  onDownloadJar: () => void;
  onDownloadBundle: () => void;
  onSaveChanges: () => void;
  /** Changes are saved automatically through live collaboration, so there is no Save. */
  collaborative?: boolean;
  onCheckBuild: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  downloadingProject: boolean;
  downloadingJar: boolean;
  downloadingBundle: boolean;
  savingChanges: boolean;
  checkingBuild: boolean;
  /** The JAR and the easy deploy package come from the latest published version; disabled without one. */
  hasPublishedVersion?: boolean;
}

const PUBLISH_FIRST_HINT = 'Publish first';

/** Left edge shared by the floating chrome on the canvas. */
export const CANVAS_CHROME_EDGE = 14;
/** Width of the tool column. The project card starts to the right of this. */
export const CANVAS_SIDEBAR_WIDTH = 64;
/** Gap between the tool column and the project card. */
export const CANVAS_CHROME_GAP = 12;
/** Where the project card sits so it does not cover the toolbar. */
export const CANVAS_PROJECT_CONTROLS_LEFT =
  CANVAS_CHROME_EDGE + CANVAS_SIDEBAR_WIDTH + CANVAS_CHROME_GAP;

const sidebarStackStyle: React.CSSProperties = {
  position: 'fixed',
  left: CANVAS_CHROME_EDGE,
  top: '50%',
  transform: 'translateY(-50%)',
  // Above the project card (400), so a menu that opens beside a tool is not covered by it.
  zIndex: 410,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
};

const sidebarCardStyle: React.CSSProperties = {
  position: 'relative',
  left: 'auto',
  top: 'auto',
  zIndex: 'auto',
  background: 'var(--v-chrome-bg)',
  borderRadius: 8,
  boxShadow: '0 4px 16px rgba(0,0,0,0.13), 0 0 0 1px rgba(0,0,0,0.07)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  width: CANVAS_SIDEBAR_WIDTH,
  padding: '6px 0',
  gap: 1,
};

interface SidebarButtonProps {
  label: string;
  description?: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  filled?: boolean;
  disabled?: boolean;
  loading?: boolean;
  color?: string;
  /** Marks the button for the project tour (`data-tour`). */
  tourId?: string;
}

function getSidebarButtonBackground(
  isFilled: boolean,
  activeColor: string,
  hovered: boolean,
  disabled?: boolean,
): string {
  if (isFilled) return activeColor;
  if (hovered && !disabled) return 'var(--v-chrome-hover)';
  return 'transparent';
}

function getSidebarButtonIconColor(
  disabled: boolean | undefined,
  isFilled: boolean,
  hovered: boolean,
): string {
  if (disabled) return '#c8d3dd';
  if (isFilled) return '#ffffff';
  if (hovered) return 'var(--v-chrome-icon-hover)';
  return 'var(--v-chrome-icon)';
}

const SidebarButton: React.FC<SidebarButtonProps> = ({
  label,
  description,
  onClick,
  children,
  active,
  filled,
  disabled,
  loading,
  color,
  tourId,
}) => {
  const [hovered, setHovered] = useState(false);
  const activeColor = color || '#049484';
  const isFilled = Boolean(filled || active);
  const background = getSidebarButtonBackground(isFilled, activeColor, hovered, disabled);
  const iconColor = getSidebarButtonIconColor(disabled, isFilled, hovered);
  const ariaLabel = description ? `${label}. ${description}` : label;

  return (
    <HoverTooltip label={label} description={description}>
      <button
        type="button"
        aria-label={ariaLabel}
        data-tour={tourId}
        onClick={disabled ? undefined : onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          width: 52, height: 52, border: 'none',
          borderRadius: 6, background, color: iconColor,
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.12s', flexShrink: 0,
        }}
      >
        <span style={loading ? { animation: 'spin 0.9s linear infinite', display: 'flex' } : undefined}>
          {children}
        </span>
      </button>
    </HoverTooltip>
  );
};

const SidebarDivider = () => (
  <div style={{ width: 44, height: 1, background: '#e2e8f0', margin: '3px 0', flexShrink: 0 }} />
);

const PlusBoxIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="7" x2="12" y2="17" />
    <line x1="7" y1="12" x2="17" y2="12" />
  </svg>
);

/** A toolbox: the utility methods are reusable tools for reactions. */
const ToolboxIcon = () => (
  <svg aria-hidden="true" data-icon="toolbox" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="8" width="18" height="12" rx="2" />
    <path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
    <line x1="3" y1="13" x2="21" y2="13" />
    <line x1="12" y1="12" x2="12" y2="14" />
  </svg>
);

/** A numbered list of steps. */
const ScenariosIcon = () => (
  <svg aria-hidden="true" data-icon="scenarios" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 5h1v4" />
    <path d="M4 15h2l-2 4h2" />
    <line x1="10" y1="7" x2="20" y2="7" />
    <line x1="10" y1="17" x2="20" y2="17" />
  </svg>
);

const PointerIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 4l7 18 3-7 7-3z" />
  </svg>
);

const ReactionIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="5" y1="19" x2="19" y2="5" />
    <polyline points="9 5 19 5 19 15" />
  </svg>
);

/** Two columns of classes with lines between them. */
const CorrespondencesIcon = () => (
  <svg aria-hidden="true" data-icon="correspondences" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="4" width="6" height="5" rx="1" />
    <rect x="2" y="15" width="6" height="5" rx="1" />
    <rect x="16" y="4" width="6" height="5" rx="1" />
    <rect x="16" y="15" width="6" height="5" rx="1" />
    <line x1="8" y1="6.5" x2="16" y2="6.5" />
    <line x1="8" y1="6.5" x2="16" y2="17.5" />
  </svg>
);

const UndoIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7h11a5 5 0 0 1 0 10H3" />
    <polyline points="7 3 3 7 7 11" />
  </svg>
);

const RedoIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 7H10a5 5 0 0 0 0 10h11" />
    <polyline points="17 3 21 7 17 11" />
  </svg>
);

const CheckBuildIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="4 12 9 17 20 6" />
  </svg>
);

const DownloadIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="3" x2="12" y2="15" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="4" y1="20" x2="20" y2="20" />
  </svg>
);

const PackageIcon = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 8v8a2 2 0 0 1-1 1.73l-7 4a2 2 0 0 1-2 0l-7-4A2 2 0 0 1 3 16V8" />
    <path d="M3.27 6.96 12 12l8.73-5.04" />
    <path d="M12 22.08V12" />
    <path d="M12 2 3 7l9 5 9-5-9-5Z" />
  </svg>
);

const JarIcon = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2v6h6" />
    <path d="m10 13-2 2 2 2" />
    <path d="m14 17 2-2-2-2" />
  </svg>
);

const ZipIcon = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 2H8a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Z" />
    <path d="M12 2v20" strokeDasharray="2 2" />
  </svg>
);

function getDownloadMenuItemBackground(hovered: boolean, disabled?: boolean): string {
  if (disabled) return 'transparent';
  return hovered ? 'var(--v-chrome-hover)' : 'transparent';
}

const DownloadMenuItem: React.FC<{
  label: string;
  sublabel: string;
  icon: React.ReactNode;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}> = ({ label, sublabel, icon, disabled, loading, onClick }) => {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        width: '100%', padding: '8px 10px', border: 'none', borderRadius: 6,
        background: getDownloadMenuItemBackground(hovered, disabled),
        color: disabled ? 'var(--v-text-faint)' : 'var(--v-text)',
        cursor: disabled ? 'not-allowed' : 'pointer', textAlign: 'left',
        transition: 'background 0.1s',
      }}
    >
      <span style={{
        display: 'flex', flexShrink: 0, color: disabled ? '#c8d3dd' : '#049484',
        animation: loading ? 'spin 0.9s linear infinite' : undefined,
      }}
      >
        {icon}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 11, color: 'var(--v-text-muted)', fontWeight: 400, marginTop: 1 }}>{sublabel}</div>
      </div>
    </button>
  );
};

const SaveIcon = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <rect x="8" y="3" width="8" height="6" />
    <rect x="7" y="13" width="10" height="8" />
  </svg>
);

export const CanvasSidebarToolbar: React.FC<CanvasSidebarToolbarProps> = ({
  readOnly = false,
  addReactionMode,
  onToggleReactionMode,
  onOpenReactionEditor,
  onOpenCorrespondences,
  onToggleModelDrawer,
  onOpenUtilityMethods,
  onOpenScenarios,
  onDownloadProject,
  onDownloadJar,
  onDownloadBundle,
  onSaveChanges,
  collaborative = false,
  onCheckBuild,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  downloadingProject,
  downloadingJar,
  downloadingBundle,
  savingChanges,
  checkingBuild,
  hasPublishedVersion = true,
}) => {
  const downloading = downloadingProject || downloadingJar || downloadingBundle;
  const busy = downloading || savingChanges || checkingBuild;
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showDownloadMenu) return;
    const handler = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as unknown as HTMLElement)) {
        setShowDownloadMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showDownloadMenu]);

  return (
    <div data-testid="canvas-sidebar" style={sidebarStackStyle}>
      <div style={sidebarCardStyle}>
        <SidebarButton
          label="Select"
          description="Move and select elements on the canvas"
          active={!addReactionMode}
          onClick={() => { if (addReactionMode) onToggleReactionMode(); }}
        >
          <PointerIcon />
        </SidebarButton>

        <SidebarDivider />

        <div ref={downloadMenuRef} style={{ position: 'relative' }}>
          <SidebarButton
            label="Download"
            tourId="download"
            description="Export this project"
            onClick={() => setShowDownloadMenu(current => !current)}
            loading={downloading}
            disabled={busy}
            active={showDownloadMenu}
          >
            <DownloadIcon />
          </SidebarButton>

          {showDownloadMenu && (
            <div style={{
              position: 'absolute',
              left: 'calc(100% + 8px)',
              top: 0,
              background: 'var(--v-chrome-bg)',
              borderRadius: 10,
              boxShadow: '0 8px 32px rgba(0,0,0,0.16), 0 0 0 1px rgba(0,0,0,0.07)',
              padding: '6px',
              zIndex: 500,
              minWidth: 240,
            }}
            >
              <DownloadMenuItem
                label="Project export"
                sublabel="Maven project to build yourself (ZIP)"
                icon={<ZipIcon />}
                loading={downloadingProject}
                disabled={busy}
                onClick={() => { setShowDownloadMenu(false); onDownloadProject(); }}
              />
              <DownloadMenuItem
                label="Runnable JAR"
                sublabel={hasPublishedVersion ? 'Latest published version, start with java -jar' : PUBLISH_FIRST_HINT}
                icon={<JarIcon />}
                loading={downloadingJar}
                disabled={busy || !hasPublishedVersion}
                onClick={() => { setShowDownloadMenu(false); onDownloadJar(); }}
              />
              <DownloadMenuItem
                label="Easy deploy package"
                sublabel={hasPublishedVersion ? 'Latest published version: JAR, docs, and scripts' : PUBLISH_FIRST_HINT}
                icon={<PackageIcon />}
                loading={downloadingBundle}
                disabled={busy || !hasPublishedVersion}
                onClick={() => { setShowDownloadMenu(false); onDownloadBundle(); }}
              />
            </div>
          )}
        </div>

        {!readOnly && !collaborative && (
          <SidebarButton
            label="Save"
            description="Save changes to this project"
            onClick={onSaveChanges}
            loading={savingChanges}
            disabled={savingChanges}
          >
            <SaveIcon />
          </SidebarButton>
        )}

        {!readOnly && (
          <SidebarButton
            label="Check build"
            tourId="check-build"
            description="Verify the project compiles successfully"
            onClick={onCheckBuild}
            loading={checkingBuild}
            disabled={busy}
            color="#049484"
          >
            <CheckBuildIcon />
          </SidebarButton>
        )}

        {!readOnly && <SidebarDivider />}

        {readOnly && (
          <SidebarButton
            label="View reaction"
            tourId="view-reaction"
            description="Select a connection line, then click to open the code"
            onClick={() => onOpenReactionEditor?.()}
          >
            <ReactionIcon />
          </SidebarButton>
        )}

        {!readOnly && <SidebarDivider />}

        {onOpenCorrespondences && (
          <SidebarButton
            label="Correspondences"
            description="See which classes of related meta-models correspond"
            onClick={onOpenCorrespondences}
          >
            <CorrespondencesIcon />
          </SidebarButton>
        )}

        {onOpenUtilityMethods && (
          <SidebarButton
            label="Utility Methods"
            description={readOnly
              ? 'View the utility methods available to reactions'
              : 'Define utility methods for reactions'}
            onClick={onOpenUtilityMethods}
          >
            <ToolboxIcon />
          </SidebarButton>
        )}

        {onOpenScenarios && (
          <SidebarButton
            label="Change scenarios"
            description={readOnly
              ? 'View the change scenarios of this project'
              : 'Describe use cases as sequences of changes'}
            onClick={onOpenScenarios}
          >
            <ScenariosIcon />
          </SidebarButton>
        )}

        {!readOnly && (
          <SidebarButton
            label="Add meta-models"
            tourId="add-meta-models"
            description="Open the meta-model drawer to add models to the canvas"
            onClick={onToggleModelDrawer}
          >
            <PlusBoxIcon />
          </SidebarButton>
        )}
      </div>

      {!readOnly && (
        <div style={sidebarCardStyle}>
          <SidebarButton
            label="Undo"
            description={canUndo ? 'Undo the last action' : 'Nothing to undo'}
            onClick={onUndo}
            disabled={!canUndo}
          >
            <UndoIcon />
          </SidebarButton>
          <SidebarButton
            label="Redo"
            description={canRedo ? 'Redo the last undone action' : 'Nothing to redo'}
            onClick={onRedo}
            disabled={!canRedo}
          >
            <RedoIcon />
          </SidebarButton>
        </div>
      )}
    </div>
  );
};
