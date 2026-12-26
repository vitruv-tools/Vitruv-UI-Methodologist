import { useState, type CSSProperties, type FC } from 'react';
import {
  hasUmlValidationErrors,
  type UmlValidationIssue,
  type UmlValidationTarget,
} from '../../utils/umlValidation';
import {
  DIAGRAM_HINT_TOP,
  UML,
  WORKSPACE_DOT_BACKGROUND,
} from './umlDiagramTheme';

function getConnectModeHint(connectSourceId: string | null): string {
  if (connectSourceId) {
    return 'Click the target class to create a connection';
  }
  return 'Click the source class, then the target class';
}

function getValidationBannerInset(
  classPanelOpen: boolean,
  relationshipPanelOpen: boolean,
): { left: number; right: number } {
  return {
    left: classPanelOpen ? 288 : 12,
    right: relationshipPanelOpen ? 320 : 12,
  };
}

function isSaveMessageSuccess(message: string): boolean {
  return message === 'Saved' || message === 'Saved to project' || message === 'Layout saved';
}

export interface UMLDiagramEmptyStateProps {
  interactive: boolean;
  onAddClass: () => void;
}

export const UMLDiagramEmptyState: FC<UMLDiagramEmptyStateProps> = ({
  interactive,
  onAddClass,
}) => (
  <div style={{
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    height: '100%', color: '#9ca3af', fontSize: 13, gap: 12,
    ...WORKSPACE_DOT_BACKGROUND,
  }}>
    <span>No UML content found.</span>
    {interactive && (
      <button
        type="button"
        onClick={onAddClass}
        style={{
          padding: '8px 14px', border: '1px solid #e2e8f0', borderRadius: 8,
          background: '#fff', color: '#374151', fontSize: 12, fontWeight: 600, cursor: 'pointer',
        }}
      >
        + Add class
      </button>
    )}
  </div>
);

/** Shown while a project's metamodel isn't in the shared document yet, e.g. right after it was added. */
export const UMLDiagramLoadingState: FC = () => (
  <output
    data-testid="uml-diagram-loading"
    style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      height: '100%', color: '#9ca3af', fontSize: 13,
      ...WORKSPACE_DOT_BACKGROUND,
    }}
  >
    Loading the metamodel…
  </output>
);

export interface UMLDiagramReadOnlyBannerProps {
  /** Why the metamodel can't be edited, as the shared document says. */
  problems: string[];
}

/** Says why a project's metamodel can only be looked at. */
export const UMLDiagramReadOnlyBanner: FC<UMLDiagramReadOnlyBannerProps> = ({ problems }) => (
  <div
    role="note"
    data-testid="uml-diagram-read-only"
    style={{
      position: 'absolute',
      bottom: 16,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 50,
      padding: '8px 16px',
      borderRadius: 8,
      background: '#fffbeb',
      border: '1px solid #fde68a',
      color: '#92400e',
      fontSize: 13,
      fontWeight: 600,
      boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
      maxWidth: 'min(560px, 90vw)',
      textAlign: 'center',
      pointerEvents: 'none',
    }}
  >
    This metamodel can only be viewed here: {problems.join(', ')}
  </div>
);

export interface UMLDiagramConnectBannerProps {
  connectSourceId: string | null;
}

export const UMLDiagramConnectBanner: FC<UMLDiagramConnectBannerProps> = ({
  connectSourceId,
}) => (
  <div
    data-uml-connect-banner
    style={{
      position: 'absolute',
      top: DIAGRAM_HINT_TOP,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 32,
      padding: '6px 14px',
      borderRadius: 10,
      background: UML.surface,
      border: `1px solid ${UML.primaryBorder}`,
      color: UML.ink,
      fontSize: 11,
      fontWeight: 600,
      fontFamily: UML.fontSans,
      boxShadow: `0 4px 14px ${UML.primaryRing}`,
      pointerEvents: 'none',
      maxWidth: 'min(420px, calc(100vw - 320px))',
      textAlign: 'center',
      lineHeight: 1.35,
    }}
  >
    {getConnectModeHint(connectSourceId)}
  </div>
);

export interface UMLDiagramSelectionCountBannerProps {
  count: number;
}

/** Shown instead of the class edit panel while several classes are selected. */
export const UMLDiagramSelectionCountBanner: FC<UMLDiagramSelectionCountBannerProps> = ({
  count,
}) => (
  <output
    data-uml-selection-count
    style={{
      position: 'absolute',
      bottom: 14,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 32,
      padding: '6px 14px',
      borderRadius: 10,
      background: UML.surface,
      border: `1px solid ${UML.primaryBorder}`,
      color: UML.ink,
      fontSize: 11,
      fontWeight: 600,
      fontFamily: UML.fontSans,
      boxShadow: `0 4px 14px ${UML.primaryRing}`,
      pointerEvents: 'none',
      textAlign: 'center',
    }}
  >
    {count} classes selected
  </output>
);

