import type {
  CorrespondenceDirection,
  CorrespondenceMetaModel,
  CorrespondenceOverview,
} from '../../utils/correspondences';
import {
  CORRESPONDENCE_BOX_HEIGHT,
  layoutCorrespondences,
  type CorrespondenceColumn,
} from '../../utils/correspondenceLayout';

const metaModel = (name: string, classes: string[]): CorrespondenceMetaModel => ({
  nodeId: name,
  sourceId: 1,
  name,
  nsUri: `http://${name}`,
  classes: classes.map(className => ({ name: className, isAbstract: false })),
});

type Pair = [leftClass: string, rightClass: string, ...labels: string[]];

function overview(
  left: string[],
  right: string[],
  pairs: Pair[],
  direction: CorrespondenceDirection = 'leftToRight',
): CorrespondenceOverview {
  return {
    left: metaModel('Left', left),
    right: metaModel('Right', right),
    correspondences: pairs.map(([leftClass, rightClass, ...labels]) => ({
      id: `${leftClass}|${rightClass}`,
      leftClass,
      rightClass,
      mappings: (labels.length > 0 ? labels : ['r']).map(label => ({
        label,
        direction,
        description: '',
        relation: { id: 1, sourceId: '', targetId: '' },
      })),
    })),
    unresolved: [],
  };
}

const names = (column: CorrespondenceColumn) => column.boxes.map(box => box.className);

/** Fails if two of the given vertical ranges touch each other. */
function expectApart(ranges: Array<{ y: number; height: number }>) {
  const sorted = [...ranges].sort((a, b) => a.y - b.y);
  sorted.slice(1).forEach((range, index) => {
    expect(range.y).toBeGreaterThan(sorted[index].y + sorted[index].height);
  });
}

describe('layoutCorrespondences', () => {
  it('puts corresponding classes next to each other, at the height of their line', () => {
    const { left, right, links } = layoutCorrespondences(overview(['A', 'B'], ['X', 'Y'], [['A', 'Y'], ['B', 'X']]));

    expect(names(left)).toEqual(['A', 'B']);
    expect(names(right)).toEqual(['Y', 'X']);
    expect(left.boxes.map(box => box.y)).toEqual(right.boxes.map(box => box.y));
    links.forEach(link => expect(link.start.y).toBe(link.end.y));
  });

  it('keeps boxes and labels apart however many lines cross', () => {
    const classes = Array.from({ length: 12 }, (_, index) => `C${index}`);
    // Every class is connected to several others, so there is no order without crossings.
    const pairs = classes.flatMap((name, index): Pair[] => [
      [name, classes[(index * 5) % 12], 'one', 'two', 'three'],
      [name, classes[(index * 7 + 3) % 12]],
    ]);
    const { left, right, links, width, height } = layoutCorrespondences(overview(classes, classes, pairs));

    expectApart(left.boxes.map(box => ({ y: box.y, height: CORRESPONDENCE_BOX_HEIGHT })));
    expectApart(right.boxes.map(box => ({ y: box.y, height: CORRESPONDENCE_BOX_HEIGHT })));
    expectApart(links.map(link => link.label));
    const bottoms = [...left.boxes, ...right.boxes].map(box => box.y + CORRESPONDENCE_BOX_HEIGHT);
    expect(height).toBeGreaterThan(Math.max(...bottoms, ...links.map(link => link.label.y + link.label.height)));
    expect(width).toBeGreaterThan(right.x + right.width);
  });

  it('starts and ends every line at the boxes of its classes', () => {
    const { left, right, links } = layoutCorrespondences(
      overview(['A', 'B', 'C'], ['X', 'Y'], [['A', 'X'], ['A', 'Y'], ['C', 'Y']]),
    );
    for (const { correspondence, start, end } of links) {
      const from = left.boxes.find(box => box.className === correspondence.leftClass);
      const to = right.boxes.find(box => box.className === correspondence.rightClass);
      expect(start).toEqual({ x: left.x + left.width, y: (from?.y ?? 0) + CORRESPONDENCE_BOX_HEIGHT / 2 });
      expect(end).toEqual({ x: right.x, y: (to?.y ?? 0) + CORRESPONDENCE_BOX_HEIGHT / 2 });
    }
  });

  it('shows classes without a line below the others, or not at all', () => {
    const model = overview(['A', 'B', 'C'], ['X', 'Y'], [['C', 'Y']]);

    const all = layoutCorrespondences(model);
    expect(names(all.left)).toEqual(['C', 'A', 'B']);
    expect(all.left.boxes.map(box => box.connected)).toEqual([true, false, false]);

    const onlyConnected = layoutCorrespondences(model, { showUnconnected: false });
    expect(names(onlyConnected.left)).toEqual(['C']);
    expect(names(onlyConnected.right)).toEqual(['Y']);
    expect(onlyConnected.height).toBeLessThan(all.height);
  });

  it('points arrows and labels in the direction of the reactions', () => {
    const [toRight] = layoutCorrespondences(overview(['A'], ['X'], [['A', 'X', 'created']])).links;
    expect(toRight).toMatchObject({ arrowAtStart: false, arrowAtEnd: true, label: { lines: ['created →'] } });

    const [toLeft] = layoutCorrespondences(overview(['A'], ['X'], [['A', 'X', 'created']], 'rightToLeft')).links;
    expect(toLeft).toMatchObject({ arrowAtStart: true, arrowAtEnd: false, label: { lines: ['← created'] } });
  });

  it('shortens names that are too long for the widest box', () => {
    const longName = 'AVeryLongClassName'.repeat(5);
    const [box] = layoutCorrespondences(overview([longName], ['X'], [])).left.boxes;
    expect(box.className).toBe(longName);
    expect(box.text.length).toBeLessThan(longName.length);
    expect(box.text.endsWith('…')).toBe(true);
  });

  it('keeps the direction of reactions whose name is shortened', () => {
    const longName = 'aVeryLongReactionName'.repeat(5);
    const [link] = layoutCorrespondences(overview(['A'], ['X'], [['A', 'X', longName]])).links;
    expect(link.label.lines[0]).toMatch(/^aVery.*… →$/);
  });

  it('can lay out meta models without classes', () => {
    const layout = layoutCorrespondences(overview([], [], []));
    expect(layout.links).toEqual([]);
    expect(layout.height).toBeGreaterThan(0);
    expect(Number.isFinite(layout.width)).toBe(true);
  });
});
