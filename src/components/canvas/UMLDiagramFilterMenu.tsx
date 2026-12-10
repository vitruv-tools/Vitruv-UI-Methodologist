import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { UMLRelType } from '../../utils/ecoreToUml';
import { UML_RELATIONSHIP_TYPES } from '../../utils/umlDiagramFocus';
import { DiagramToolButton } from './UMLDiagramToolbar';
import { UML } from './umlDiagramTheme';
import { UML_RELATIONSHIP_TYPE_LABELS } from './umlDiagramTypes';
import { UML_VIEW_SELECT_STYLE } from './UMLDiagramViewToolbar';

export const UML_FOCUS_HOP_OPTIONS = [1, 2, 3] as const;

export interface UMLDiagramFilterMenuProps {
  visibleTypes: ReadonlySet<UMLRelType>;
  onToggleType: (type: UMLRelType) => void;
  onShowOnlyType: (type: UMLRelType) => void;
  onShowAllTypes: () => void;
  /** Number of selected classes a focus view would start from. */
  selectedCount: number;
  focusActive: boolean;
  /** Shown on the exit button while a focus view is active, e.g. "12 of 340 classes". */
  focusSummary?: string;
  focusHops: number;
  onFocusHopsChange: (hops: number) => void;
  onFocusSelection: () => void;
  onExitFocus: () => void;
  /** Focus views are arranged on their own instead of keeping the diagram positions. */
  ownFocusLayout: boolean;
  onOwnFocusLayoutChange: (enabled: boolean) => void;
}

const IconFilter = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="3 4 21 4 14 12.5 14 19 10 21 10 12.5 3 4" />
  </svg>
);

const sectionTitleStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: 0.4,
  textTransform: 'uppercase',
  color: UML.textMuted,
  margin: '2px 0 6px',
};

const linkButtonStyle: CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: UML.primary,
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
  padding: 0,
};

/** Popover with the edge type filter and the focus view controls. */
export const UMLDiagramFilterMenu = ({
  visibleTypes,
  onToggleType,
  onShowOnlyType,
  onShowAllTypes,
  selectedCount,
  focusActive,
  focusSummary,
  focusHops,
  onFocusHopsChange,
  onFocusSelection,
  onExitFocus,
  ownFocusLayout,
  onOwnFocusLayoutChange,
}: UMLDiagramFilterMenuProps) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const filtered = visibleTypes.size < UML_RELATIONSHIP_TYPES.length;

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'flex', gap: 5 }}>
      <DiagramToolButton
        title="Filter relationships and focus on classes"
        active={open || filtered || focusActive}
        onClick={() => setOpen(previous => !previous)}
        label="Filter"
      >
        <IconFilter />
      </DiagramToolButton>
      {focusActive && (
        <DiagramToolButton
          title="Leave the focus view and show all classes"
          active
          onClick={onExitFocus}
          label={focusSummary ? `Exit focus (${focusSummary})` : 'Exit focus'}
        >
          <span aria-hidden="true">✕</span>
        </DiagramToolButton>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="Diagram filter"
          style={{
            position: 'absolute',
            top: 42,
            left: 0,
            width: 240,
            padding: 12,
            borderRadius: 10,
            background: 'var(--v-chrome-bg)',
            border: `1px solid ${UML.border}`,
            boxShadow: '0 8px 24px rgba(15,23,42,0.16)',
            fontFamily: UML.fontSans,
            fontSize: 12,
            color: UML.ink,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <p style={sectionTitleStyle}>Relationships</p>
          {UML_RELATIONSHIP_TYPES.map(type => (
            <label key={type} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={visibleTypes.has(type)}
                onChange={() => onToggleType(type)}
              />
              {UML_RELATIONSHIP_TYPE_LABELS[type]}
            </label>
          ))}
          <div style={{ display: 'flex', gap: 12 }}>
            <button type="button" style={linkButtonStyle} onClick={() => onShowOnlyType('inheritance')}>
              Inheritance only
            </button>
            {filtered && (
              <button type="button" style={linkButtonStyle} onClick={onShowAllTypes}>
                Show all
              </button>
            )}
          </div>

          <p style={{ ...sectionTitleStyle, marginTop: 10 }}>Focus</p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Neighbors up to
            <select
              aria-label="Focus distance"
              value={focusHops}
              onChange={event => onFocusHopsChange(Number(event.target.value))}
              style={{ ...UML_VIEW_SELECT_STYLE, height: 26 }}
            >
              {UML_FOCUS_HOP_OPTIONS.map(hops => (
                <option key={hops} value={hops}>{hops === 1 ? '1 hop' : `${hops} hops`}</option>
              ))}
            </select>
          </label>
          <label
            title="Arrange the classes of a focus view on their own; saved positions stay unchanged"
            style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={ownFocusLayout}
              onChange={event => onOwnFocusLayoutChange(event.target.checked)}
            />
            Arrange focus view on its own
          </label>
          {focusActive ? (
            <button type="button" style={linkButtonStyle} onClick={onExitFocus}>
              Show all classes again
            </button>
          ) : (
            <button
              type="button"
              style={{ ...linkButtonStyle, opacity: selectedCount === 0 ? 0.5 : 1 }}
              disabled={selectedCount === 0}
              title={selectedCount === 0 ? 'Select one or more classes first' : undefined}
              onClick={() => {
                onFocusSelection();
                setOpen(false);
              }}
            >
              Show only the selection and its neighbors
            </button>
          )}
        </div>
      )}
    </div>
  );
};
