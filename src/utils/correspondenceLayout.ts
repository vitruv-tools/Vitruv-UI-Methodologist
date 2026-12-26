/**
 * Where the correspondence overview (#813) draws its boxes, lines and labels.
 *
 * The classes of the meta models are two columns. Every line runs through a label of its own in the
 * middle; since the labels are stacked in one column, they never cover each other, however many
 * lines cross.
 */
import type {
  ClassCorrespondence,
  CorrespondenceClass,
  CorrespondenceMetaModel,
  CorrespondenceOverview,
} from './correspondences';

export interface CorrespondenceBox {
  className: string;
  /** The class name, shortened to fit into the box. */
  text: string;
  isAbstract: boolean;
  connected: boolean;
  y: number;
}

export interface CorrespondenceColumn {
  title: string;
  x: number;
  width: number;
  boxes: CorrespondenceBox[];
}

export interface CorrespondenceLink {
  correspondence: ClassCorrespondence;
  /** From the box on the left through the label to the box on the right. */
  path: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  /** Whether a reaction changes the class on that side, which then gets an arrowhead. */
  arrowAtStart: boolean;
  arrowAtEnd: boolean;
  label: { x: number; y: number; width: number; height: number; lines: string[] };
}

export interface CorrespondenceLayout {
  width: number;
  height: number;
  left: CorrespondenceColumn;
  right: CorrespondenceColumn;
  links: CorrespondenceLink[];
}

export const CORRESPONDENCE_BOX_HEIGHT = 36;
export const CORRESPONDENCE_LABEL_LINE_HEIGHT = 17;
export const CORRESPONDENCE_LABEL_PADDING = 6;
export const CORRESPONDENCE_ARROW_LENGTH = 9;
/** Baseline of the meta model names above the columns. */
export const CORRESPONDENCE_TITLE_Y = 38;

const PADDING = 24;
const TITLE_HEIGHT = 40;
const ROW_GAP = 16;
/** Horizontal room between the boxes and the labels, in which the lines bend. */
const BEND_WIDTH = 96;
const BOX_WIDTH = { min: 150, max: 300 };
const LABEL_WIDTH = { min: 90, max: 400 };
const TEXT_MARGIN = 24;
/** Estimated width of a character of the 13px class names and the 12px labels. */
const CLASS_CHAR_WIDTH = 7.8;
const LABEL_CHAR_WIDTH = 6.8;
/** Width of the arrow next to a reaction, with its space. */
const ARROW_TEXT_WIDTH = 2 * LABEL_CHAR_WIDTH;
/** How often the columns are sorted by each other. More rounds hardly remove any more crossings. */
const SORT_ROUNDS = 4;

function clamp(value: number, { min, max }: { min: number; max: number }): number {
  return Math.min(max, Math.max(min, value));
}

function widthFor(texts: string[], charWidth: number, limits: { min: number; max: number }): number {
  const longest = Math.max(0, ...texts.map(text => text.length));
  return clamp(Math.ceil(longest * charWidth) + TEXT_MARGIN, limits);
}

