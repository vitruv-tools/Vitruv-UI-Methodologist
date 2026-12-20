import React, { useState } from 'react';
import { CANVAS_CHROME_EDGE, CANVAS_PROJECT_CONTROLS_LEFT } from './CanvasSidebarToolbar';
import { ProjectPickerMenu } from './ProjectPickerMenu';
import { VsumLineStyleMenu } from './VsumLineStyleMenu';

interface CanvasProjectControlsProps {
  readOnly?: boolean;
  sharedByLabel?: string;
  /** Text of the view-only badge instead of "Shared by …" / "View only", e.g. set by a host that embeds the canvas. */
  readOnlyLabel?: string;
  projectName: string;
  projectId?: number;
  openProjectIds: number[];
  editingName: boolean;
  nameInput: string;
  savingName: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onSelectProject: (projectId: number, name: string, accessRole?: string) => void;
  onStartRename: () => void;
  onNameInputChange: (value: string) => void;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  loading: boolean;
  addReactionMode?: boolean;
  onToggleReactionMode?: () => void;
  reactionLineStyle?: 'dashed' | 'solid';
  onReactionLineStyleChange?: (style: 'dashed' | 'solid') => void;
  /** Number of validation problems; the counter is hidden when 0 or omitted. */
  validationProblemCount?: number;
  onShowValidationProblems?: () => void;
  /** Publish button; shown to owners and members only (hidden when `readOnly`). */
  onPublish?: () => void;
  /** Whether a publish of the project is running, started by this user or another one. */
  publishing?: boolean;
  /** Who started the running publish, if known: shown as "‹name› is publishing…", also to viewers. */
  publishingBy?: string | null;
  /** Label of the latest published version, e.g. "v4 · 5 Nov"; "Not published yet" when null. */
  latestVersionLabel?: string | null;
  /** Opens the latest published version read-only; the label is a button only with a version. */
  onOpenLatestVersion?: () => void;
  /** The Vitruvius logo, which leads back to the overview; hidden by hosts that embed the canvas. */
  showLogo?: boolean;
  /**
   * The left toolbar is on screen. The card then starts to its right, so the tools stay clickable.
   * Without the toolbar (constraints, metrics) the card keeps the left edge.
   */
  avoidSidebar?: boolean;
}

/** "v4 · 5 Nov" for a published version, or null without one. */
export function formatVersionLabel(
  version: { number: number; createdAt?: string } | null | undefined,
): string | null {
  if (!version) return null;
  const raw = version.createdAt;
  const date = raw ? new Date(raw) : null;
  if (!date || Number.isNaN(date.getTime())) return `v${version.number}`;
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `v${version.number} · ${day}`;
}

const PROJECT_CONTROLS_TOP = 14;
const PROJECT_CONTROLS_ROW_HEIGHT = 44;

/**
 * Where panels that fill the canvas below the project controls start: under the block's three
 * rows and their two divider lines, with the same 14 px gap as above it.
 */
export const CANVAS_OVERLAY_TOP = PROJECT_CONTROLS_TOP * 2 + PROJECT_CONTROLS_ROW_HEIGHT * 3 + 2;

function publishingLabel(publishingBy: string | null): string {
  return publishingBy ? `${publishingBy} is publishing…` : 'Publishing…';
}

const latestVersionStyle: React.CSSProperties = {
  marginLeft: 6,
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--v-text-muted)',
  whiteSpace: 'nowrap',
};

function projectControlsLeft(avoidSidebar: boolean): number {
  return avoidSidebar ? CANVAS_PROJECT_CONTROLS_LEFT : CANVAS_CHROME_EDGE;
}

const projectControlsStyle: React.CSSProperties = {
  position: 'absolute',
  top: PROJECT_CONTROLS_TOP,
  left: CANVAS_CHROME_EDGE,
  borderRadius: 8,
  zIndex: 400,
  background: 'var(--v-chrome-bg)',
  boxShadow: '0 4px 16px rgba(0,0,0,0.13), 0 0 0 1px rgba(0,0,0,0.07)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'stretch',
  padding: '0 6px',
};

/** One line of the block; each group that used to follow a divider gets its own line. */
const projectControlsRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  height: PROJECT_CONTROLS_ROW_HEIGHT,
  gap: 2,
};

const ProjectControlsDivider = () => (
  <div style={{ width: 1, height: 22, background: 'var(--v-chrome-divider)', margin: '0 5px', flexShrink: 0 }} />
);

const ProjectControlsRowDivider = () => (
  <hr
    style={{ height: 1, border: 'none', background: 'var(--v-chrome-divider)', margin: '0 5px', flexShrink: 0 }}
  />
);

