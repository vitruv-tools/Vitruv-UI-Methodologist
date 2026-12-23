import React from 'react';
import { Handle, NodeProps, Position } from 'reactflow';
import { darken, metaModelDisplayColor } from '../../utils/metaModelColors';
import {
  GROUP_STACK_DEPTH,
  GROUP_STACK_OFFSET,
  type MetaModelGroupNodeData,
} from '../../utils/metaModelGroups';
import { ECORE_FILE_BOX_SIZE } from './flowCanvasConstants';

/** Handles the edges of a group end at; they can't be used to connect. */
const HIDDEN_HANDLE_STYLE: React.CSSProperties = {
  opacity: 0,
  width: 1,
  height: 1,
  minWidth: 0,
  minHeight: 0,
  border: 'none',
  pointerEvents: 'none',
};

/** The sides of a meta model box, named like its handles. */
const BOX_SIDES = ['top', 'bottom', 'left', 'right'] as const;
/** Looked up when drawn, not when loaded, as some tests mock React Flow without `Position`. */
const sidePosition = (side: (typeof BOX_SIDES)[number]): Position =>
  ({ top: Position.Top, bottom: Position.Bottom, left: Position.Left, right: Position.Right })[side];

const metaModelCount = (count: number) => `${count} ${count === 1 ? 'Metamodel' : 'Metamodels'}`;

const ICON_BUTTON_STYLE: React.CSSProperties = {
  width: 22,
  height: 22,
  borderRadius: 6,
  border: '1px solid rgba(0,0,0,0.25)',
  background: 'rgba(255,255,255,0.85)',
  color: '#0f172a',
  fontSize: 14,
  fontWeight: 700,
  lineHeight: '18px',
  padding: 0,
  cursor: 'pointer',
};

/**
 * A collapsed group of meta models (#793): a stack of cards with the primary meta model in front,
 * its name, how many meta models the group has, and buttons to expand the group or dissolve it.
 * Dragging the stack moves all members.
 */
export const MetaModelGroupNode: React.FC<NodeProps<MetaModelGroupNodeData>> = ({ data }) => {
  const { groupId, name, memberCount, domain, fileName, actions } = data;
  const color = metaModelDisplayColor(domain, fileName);
  const border = darken(color, 25);
  const backCards = Array.from({ length: GROUP_STACK_DEPTH }, (_, index) => GROUP_STACK_DEPTH - index);

  return (
    <div
      data-testid="metamodel-group"
      style={{
        position: 'relative',
        width: ECORE_FILE_BOX_SIZE.width + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
        height: ECORE_FILE_BOX_SIZE.height + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
      }}
    >
      {/* The front card has the handles of a meta model box, so a relation keeps its handles when
          its meta model is collapsed into the group (#793). */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          top: GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
          width: ECORE_FILE_BOX_SIZE.width,
          height: ECORE_FILE_BOX_SIZE.height,
          pointerEvents: 'none',
        }}
      >
        {BOX_SIDES.map(side => (
          <React.Fragment key={side}>
            <Handle type="source" id={side} position={sidePosition(side)} style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
            <Handle type="target" id={side} position={sidePosition(side)} style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
          </React.Fragment>
        ))}
      </div>
      {backCards.map(depth => (
        <div
          key={depth}
          aria-hidden="true"
          data-testid="metamodel-group-back-card"
          style={{
            position: 'absolute',
            left: depth * GROUP_STACK_OFFSET,
            top: (GROUP_STACK_DEPTH - depth) * GROUP_STACK_OFFSET,
            width: ECORE_FILE_BOX_SIZE.width,
            height: ECORE_FILE_BOX_SIZE.height,
            borderRadius: 16,
            background: color,
            border: `2px solid ${border}`,
            opacity: 0.75 - depth * 0.2,
          }}
        />
      ))}
      <fieldset
        aria-label={`${name} (Group), ${metaModelCount(memberCount)}`}
        style={{
          position: 'absolute',
          left: 0,
          top: GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
          width: ECORE_FILE_BOX_SIZE.width,
          height: ECORE_FILE_BOX_SIZE.height,
          boxSizing: 'border-box',
          margin: 0,
          minWidth: 0,
          borderRadius: 16,
          background: color,
          border: `2px solid ${border}`,
          boxShadow: '0 3px 10px rgba(0,0,0,0.12)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: '0 8px',
          textAlign: 'center',
          cursor: 'grab',
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 700, wordBreak: 'break-word' }}>{`${name} (Group)`}</div>
        <div style={{ fontSize: 11, opacity: 0.8 }}>{metaModelCount(memberCount)}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="nodrag"
            aria-label={`Expand group ${name}`}
            title="Expand"
            onClick={() => actions.onToggleCollapsed(groupId, false)}
            style={ICON_BUTTON_STYLE}
          >
            +
          </button>
          <button
            type="button"
            className="nodrag"
            aria-label={`Ungroup ${name}`}
            title="Ungroup"
            onClick={() => actions.onUngroup(groupId)}
            style={ICON_BUTTON_STYLE}
          >
            ×
          </button>
        </div>
      </fieldset>
    </div>
  );
};

/**
 * The frame around the members of an expanded group, with buttons to collapse the group again or
 * dissolve it. Only its header takes the pointer, so the boxes inside stay usable.
 */
export const MetaModelGroupFrame: React.FC<NodeProps<MetaModelGroupNodeData>> = ({ data }) => {
  const { groupId, name, memberCount, domain, fileName, actions } = data;
  const border = darken(metaModelDisplayColor(domain, fileName), 25);

  return (
    <div
      data-testid="metamodel-group-frame"
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        border: `1.5px dashed ${border}`,
        borderRadius: 20,
        background: 'rgba(148,163,184,0.06)',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          margin: '6px 10px',
          fontSize: 12,
          fontWeight: 600,
          color: '#334155',
          pointerEvents: 'auto',
        }}
      >
        <span>{`${name} (Group) · ${metaModelCount(memberCount)}`}</span>
        <button
          type="button"
          className="nodrag nopan"
          aria-label={`Collapse group ${name}`}
          title="Collapse"
          onClick={() => actions.onToggleCollapsed(groupId, true)}
          style={ICON_BUTTON_STYLE}
        >
          −
        </button>
        <button
          type="button"
          className="nodrag nopan"
          aria-label={`Ungroup ${name}`}
          title="Ungroup"
          onClick={() => actions.onUngroup(groupId)}
          style={ICON_BUTTON_STYLE}
        >
          ×
        </button>
      </div>
    </div>
  );
};
