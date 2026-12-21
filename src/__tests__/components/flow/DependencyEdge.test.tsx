import React from 'react';
import { render, screen } from '@testing-library/react';
import type { EdgeProps } from 'reactflow';
import { DependencyEdge, openArrowPath } from '../../../components/flow/DependencyEdge';

const mockInternals = new Map<string, any>();

vi.mock('reactflow', () => ({
  __esModule: true,
  useStore: (selector: any) => selector({ nodeInternals: mockInternals }),
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  BaseEdge: ({ id, path, style }: { id: string; path: string; style: React.CSSProperties }) => (
    <path data-testid="dependency-line" id={id} d={path} style={style} />
  ),
}));

const props = {
  id: 'dependency-a-b',
  source: 'a',
  target: 'b',
  sourceX: 0,
  sourceY: 0,
  targetX: 100,
  targetY: 0,
} as EdgeProps;

describe('DependencyEdge', () => {
  beforeEach(() => mockInternals.clear());

  it('draws a thin grey line labelled <<depends on>> with an open arrowhead', () => {
    render(<svg><DependencyEdge {...props} /></svg>);

    const line = screen.getByTestId('dependency-line');
    expect(line.getAttribute('d')).toBe('M 0,0 L 100,0');
    expect(line.style.stroke).toBe('#9ca3af');
    expect(line.style.strokeWidth).toBe('1.25');
    expect(line.style.strokeDasharray).toBe('');
    expect(line.style.pointerEvents).toBe('none');
    expect(screen.getByTestId('dependency-label').textContent).toBe('<<depends on>>');
    expect(screen.getByTestId('dependency-arrowhead').getAttribute('d')).toBe(openArrowPath({ x: 0, y: 0 }, { x: 100, y: 0 }));
  });

  it('runs between the borders of the two boxes once they are measured', () => {
    mockInternals.set('a', { position: { x: 0, y: 0 }, width: 100, height: 50 });
    mockInternals.set('b', { position: { x: 300, y: 0 }, width: 100, height: 50 });

    render(<svg><DependencyEdge {...props} /></svg>);

    expect(screen.getByTestId('dependency-line').getAttribute('d')).toBe('M 100,25 L 300,25');
  });
});

describe('openArrowPath', () => {
  it('ends both legs at the target', () => {
    expect(openArrowPath({ x: 0, y: 0 }, { x: 100, y: 0 })).toBe('M 91,5 L 100,0 L 91,-5');
  });
});