interface ProjectControlButtonProps {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
  active?: boolean;
  spinning?: boolean;
}

function getProjectControlButtonBackground(
  active: boolean | undefined,
  hovered: boolean,
): string {
  if (active) return '#049484';
  if (hovered) return 'var(--v-chrome-hover)';
  return 'transparent';
}

function getProjectControlButtonColor(
  active: boolean | undefined,
  hovered: boolean,
): string {
  if (active) return '#ffffff';
  if (hovered) return 'var(--v-chrome-icon-hover)';
  return 'var(--v-chrome-icon)';
}

const ProjectControlButton: React.FC<ProjectControlButtonProps> = ({
  onClick,
  title,
  children,
  active,
  spinning,
}) => {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative', width: 34, height: 34, border: 'none', borderRadius: 6,
        background: getProjectControlButtonBackground(active, hovered),
        color: getProjectControlButtonColor(active, hovered),
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 0.12s', flexShrink: 0,
      }}
    >
      <span style={spinning ? { animation: 'spin 0.9s linear infinite', display: 'flex' } : undefined}>
        {children}
      </span>
    </button>
  );
};

const RefreshIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
);

const PencilIcon = () => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);

const CheckIcon = () => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const XIcon = () => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const CanvasProjectControls: React.FC<CanvasProjectControlsProps> = ({
  readOnly = false,
  sharedByLabel,
  readOnlyLabel,
  projectName,
  projectId,
  openProjectIds,
  editingName,
  nameInput,
  savingName,
  onBack,
  onRefresh,
  onSelectProject,
  onStartRename,
  onNameInputChange,
  onConfirmRename,
  onCancelRename,
  loading,
  addReactionMode = false,
  onToggleReactionMode,
  reactionLineStyle = 'dashed',
  onReactionLineStyleChange,
  validationProblemCount = 0,
  onShowValidationProblems,
  onPublish,
  publishing = false,
  publishingBy = null,
  latestVersionLabel,
  onOpenLatestVersion,
  showLogo = true,
  avoidSidebar = false,
}) => (
  <div
    data-testid="project-controls"
    style={{ ...projectControlsStyle, left: projectControlsLeft(avoidSidebar) }}
  >
    <div data-testid="project-controls-row-name" style={projectControlsRowStyle}>
      {showLogo && (
        <>
          <button
            type="button"
            onClick={onBack}
            title="Back to overview"
            aria-label="Back to overview"
            style={{
              padding: 0,
              border: 'none',
              background: 'transparent',
              width: 24,
              height: 24,
              borderRadius: 6,
              flexShrink: 0,
              margin: '0 4px',
              cursor: 'pointer',
              transition: 'opacity 0.15s',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onMouseEnter={event => { event.currentTarget.style.opacity = '0.75'; }}
            onMouseLeave={event => { event.currentTarget.style.opacity = '1'; }}
          >
            <img
              src={`${process.env.PUBLIC_URL}/assets/vitruvius1.png`}
              alt=""
              aria-hidden="true"
              style={{ width: 24, height: 24, borderRadius: 6, display: 'block' }}
            />
          </button>

          <ProjectControlsDivider />
        </>
      )}

      {editingName ? (
        <>
          <input
            value={nameInput}
            onChange={event => onNameInputChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                onConfirmRename();
              } else if (event.key === 'Escape') {
                onCancelRename();
              }
            }}
            disabled={savingName}
            style={{
              fontSize: 13, fontWeight: 600, color: 'var(--v-text)',
              border: '1.5px solid #93c5fd', borderRadius: 6,
              padding: '2px 8px', outline: 'none', width: 170,
              background: 'var(--v-input-bg)',
            }}
          />
          <ProjectControlButton onClick={onConfirmRename} title="Save" active spinning={savingName}>
            <CheckIcon />
          </ProjectControlButton>
          <ProjectControlButton onClick={onCancelRename} title="Cancel">
            <XIcon />
          </ProjectControlButton>
        </>
      ) : (
        <>
          <ProjectPickerMenu
            currentProjectId={projectId}
            activeProjectId={projectId}
            openProjectIds={openProjectIds}
            currentProjectName={projectName}
            disabled={loading}
            onSelectProject={project => onSelectProject(project.id, project.name, project.role)}
          />
          {!readOnly && (
            <ProjectControlButton onClick={onStartRename} title="Edit project name">
              <PencilIcon />
            </ProjectControlButton>
          )}
          {readOnly && (
            <span
              title={readOnlyLabel ?? (sharedByLabel
                ? `View-only access — shared by ${sharedByLabel}`
                : 'You have view-only access to this project')}
              style={{
                marginLeft: 4,
                padding: '2px 8px',
                borderRadius: 6,
                fontSize: 10,
                fontWeight: 700,
                background: '#eff6ff',
                color: '#1d4ed8',
                border: '1px solid #bfdbfe',
                whiteSpace: 'nowrap',
                maxWidth: 200,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {readOnlyLabel ?? (sharedByLabel ? `Shared by ${sharedByLabel}` : 'View only')}
            </span>
          )}
        </>
      )}
    </div>

    <ProjectControlsRowDivider />

    <div data-testid="project-controls-row-version" style={projectControlsRowStyle}>
      <ProjectControlButton
        onClick={onRefresh}
        title={readOnly ? 'Reload latest changes from owner' : 'Reload'}
        spinning={loading && !editingName}
      >
        <RefreshIcon />
      </ProjectControlButton>

      {validationProblemCount > 0 && (
        <button
          type="button"
          onClick={onShowValidationProblems}
          title="Show problems in this project"
          data-testid="validation-problem-counter"
          style={{
            height: 24,
            marginLeft: 4,
            padding: '0 8px',
            border: '1px solid #fecaca',
            borderRadius: 6,
            background: '#fef2f2',
            color: '#b91c1c',
            fontSize: 11,
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            fontFamily: 'inherit',
          }}
        >
          {validationProblemCount === 1 ? '1 problem' : `${validationProblemCount} problems`}
        </button>
      )}

      {latestVersionLabel !== undefined && (
        latestVersionLabel !== null && onOpenLatestVersion ? (
          <button
            type="button"
            data-testid="latest-version"
            onClick={onOpenLatestVersion}
            title="Open the latest published version (read-only)"
            style={{
              ...latestVersionStyle,
              padding: 0,
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              textDecoration: 'underline',
              fontFamily: 'inherit',
            }}
          >
            {latestVersionLabel}
          </button>
        ) : (
          <span data-testid="latest-version" title="Latest published version" style={latestVersionStyle}>
            {latestVersionLabel ?? 'Not published yet'}
          </span>
        )
      )}

      {readOnly && publishing && publishingBy && (
        <output style={latestVersionStyle}>{publishingLabel(publishingBy)}</output>
      )}

      {!readOnly && onPublish && (
        <button
          type="button"
          onClick={onPublish}
          data-tour="publish"
          disabled={publishing}
          aria-busy={publishing}
          title="Build the current state and publish it as the next version"
          style={{
            height: 26,
            marginLeft: 6,
            padding: '0 10px',
            border: 'none',
            borderRadius: 6,
            background: '#049484',
            color: '#ffffff',
            fontSize: 11,
            fontWeight: 700,
            cursor: publishing ? 'not-allowed' : 'pointer',
            opacity: publishing ? 0.7 : 1,
            whiteSpace: 'nowrap',
            fontFamily: 'inherit',
          }}
        >
          {publishing ? publishingLabel(publishingBy) : 'Publish'}
        </button>
      )}
    </div>

    {onToggleReactionMode && (
      <>
        <ProjectControlsRowDivider />
        <div data-testid="project-controls-row-mode" style={{ ...projectControlsRowStyle, padding: '0 4px' }}>
          <VsumLineStyleMenu
            lineStyle={reactionLineStyle}
            onLineStyleChange={onReactionLineStyleChange}
            opensOnActivate={!addReactionMode}
          >
            {(menuButtonProps) => (
              <button
                type="button"
                {...menuButtonProps}
                onClick={() => { if (addReactionMode) onToggleReactionMode(); }}
                style={{
                  height: 24,
                  padding: '0 8px',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: !addReactionMode ? '#e3f2fd' : 'transparent',
                  color: !addReactionMode ? '#1565c0' : '#999',
                  transition: 'all 0.15s',
                  fontFamily: 'inherit',
                }}
              >
                VSUM
              </button>
            )}
          </VsumLineStyleMenu>
          <button
            type="button"
            onClick={() => { if (!addReactionMode) onToggleReactionMode(); }}
            style={{
              height: 24,
              padding: '0 8px',
              border: 'none',
              borderRadius: 4,
              fontSize: 10,
              fontWeight: 700,
              cursor: 'pointer',
              background: addReactionMode ? '#e8f5e9' : 'transparent',
              color: addReactionMode ? '#2e7d32' : '#999',
              transition: 'all 0.15s',
              fontFamily: 'inherit',
            }}
          >
            Reactions
          </button>
        </div>
      </>
    )}
  </div>
);
