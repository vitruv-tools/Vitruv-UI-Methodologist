import type { UmlZoomTier } from './umlClassDetail';
import { UML } from './umlDiagramTheme';
import type { UmlDiagramClass } from './umlDiagramTypes';

/** On-screen font size the class name keeps when zoomed out. */
const OVERVIEW_SCREEN_FONT_SIZE = 11;
const MAX_OVERVIEW_FONT_SIZE = 44;

export interface UMLClassBoxOverviewProps {
  cls: UmlDiagramClass;
  tier: Exclude<UmlZoomTier, 'full'>;
  /** Box height in diagram coordinates; the overview fills the same area as the full box. */
  height: number;
  /** Current zoom; the name is drawn larger the further the diagram is zoomed out. */
  scale: number;
}

/** Content of a class box when zoomed out: only the name, or nothing but the box. */
export const UMLClassBoxOverview = ({ cls, tier, height, scale }: UMLClassBoxOverviewProps) => {
  if (tier === 'shapes') {
    return (
      <div
        data-uml-class-overview="shapes"
        aria-label={cls.name}
        style={{ height, background: UML.boxMuted, borderRadius: 6 }}
      />
    );
  }
  const fontSize = Math.min(OVERVIEW_SCREEN_FONT_SIZE / Math.max(scale, 0.01), MAX_OVERVIEW_FONT_SIZE);
  return (
    <div
      data-uml-class-overview="names"
      style={{
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 6px',
        overflow: 'hidden',
        background: UML.boxMuted,
        borderRadius: 6,
      }}
    >
      <span
        style={{
          fontFamily: UML.fontSans,
          fontWeight: 700,
          fontSize,
          lineHeight: 1.1,
          color: UML.boxText,
          fontStyle: cls.isAbstract ? 'italic' : 'normal',
          textAlign: 'center',
          overflowWrap: 'anywhere',
        }}
      >
        {cls.name}
      </span>
    </div>
  );
};

export interface UMLClassCollapseToggleProps {
  className: string;
  collapsed: boolean;
  onToggle: () => void;
}

/** Small corner button that collapses a class to its name or expands it again. */
export const UMLClassCollapseToggle = ({ className, collapsed, onToggle }: UMLClassCollapseToggleProps) => (
  <button
    type="button"
    data-no-drag
    data-uml-collapse-toggle
    title={collapsed ? 'Show members' : 'Hide members'}
    aria-label={collapsed ? `Expand class ${className}` : `Collapse class ${className}`}
    aria-expanded={!collapsed}
    onMouseDown={event => event.stopPropagation()}
    onClick={event => {
      event.stopPropagation();
      onToggle();
    }}
    style={{
      position: 'absolute',
      top: 4,
      left: 4,
      width: 16,
      height: 16,
      padding: 0,
      border: 'none',
      borderRadius: 4,
      background: 'transparent',
      color: UML.boxTextMuted,
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 2,
    }}
  >
    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">
      <path
        d={collapsed ? 'M3 1.5 L7 5 L3 8.5' : 'M1.5 3 L5 7 L8.5 3'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </button>
);
