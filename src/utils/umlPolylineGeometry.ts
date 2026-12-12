/**
 * Geometry for relationship lines drawn as polylines: straight lines have two points, routed
 * (orthogonal) lines have bend points in between.
 */
import { segmentIntersection, type LineBridge, type Point } from './umlDiagramGeometry';

/** A line hop where another line crosses `segment` of this polyline. */
export interface PolylineBridge extends LineBridge {
  segment: number;
}

export interface PolylineInput {
  id: string;
  points: readonly Point[];
}

const BRIDGE_GAP_HALF = 10;
const BRIDGE_BULGE = 10;
/** Grid cell size for finding crossing candidates without comparing every pair of segments. */
const GRID_CELL_SIZE = 240;

interface IndexedSegment {
  lineIndex: number;
  segment: number;
  a: Point;
  b: Point;
}

function toSegments(lines: readonly PolylineInput[]): IndexedSegment[] {
  return lines.flatMap((line, lineIndex) => line.points.slice(1).map((point, index) => ({
    lineIndex,
    segment: index,
    a: line.points[index],
    b: point,
  })));
}

function cellRange(min: number, max: number): number[] {
  const first = Math.floor(min / GRID_CELL_SIZE);
  const last = Math.floor(max / GRID_CELL_SIZE);
  const cells: number[] = [];
  for (let cell = first; cell <= last; cell++) cells.push(cell);
  return cells;
}

/** Bucket segments by the grid cells their bounding boxes touch. */
function buildSegmentGrid(segments: readonly IndexedSegment[]): Map<string, number[]> {
  const grid = new Map<string, number[]>();
  segments.forEach((segment, index) => {
    const xs = cellRange(Math.min(segment.a.x, segment.b.x), Math.max(segment.a.x, segment.b.x));
    const ys = cellRange(Math.min(segment.a.y, segment.b.y), Math.max(segment.a.y, segment.b.y));
    xs.forEach(x => ys.forEach(y => {
      const key = `${x}:${y}`;
      const bucket = grid.get(key) ?? [];
      bucket.push(index);
      grid.set(key, bucket);
    }));
  });
  return grid;
}

function bulgeSignFor(segment: IndexedSegment, other: IndexedSegment, hit: Point): 1 | -1 {
  const length = Math.max(Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y), 0.0001);
  const ux = (segment.b.x - segment.a.x) / length;
  const uy = (segment.b.y - segment.a.y) / length;
  const otherMid = { x: (other.a.x + other.b.x) / 2, y: (other.a.y + other.b.y) / 2 };
  const cross = ux * (otherMid.y - hit.y) - uy * (otherMid.x - hit.x);
  return cross > 0 ? 1 : -1;
}

/**
 * Find where lines cross. Like `computeLineBridges`, the earlier line of each crossing pair
 * gets the bridge. Segments of the same line never bridge each other.
 */
export function computePolylineBridges(
  lines: readonly PolylineInput[],
): Map<string, PolylineBridge[]> {
  const segments = toSegments(lines);
  const bridges = new Map<string, PolylineBridge[]>();
  const checked = new Set<string>();

  buildSegmentGrid(segments).forEach(bucket => {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const [first, second] = bucket[i] < bucket[j] ? [bucket[i], bucket[j]] : [bucket[j], bucket[i]];
        const a = segments[first];
        const b = segments[second];
        if (a.lineIndex === b.lineIndex) continue;
        const pairKey = `${first}:${second}`;
        if (checked.has(pairKey)) continue;
        checked.add(pairKey);

        const hit = segmentIntersection(a.a, a.b, b.a, b.b);
        if (!hit) continue;
        const id = lines[a.lineIndex].id;
        const list = bridges.get(id) ?? [];
        list.push({ segment: a.segment, t: hit.t, bulgeSign: bulgeSignFor(a, b, hit) });
        bridges.set(id, list);
      }
    }
  });
  return bridges;
}

function bridgedSegmentD(start: Point, end: Point, bridges: readonly PolylineBridge[]): string {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.max(Math.hypot(dx, dy), 0.0001);
  const ux = dx / length;
  const uy = dy / length;
  let d = '';
  [...bridges].sort((a, b) => a.t - b.t).forEach(bridge => {
    const ix = start.x + dx * bridge.t;
    const iy = start.y + dy * bridge.t;
    const gapStart = { x: ix - ux * BRIDGE_GAP_HALF, y: iy - uy * BRIDGE_GAP_HALF };
    const gapEnd = { x: ix + ux * BRIDGE_GAP_HALF, y: iy + uy * BRIDGE_GAP_HALF };
    const bulgeX = ix - uy * bridge.bulgeSign * BRIDGE_BULGE;
    const bulgeY = iy + ux * bridge.bulgeSign * BRIDGE_BULGE;
    d += ` L ${gapStart.x} ${gapStart.y} Q ${bulgeX} ${bulgeY} ${gapEnd.x} ${gapEnd.y}`;
  });
  return `${d} L ${end.x} ${end.y}`;
}

/** SVG path through all points, with a small hop wherever another line crosses. */
export function bridgedPolylinePathD(
  points: readonly Point[],
  bridges: readonly PolylineBridge[] = [],
): string {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length; index++) {
    const segmentBridges = bridges.filter(bridge => bridge.segment === index - 1);
    d += bridgedSegmentD(points[index - 1], points[index], segmentBridges);
  }
  return d;
}

/** Point halfway along the polyline, measured by length. */
export function polylineMidpoint(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  const lengths = points.slice(1).map((point, index) => (
    Math.hypot(point.x - points[index].x, point.y - points[index].y)
  ));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (let index = 0; index < lengths.length; index++) {
    if (remaining <= lengths[index] && lengths[index] > 0) {
      const t = remaining / lengths[index];
      const start = points[index];
      const end = points[index + 1];
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    }
    remaining -= lengths[index];
  }
  return points.at(-1)!;
}

/**
 * Move the first and last point inwards along their segments, at most half a segment.
 * `endInset` defaults to `startInset`; an inset of 0 keeps that end where it is.
 */
export function insetPolylineEnds(
  points: readonly Point[],
  startInset: number,
  endInset: number = startInset,
): Point[] {
  if (points.length < 2) return [...points];
  const moveTowards = (from: Point, to: Point, inset: number): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 0.0001 || inset <= 0) return from;
    const distance = Math.min(inset, Math.max(0, length / 2 - 8));
    return {
      x: from.x + ((to.x - from.x) / length) * distance,
      y: from.y + ((to.y - from.y) / length) * distance,
    };
  };
  const result = [...points];
  result[0] = moveTowards(points[0], points[1], startInset);
  result[result.length - 1] = moveTowards(points.at(-1)!, points.at(-2)!, endInset);
  return result;
}
