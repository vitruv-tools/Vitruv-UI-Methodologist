import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { EdgeProps, NodeProps } from 'reactflow';
import { MetaModelGroupFrame, MetaModelGroupNode } from '../../../components/flow/MetaModelGroupNode';
import { GroupedRelationEdge } from '../../../components/flow/GroupedRelationEdge';
import { GROUP_STACK_DEPTH, type MetaModelGroupNodeData } from '../../../utils/metaModelGroups';

vi.mock('reactflow', () => ({
  __esModule: true,
  Handle: ({ type }: { type: string }) => <div data-testid={`handle-${type}`} />,
  Position: { Top: 'top', Bottom: 'bottom' },
  useStore: (selector: any) => selector({ nodeInternals: new Map() }),
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  BaseEdge: ({ id, path, style }: { id: string; path: string; style: React.CSSProperties }) => (
    <path data-testid="grouped-relation-line" id={id} d={path} style={style} />
  ),
}));

const actions = { onToggleCollapsed: vi.fn(), onUngroup: vi.fn() };
const data: MetaModelGroupNodeData = { groupId: 'g1', name: 'Palladio', memberCount: 5, fileName: 'pcm.ecore', actions };
const nodeProps = { data } as NodeProps<MetaModelGroupNodeData>;

describe('MetaModelGroupNode', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows a stack of 3 cards with the group name and its size', () => {
    render(<MetaModelGroupNode {...nodeProps} />);

    expect(screen.getAllByTestId('metamodel-group-back-card')).toHaveLength(GROUP_STACK_DEPTH);
    expect(screen.getByText('Palladio (Group)')).toBeInTheDocument();
    expect(screen.getByText('5 Metamodels')).toBeInTheDocument();
    expect(screen.getByTestId('handle-source')).toBeInTheDocument();
    expect(screen.getByTestId('handle-target')).toBeInTheDocument();
  });

  it('expands and dissolves the group', () => {
    render(<MetaModelGroupNode {...nodeProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'Expand group Palladio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ungroup Palladio' }));

    expect(actions.onToggleCollapsed).toHaveBeenCalledWith('g1', false);
    expect(actions.onUngroup).toHaveBeenCalledWith('g1');
  });
});

describe('MetaModelGroupFrame', () => {
  it('collapses the expanded group again from its header', () => {
    render(<MetaModelGroupFrame {...nodeProps} />);

    expect(screen.getByText('Palladio (Group) · 5 Metamodels')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse group Palladio' }));

    expect(actions.onToggleCollapsed).toHaveBeenCalledWith('g1', true);
    expect(screen.getByTestId('metamodel-group-frame').style.pointerEvents).toBe('none');
  });
});

describe('GroupedRelationEdge', () => {
  const edgeProps = { id: 'grouped-relation:a->b', source: 'a', target: 'b', sourceX: 0, sourceY: 0, targetX: 100, targetY: 0 } as EdgeProps;

  it('draws one line and says how many relations it stands for', () => {
    render(<svg><GroupedRelationEdge {...edgeProps} data={{ count: 3 }} /></svg>);

    expect(screen.getByTestId('grouped-relation-line').getAttribute('d')).toBe('M 0,0 L 100,0');
    expect(screen.getByTestId('grouped-relation-label').textContent).toBe('3 relations');
  });

  it('has no label for a single relation', () => {
    render(<svg><GroupedRelationEdge {...edgeProps} data={{ count: 1 }} /></svg>);
    expect(screen.queryByTestId('grouped-relation-label')).toBeNull();
  });
});