export interface UMLDiagramSelectionBoxProps {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Rectangle drawn while dragging on the empty canvas to select classes. */
export const UMLDiagramSelectionBox: FC<UMLDiagramSelectionBoxProps> = ({
  left,
  top,
  width,
  height,
}) => (
  <div
    data-uml-selection-box
    style={{
      position: 'absolute',
      left,
      top,
      width,
      height,
      zIndex: 33,
      border: `1px solid ${UML.primary}`,
      background: UML.primaryRing,
      borderRadius: 2,
      pointerEvents: 'none',
    }}
  />
);

export interface UMLDiagramSaveMessageBannerProps {
  message: string;
}

export const UMLDiagramSaveMessageBanner: FC<UMLDiagramSaveMessageBannerProps> = ({
  message,
}) => {
  const success = isSaveMessageSuccess(message);
  return (
    <div style={{
      position: 'absolute',
      top: 14,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 50,
      padding: '8px 16px',
      borderRadius: 8,
      background: success ? '#ecfdf5' : '#fef2f2',
      border: `1px solid ${success ? '#86efac' : '#fecaca'}`,
      color: success ? '#15803d' : '#dc2626',
      fontSize: 13,
      fontWeight: 600,
      boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
      maxWidth: 'min(480px, 90vw)',
      textAlign: 'center',
      pointerEvents: 'none',
    }}>
      {message}
    </div>
  );
};

export interface UMLDiagramValidationBannerProps {
  issues: UmlValidationIssue[];
  classPanelOpen: boolean;
  relationshipPanelOpen: boolean;
  /** Select the class, member or relationship an issue is about. */
  onSelectIssue?: (target: UmlValidationTarget) => void;
}

function issueCountLabel(issues: UmlValidationIssue[]): string {
  const errors = issues.filter(issue => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  const parts: string[] = [];
  if (errors > 0) parts.push(`${errors} error${errors === 1 ? '' : 's'}`);
  if (warnings > 0) parts.push(`${warnings} warning${warnings === 1 ? '' : 's'}`);
  return parts.join(', ');
}

const issueRowStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  width: '100%',
  padding: '2px 4px',
  border: 'none',
  borderRadius: 4,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
};

/** The message alone is not unique: two classes with the same name can have the same problem. */
function issueKey(issue: UmlValidationIssue): string {
  return JSON.stringify([issue.message, issue.target]);
}

interface ValidationIssueRowProps {
  readonly issue: UmlValidationIssue;
  readonly onSelect?: (target: UmlValidationTarget) => void;
}

const ValidationIssueRow: FC<ValidationIssueRowProps> = ({ issue, onSelect }) => {
  const { target } = issue;
  const content = (
    <>
      <span aria-hidden>{issue.severity === 'error' ? '⛔' : '⚠'}</span>
      <span>{issue.message}</span>
    </>
  );
  if (!target || !onSelect) return <div style={issueRowStyle}>{content}</div>;
  return (
    <button
      type="button"
      title="Select"
      onClick={() => onSelect(target)}
      style={{ ...issueRowStyle, cursor: 'pointer', textDecoration: 'underline dotted' }}
    >
      {content}
    </button>
  );
};

/** Live list of every problem in the metamodel; clicking a problem selects what it is about. */
export const UMLDiagramValidationBanner: FC<UMLDiagramValidationBannerProps> = ({
  issues,
  classPanelOpen,
  relationshipPanelOpen,
  onSelectIssue,
}) => {
  const [expanded, setExpanded] = useState(true);
  const inset = getValidationBannerInset(classPanelOpen, relationshipPanelOpen);
  const hasErrors = hasUmlValidationErrors(issues);
  return (
    <section
      data-uml-validation
      aria-label="Metamodel problems"
      style={{
        position: 'absolute',
        top: DIAGRAM_HINT_TOP,
        left: inset.left,
        right: inset.right,
        zIndex: 31,
        padding: '6px 8px',
        borderRadius: 8,
        background: hasErrors ? '#fef2f2' : '#fffbeb',
        border: `1px solid ${hasErrors ? '#fecaca' : '#fcd34d'}`,
        color: hasErrors ? '#991b1b' : '#92400e',
        fontSize: 11,
        fontFamily: UML.fontSans,
        lineHeight: 1.45,
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(open => !open)}
        style={{ ...issueRowStyle, fontWeight: 600, cursor: 'pointer' }}
      >
        <span aria-hidden>{expanded ? '▾' : '▸'}</span>
        <span>Metamodel problems: {issueCountLabel(issues)}</span>
      </button>
      {expanded && (
        <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, maxHeight: 160, overflowY: 'auto' }}>
          {issues.map(issue => (
            <li key={issueKey(issue)}>
              <ValidationIssueRow issue={issue} onSelect={onSelectIssue} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
