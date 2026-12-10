const renders = vi.hoisted(() => new Map<string, number>());
vi.mock('../../../components/canvas/UMLClassBox', () => ({
  UMLClassBox: ({ cls, selected, dimmed }: { cls: { id: string }; selected: boolean; dimmed: boolean }) => {
    renders.set(cls.id, (renders.get(cls.id) ?? 0) + 1);
    return <div data-testid={`box-${cls.id}`} data-selected={selected} data-dimmed={dimmed} />;
  },
}));

import { render } from '@testing-library/react';
import { UMLDiagramClassBoxes, type UMLDiagramClassBoxesProps } from '../../../components/canvas/UMLDiagramClassBoxes';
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
});
