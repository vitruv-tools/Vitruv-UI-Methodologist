import { memo } from 'react';
import { UML } from './umlDiagramTheme';
import type { UmlDiagramClass } from './umlDiagramTypes';
import {
  UML_GROUP_LABEL_HEIGHT,
  UML_PACKAGE_NODE_HEIGHT,
  type UmlGroupFrame,
  type UmlPackageNode,
} from '../../utils/umlClassGroups';

const LABEL_FONT_SIZE = 12;
const MAX_LABEL_FONT_SIZE = 40;
const PACKAGE_TAB_HEIGHT = 14;

/** Labels keep a readable on-screen size when zoomed out. */
function labelFontSize(scale: number): number {
  return Math.min(Math.max(LABEL_FONT_SIZE, LABEL_FONT_SIZE / Math.max(scale, 0.01) / 2), MAX_LABEL_FONT_SIZE);
}

const IconChevron = ({ expanded }: { expanded: boolean }) => (
  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" style={{ flexShrink: 0 }}>
    <path
      d={expanded ? 'M2 3.5 5 6.5 8 3.5' : 'M3.5 2 6.5 5 3.5 8'}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export interface UMLPackageFramesProps {
  frames: readonly UmlGroupFrame[];
  /** Collapsed groups, drawn as package symbols. */
  nodes: readonly UmlPackageNode[];
  nodeWidth: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  onToggleCollapsed: (path: readonly string[]) => void;
}

/**
 * Frames around the classes of each package or cluster, and collapsed groups as package nodes.
 * Only the frame labels take clicks, so classes and connections inside stay reachable.
 * Memoized: panning the diagram does not redraw it.
 */
export const UMLPackageFrames = memo(({
  frames,
  nodes,
  nodeWidth,
  offsetX,
  offsetY,
  scale,
  onToggleCollapsed,
}: UMLPackageFramesProps) => (
  <>
    {frames.map(frame => {
      const name = frame.path.at(-1) ?? '';
      return (
        <div
          key={frame.key}
          data-uml-package-frame={frame.path.join('/')}
          style={{
            position: 'absolute',
            left: frame.x + offsetX,
            top: frame.y + offsetY,
            width: frame.width,
            height: frame.height,
            border: `1.5px dashed ${UML.boxBorder}`,
            borderRadius: 10,
            background: 'color-mix(in srgb, var(--v-brand) 3.5%, transparent)',
            pointerEvents: 'none',
          }}
        >
          <button
            type="button"
            data-uml-package-frame-label
            data-no-drag
            title={`Collapse ${name} into one node (${frame.classCount} classes)`}
            aria-label={`Collapse package ${name}`}
            aria-expanded
            onMouseDown={event => event.stopPropagation()}
            onClick={event => {
              event.stopPropagation();
              onToggleCollapsed(frame.path);
            }}
            style={{
              position: 'absolute',
              top: 4,
              left: 8,
              maxWidth: 'calc(100% - 16px)',
              height: UML_GROUP_LABEL_HEIGHT - 8,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '0 6px',
              border: 'none',
              borderRadius: 6,
              background: 'transparent',
              color: UML.text,
              fontFamily: UML.fontSans,
              fontSize: labelFontSize(scale),
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'visible',
              cursor: 'pointer',
              pointerEvents: 'auto',
            }}
          >
            <IconChevron expanded />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
          </button>
        </div>
      );
    })}
    {nodes.map(node => (
      <UMLPackageNodeBox
        key={node.key}
        node={node}
        width={nodeWidth}
        offsetX={offsetX}
        offsetY={offsetY}
        scale={scale}
        onToggleCollapsed={onToggleCollapsed}
      />
    ))}
  </>
));
UMLPackageFrames.displayName = 'UMLPackageFrames';

export interface UMLPackageNodeBoxProps {
  node: UmlPackageNode;
  width: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  onToggleCollapsed: (path: readonly string[]) => void;
}

/** A collapsed package or cluster, drawn as a UML package symbol. */
export const UMLPackageNodeBox = ({ node, width, offsetX, offsetY, scale, onToggleCollapsed }: UMLPackageNodeBoxProps) => (
  <button
    type="button"
    data-uml-package-node={node.path.join('/')}
    data-no-drag
    title={`Expand ${node.name} (${node.classCount} classes)`}
    aria-label={`Expand package ${node.name}`}
    aria-expanded={false}
    onMouseDown={event => event.stopPropagation()}
    onClick={event => {
      event.stopPropagation();
      onToggleCollapsed(node.path);
    }}
    style={{
      position: 'absolute',
      left: node.x + offsetX,
      top: node.y + offsetY,
      width,
      height: UML_PACKAGE_NODE_HEIGHT,
      padding: 0,
      border: 'none',
      background: 'transparent',
      cursor: 'pointer',
      fontFamily: UML.fontSans,
      color: UML.boxText,
    }}
  >
    <span
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: Math.min(72, width / 2),
        height: PACKAGE_TAB_HEIGHT,
        border: `1.5px solid ${UML.edge}`,
        borderBottom: 'none',
        borderRadius: '4px 4px 0 0',
        background: UML.boxMuted,
      }}
    />
    <span
      style={{
        position: 'absolute',
        top: PACKAGE_TAB_HEIGHT - 1.5,
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        border: `1.5px solid ${UML.edge}`,
        borderRadius: '0 6px 6px 6px',
        background: UML.boxBg,
        overflow: 'hidden',
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700, fontSize: labelFontSize(scale) }}>
        <IconChevron expanded={false} />
        {node.name}
      </span>
      {scale >= 0.5 && (
        <span style={{ fontSize: 10, color: UML.boxTextMuted }}>
          {node.classCount === 1 ? '1 class' : `${node.classCount} classes`}
        </span>
      )}
    </span>
  </button>
);

/** A package node as an empty class, so connections and the viewport can treat it like a box. */
export function packageNodeToDiagramClass(node: UmlPackageNode): UmlDiagramClass {
  return {
    id: node.id,
    name: node.name,
    isAbstract: false,
    isInterface: false,
    attributes: [],
    operations: [],
    x: node.x,
    y: node.y,
  };
}
