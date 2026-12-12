const renders = vi.hoisted(() => new Map<string, number>());
const dragScales = vi.hoisted(() => new Map<string, () => number>());
vi.mock('../../../components/canvas/UMLClassBox', () => ({
  UMLClassBox: ({ cls, selected, dimmed, getDragScale }: {
    cls: { id: string }; selected: boolean; dimmed: boolean; getDragScale: () => number;
  }) => {
    renders.set(cls.id, (renders.get(cls.id) ?? 0) + 1);
    dragScales.set(cls.id, getDragScale);
    return <div data-testid={`box-${cls.id}`} data-selected={selected} data-dimmed={dimmed} />;
  },
}));

import { render } from '@testing-library/react';
import { roundedBoxScale, UMLDiagramClassBoxes, type UMLDiagramClassBoxesProps } from '../../../components/canvas/UMLDiagramClassBoxes';
import type { UmlDiagramClass } from '../../../components/canvas/umlDiagramTypes';

const cls = (id: string): UmlDiagramClass => ({
  id, name: id, isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0,
});
const classes = [cls('a'), cls('b'), cls('c')];
const noop = () => undefined;
const editing = new Proxy({ edit: null }, {
  get: (target, key) => (key in target ? target[key as keyof typeof target] : noop),
}) as unknown as UMLDiagramClassBoxesProps['editing'];

const baseProps: UMLDiagramClassBoxesProps = {
  classes,
  editing,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  zoomTier: 'full',
  interactive: true,
  selectedClassIds: [],
  connectSourceId: null,
  onClassSelect: noop,
  selectClass: noop,
  detailOf: () => 'all',
  heightOf: () => 80,
  onToggleCollapsed: noop,
  onHoverChange: noop,
};

describe('UMLDiagramClassBoxes', () => {
  beforeEach(() => renders.clear());

  it('re-renders only the boxes whose state changed', () => {
    const { rerender, getByTestId } = render(<UMLDiagramClassBoxes {...baseProps} />);
    expect([...renders.values()]).toEqual([1, 1, 1]);

    rerender(<UMLDiagramClassBoxes {...baseProps} selectedClassIds={['b']} />);
    expect(Object.fromEntries(renders)).toEqual({ a: 1, b: 2, c: 1 });
    expect(getByTestId('box-b')).toHaveAttribute('data-selected', 'true');

    rerender(<UMLDiagramClassBoxes {...baseProps} selectedClassIds={['b']} highlightedClassIds={new Set(['a', 'b'])} />);
    expect(Object.fromEntries(renders)).toEqual({ a: 1, b: 2, c: 2 });
    expect(getByTestId('box-c')).toHaveAttribute('data-dimmed', 'true');
  });

  it('re-renders every box when the zoom changes', () => {
    const { rerender } = render(<UMLDiagramClassBoxes {...baseProps} />);
    rerender(<UMLDiagramClassBoxes {...baseProps} scale={0.5} />);
    expect([...renders.values()]).toEqual([2, 2, 2]);
  });

  it('does not re-render the boxes for a small zoom step', () => {
    const { rerender } = render(<UMLDiagramClassBoxes {...baseProps} />);
    rerender(<UMLDiagramClassBoxes {...baseProps} scale={1.01} />);
    expect([...renders.values()]).toEqual([1, 1, 1]);
  });

  it('gives a drag the exact zoom factor', () => {
    const { rerender } = render(<UMLDiagramClassBoxes {...baseProps} />);
    rerender(<UMLDiagramClassBoxes {...baseProps} scale={1.01} />);
    expect(dragScales.get('a')?.()).toBe(1.01);
  });
});

describe('roundedBoxScale', () => {
  it('rounds the zoom factor to steps of about 5 %', () => {
    expect(roundedBoxScale(1)).toBeCloseTo(1);
    expect(roundedBoxScale(1.01)).toBeCloseTo(1);
    expect(roundedBoxScale(1.04)).toBeCloseTo(1.05);
    expect(Math.abs(roundedBoxScale(0.123) / 0.123 - 1)).toBeLessThan(0.026);
  });
});