function shorten(text: string, width: number, charWidth: number): string {
  const fitting = Math.floor((width - TEXT_MARGIN) / charWidth);
  return text.length <= fitting ? text : `${text.slice(0, fitting - 1)}…`;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

type Side = 'leftClass' | 'rightClass';

/** Sorts the classes of one side by the average position of the classes they are connected to. */
function sortByNeighbours(
  names: string[],
  side: Side,
  otherNames: string[],
  correspondences: readonly ClassCorrespondence[],
): string[] {
  const otherSide: Side = side === 'leftClass' ? 'rightClass' : 'leftClass';
  const otherIndex = new Map(otherNames.map((name, index) => [name, index]));
  const weight = new Map(names.map(name => [
    name,
    mean(correspondences.filter(c => c[side] === name).map(c => otherIndex.get(c[otherSide]) ?? 0)),
  ]));
  return [...names].sort((a, b) => (weight.get(a) ?? 0) - (weight.get(b) ?? 0));
}

/** The connected classes of both sides in an order with few crossing lines. */
function orderConnectedClasses(overview: CorrespondenceOverview): { left: string[]; right: string[] } {
  const { correspondences } = overview;
  const connected = (metaModel: CorrespondenceMetaModel, side: Side) => {
    const names = new Set(correspondences.map(c => c[side]));
    return metaModel.classes.map(cls => cls.name).filter(name => names.has(name));
  };
  let left = connected(overview.left, 'leftClass');
  let right = connected(overview.right, 'rightClass');
  for (let round = 0; round < SORT_ROUNDS; round++) {
    right = sortByNeighbours(right, 'rightClass', left, correspondences);
    left = sortByNeighbours(left, 'leftClass', right, correspondences);
  }
  return { left, right };
}

function labelText({ label, direction }: ClassCorrespondence['mappings'][number]): string {
  return direction === 'leftToRight' ? `${label} →` : `← ${label}`;
}

function labelHeight(correspondence: ClassCorrespondence): number {
  return correspondence.mappings.length * CORRESPONDENCE_LABEL_LINE_HEIGHT + 2 * CORRESPONDENCE_LABEL_PADDING;
}

interface Row {
  correspondence: ClassCorrespondence;
  centerY: number;
}

/** One row per line, in the order of the classes, high enough for its label and for a class box. */
function placeRows(
  correspondences: readonly ClassCorrespondence[],
  order: { left: string[]; right: string[] },
  top: number,
): Row[] {
  const sorted = [...correspondences].sort((a, b) =>
    order.left.indexOf(a.leftClass) - order.left.indexOf(b.leftClass)
    || order.right.indexOf(a.rightClass) - order.right.indexOf(b.rightClass));
  let y = top;
  return sorted.map(correspondence => {
    const height = Math.max(CORRESPONDENCE_BOX_HEIGHT, labelHeight(correspondence));
    const row = { correspondence, centerY: y + height / 2 };
    y += height + ROW_GAP;
    return row;
  });
}

interface ColumnOptions {
  metaModel: CorrespondenceMetaModel;
  side: Side;
  /** The connected classes from top to bottom. */
  connected: string[];
  rows: Row[];
  top: number;
  showUnconnected: boolean;
}

/** Puts each connected class in the middle of its lines, and the other classes below them. */
function placeColumn(options: ColumnOptions): Omit<CorrespondenceColumn, 'x'> {
  const { metaModel, side, connected, rows, top, showUnconnected } = options;
  const byName = new Map(metaModel.classes.map(cls => [cls.name, cls]));
  const isConnected = new Set(connected);
  const others = showUnconnected ? metaModel.classes.filter(cls => !isConnected.has(cls.name)) : [];
  const width = widthFor(
    [metaModel.name, ...connected, ...others.map(cls => cls.name)],
    CLASS_CHAR_WIDTH,
    BOX_WIDTH,
  );

  let nextY = top;
  const place = (cls: CorrespondenceClass, wantedY: number): CorrespondenceBox => {
    const y = Math.max(nextY, wantedY);
    nextY = y + CORRESPONDENCE_BOX_HEIGHT + ROW_GAP;
    return {
      className: cls.name,
      text: shorten(cls.name, width, CLASS_CHAR_WIDTH),
      isAbstract: cls.isAbstract,
      connected: isConnected.has(cls.name),
      y,
    };
  };

  const boxes = connected.map(name => {
    const centers = rows.filter(row => row.correspondence[side] === name).map(row => row.centerY);
    return place(byName.get(name) ?? { name, isAbstract: false }, mean(centers) - CORRESPONDENCE_BOX_HEIGHT / 2);
  });
  others.forEach(cls => boxes.push(place(cls, nextY)));
  return { title: shorten(metaModel.name, width, CLASS_CHAR_WIDTH), width, boxes };
}

function boxCenter(column: CorrespondenceColumn, className: string): number {
  const box = column.boxes.find(candidate => candidate.className === className);
  return (box?.y ?? 0) + CORRESPONDENCE_BOX_HEIGHT / 2;
}

function linkPath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  label: { x: number; width: number; centerY: number },
): string {
  const { x, width, centerY } = label;
  const labelEnd = x + width;
  const leftBend = (start.x + x) / 2;
  const rightBend = (labelEnd + end.x) / 2;
  return `M ${start.x},${start.y} C ${leftBend},${start.y} ${leftBend},${centerY} ${x},${centerY}`
    + ` L ${labelEnd},${centerY} C ${rightBend},${centerY} ${rightBend},${end.y} ${end.x},${end.y}`;
}

export function layoutCorrespondences(
  overview: CorrespondenceOverview,
  { showUnconnected = true }: { showUnconnected?: boolean } = {},
): CorrespondenceLayout {
  const order = orderConnectedClasses(overview);
  const top = PADDING + TITLE_HEIGHT;
  const rows = placeRows(overview.correspondences, order, top);
  const shared = { rows, top, showUnconnected };
  const left: CorrespondenceColumn = {
    x: PADDING,
    ...placeColumn({ ...shared, metaModel: overview.left, side: 'leftClass', connected: order.left }),
  };
  const labelX = left.x + left.width + BEND_WIDTH;
  const labelWidth = widthFor(
    overview.correspondences.flatMap(c => c.mappings.map(labelText)),
    LABEL_CHAR_WIDTH,
    LABEL_WIDTH,
  );
  const right: CorrespondenceColumn = {
    x: labelX + labelWidth + BEND_WIDTH,
    ...placeColumn({ ...shared, metaModel: overview.right, side: 'rightClass', connected: order.right }),
  };

  const links = rows.map(({ correspondence, centerY }): CorrespondenceLink => {
    const start = { x: left.x + left.width, y: boxCenter(left, correspondence.leftClass) };
    const end = { x: right.x, y: boxCenter(right, correspondence.rightClass) };
    const height = labelHeight(correspondence);
    return {
      correspondence,
      path: linkPath(start, end, { x: labelX, width: labelWidth, centerY }),
      start,
      end,
      arrowAtStart: correspondence.mappings.some(mapping => mapping.direction === 'rightToLeft'),
      arrowAtEnd: correspondence.mappings.some(mapping => mapping.direction === 'leftToRight'),
      label: {
        x: labelX,
        y: centerY - height / 2,
        width: labelWidth,
        height,
        lines: correspondence.mappings.map(mapping => labelText({
          ...mapping,
          label: shorten(mapping.label, labelWidth - ARROW_TEXT_WIDTH, LABEL_CHAR_WIDTH),
        })),
      },
    };
  });

  const bottoms = [
    top,
    ...[...left.boxes, ...right.boxes].map(box => box.y + CORRESPONDENCE_BOX_HEIGHT),
    ...links.map(link => link.label.y + link.label.height),
  ];
  return { width: right.x + right.width + PADDING, height: Math.max(...bottoms) + PADDING, left, right, links };
}
