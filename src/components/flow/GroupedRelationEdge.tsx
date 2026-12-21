import React from 'react';
import { BaseEdge, EdgeLabelRenderer, EdgeProps } from 'reactflow';
import { openArrowPath, useBorderToBorder } from './DependencyEdge';

const STROKE = '#475569';

/**
 * Relations to members of a collapsed meta model group (#793), drawn as one straight line to the
 * group's stack per pair of ends and direction, labelled with how many relations it stands for.
 * Expand the group to edit them.
 */
export const GroupedRelationEdge: React.FC<EdgeProps<{ count?: number }>> = (props) => {
  const { id, data } = props;
  const { start, end } = useBorderToBorder(props);
  const count = data?.count ?? 1;
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const style = { stroke: STROKE, strokeWidth: 1.75, fill: 'none', pointerEvents: 'none' as const };

  return (
    <>
      <BaseEdge id={id} path={`M ${start.x},${start.y} L ${end.x},${end.y}`} style={style} interactionWidth={0} />
      <path d={openArrowPath(start, end)} style={style} data-testid="grouped-relation-arrowhead" />
      {count > 1 && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            data-testid="grouped-relation-label"
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)`,
              fontSize: 10,
              fontWeight: 600,
              color: STROKE,
              background: 'rgba(255, 255, 255, 0.9)',
              padding: '0 4px',
              borderRadius: 3,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {`${count} relations`}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
