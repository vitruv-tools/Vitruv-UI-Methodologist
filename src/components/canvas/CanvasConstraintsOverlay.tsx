import React from 'react';
import type { Node } from 'reactflow';
import { ConstraintsView } from '../constraints/ConstraintsView';
import { CANVAS_OVERLAY_TOP } from './CanvasProjectControls';

export interface CanvasConstraintsOverlayProps {
  projectId?: number;
  visible: boolean;
  canvasNodes: Node[];
  onHighlightNode: (nodeId: string | null) => void;
  filterNodeId: string | null;
  /** Shows the rule sets without letting the user change them (e.g. for viewers). */
  readOnly?: boolean;
}

export const CanvasConstraintsOverlay: React.FC<CanvasConstraintsOverlayProps> = ({
  projectId,
  visible,
  canvasNodes,
  onHighlightNode,
  filterNodeId,
  readOnly = false,
}) => (
  <div data-testid="canvas-constraints-overlay" style={{
    position: 'absolute', top: CANVAS_OVERLAY_TOP, left: 0, right: 0, bottom: 0,
    display: visible ? 'flex' : 'none',
    zIndex: 100, pointerEvents: 'none',
  }}>
    <ConstraintsView
      key={projectId ?? 'default'}
      vsumId={projectId?.toString()}
      canvasNodes={canvasNodes}
      onHighlightNode={onHighlightNode}
      filterNodeId={filterNodeId}
      visible={visible}
      readOnly={readOnly}
    />
  </div>
);
