import type { CSSProperties, ReactNode } from 'react';
import { DiagramToolButton } from './UMLDiagramToolbar';
import { DIAGRAM_TOOLBAR_TOP, UML } from './umlDiagramTheme';
import { UML_CLASS_DETAIL_OPTIONS, type UmlClassDetail } from './umlClassDetail';
import type { UmlGroupingMode } from '../../utils/umlClassGroups';

const GROUPING_OPTIONS: ReadonlyArray<{ value: UmlGroupingMode; label: string }> = [
  { value: 'none', label: 'No groups' },
  { value: 'package', label: 'Group by package' },
  { value: 'cluster', label: 'Group by clusters' },
];

export interface UMLDiagramViewToolbarProps {
  arranging: boolean;
  onArrange: () => void;
  /** Box sizes or groups changed since the last layout; the Arrange button is highlighted. */
  suggestArrange?: boolean;
  detailLevel: UmlClassDetail;
  onDetailLevelChange: (level: UmlClassDetail) => void;
  groupingMode: UmlGroupingMode;
  onGroupingModeChange: (mode: UmlGroupingMode) => void;
  /** The model has EPackages; otherwise grouping by package is not offered. */
  packagesAvailable: boolean;
  /** Further view controls (filters, grouping, search). */
  children?: ReactNode;
}

export const UML_VIEW_SELECT_STYLE: CSSProperties = {
  height: 34,
  padding: '0 8px',
  border: `1px solid ${UML.border}`,
  borderRadius: 'var(--v-radius-control)',
  background: 'var(--v-chrome-hover)',
  color: UML.ink,
  fontSize: 11,
  fontWeight: 600,
  fontFamily: UML.fontSans,
  cursor: 'pointer',
};

const IconArrange = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="5" rx="1" />
    <rect x="3" y="16" width="6" height="5" rx="1" />
    <rect x="15" y="16" width="6" height="5" rx="1" />
    <path d="M12 8v4M6 16v-4h12v4" />
  </svg>
);

/** View controls of the UML diagram; available in read-only diagrams too. */
export const UMLDiagramViewToolbar = ({
  arranging,
  onArrange,
  suggestArrange = false,
  detailLevel,
  onDetailLevelChange,
  groupingMode,
  onGroupingModeChange,
  packagesAvailable,
  children,
}: UMLDiagramViewToolbarProps) => (
  <div
    data-uml-toolbar
    data-uml-view-toolbar
    role="toolbar"
    aria-label="Diagram view"
    style={{
      position: 'absolute',
      top: DIAGRAM_TOOLBAR_TOP,
      left: 12,
      display: 'flex',
      alignItems: 'center',
      gap: 5,
      zIndex: 30,
      padding: '5px 8px',
      borderRadius: 10,
      background: 'var(--v-chrome-bg)',
      border: `1px solid ${UML.primaryBorder}`,
      boxShadow: `0 4px 14px ${UML.primaryRing}`,
    }}
  >
    <DiagramToolButton
      title={suggestArrange
        ? 'Box sizes or groups changed: arrange all classes again'
        : 'Arrange all classes automatically (layered layout)'}
      active={suggestArrange && !arranging}
      disabled={arranging}
      onClick={onArrange}
      label={arranging ? 'Arranging…' : 'Arrange'}
    >
      <IconArrange />
    </DiagramToolButton>
    <select
      aria-label="Level of detail"
      title="Which class members are shown"
      value={detailLevel}
      onChange={event => onDetailLevelChange(event.target.value as UmlClassDetail)}
      style={UML_VIEW_SELECT_STYLE}
    >
      {UML_CLASS_DETAIL_OPTIONS.map(option => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
    <select
      aria-label="Grouping"
      title="Frame classes by EPackage, or by clusters of closely connected classes"
      value={groupingMode}
      onChange={event => onGroupingModeChange(event.target.value as UmlGroupingMode)}
      style={UML_VIEW_SELECT_STYLE}
    >
      {GROUPING_OPTIONS.map(option => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.value === 'package' && !packagesAvailable}
        >
          {option.label}
        </option>
      ))}
    </select>
    {children}
  </div>
);
