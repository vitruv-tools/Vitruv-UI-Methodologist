import type { Node } from 'reactflow';
import {
  FRAME_HEADER_HEIGHT,
  FRAME_PADDING,
  GROUP_NODE_SIZE,
  GROUP_STACK_DEPTH,
  GROUP_STACK_OFFSET,
  groupNodeId,
  memberRect,
  type ResolvedMetaModelGroup,
} from './metaModelGroups';
import { ecoreRectsOverlap, findFreeEcorePosition } from '../components/flow/flowCanvasLayoutUtils';

/**
 * The area of a meta model group is a hard border, like the VSUM circle (#793): a box of another
 * meta model stops at its edge instead of looking like a member, a collapsed stack can't be dropped
 * onto other boxes, and an expanded group's frame can't grow over them.
 */

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Position = { x: number; y: number };

/** Space kept between a group's area and the boxes around it. */
export const GROUP_AREA_GAP = 8;
/** How often a box is pushed out of areas before it stays where it was. */
const MAX_PUSHES = 4;

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width + GROUP_AREA_GAP &&
  b.x < a.x + a.width + GROUP_AREA_GAP &&
  a.y < b.y + b.height + GROUP_AREA_GAP &&
  b.y < a.y + a.height + GROUP_AREA_GAP;

const at = (node: Node, position: Position | undefined): Rect => ({
  ...memberRect(node),
  ...(position ? { x: position.x, y: position.y } : {}),
});

/** The stack of a collapsed group, with its primary member at `primary`. */
function stackRect(primary: Position): Rect {
  return {
    x: primary.x,
    y: primary.y - GROUP_STACK_DEPTH * GROUP_STACK_OFFSET,
    width: GROUP_NODE_SIZE.width,
    height: GROUP_NODE_SIZE.height,
  };
}

/** The frame of an expanded group around its members' boxes. */
function frameRect(memberRects: Rect[]): Rect {
  const left = Math.min(...memberRects.map(rect => rect.x)) - FRAME_PADDING;
  const top = Math.min(...memberRects.map(rect => rect.y)) - FRAME_PADDING - FRAME_HEADER_HEIGHT;
  const right = Math.max(...memberRects.map(rect => rect.x + rect.width)) + FRAME_PADDING;
  const bottom = Math.max(...memberRects.map(rect => rect.y + rect.height)) + FRAME_PADDING;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A group's area with its members where `moved` puts them; undefined if it shows nothing. */
function areaOf(
  { group, primaryId, memberIds }: ResolvedMetaModelGroup,
  byId: Map<string, Node>,
  moved: Map<string, Position>,
): Rect | undefined {
  if (group.collapsed) {
    const primary = byId.get(primaryId);
    return primary && !primary.hidden ? stackRect(moved.get(primaryId) ?? primary.position) : undefined;
  }
  const rects = memberIds.flatMap(id => {
    const node = byId.get(id);
    return node && !node.hidden ? [at(node, moved.get(id))] : [];
  });
  return rects.length === 0 ? undefined : frameRect(rects);
}

/** Moves `rect` the shortest way out of `area`, so that it keeps the gap. */
function pushedOut(rect: Rect, area: Rect): Position {
  const options: Position[] = [
    { x: area.x - rect.width - GROUP_AREA_GAP, y: rect.y },
    { x: area.x + area.width + GROUP_AREA_GAP, y: rect.y },
    { x: rect.x, y: area.y - rect.height - GROUP_AREA_GAP },
    { x: rect.x, y: area.y + area.height + GROUP_AREA_GAP },
  ];
  const distance = (option: Position) => Math.abs(option.x - rect.x) + Math.abs(option.y - rect.y);
  return options.reduce((best, option) => (distance(option) < distance(best) ? option : best), options[0]);
}

/** The boxes on the canvas that count as obstacles: meta model boxes that are shown. */
const isShownBox = (node: Node | undefined): node is Node => node?.type === 'ecoreFile' && !node.hidden;

/**
 * Keeps the areas of groups clear while boxes are dragged: a box that isn't a member is pushed out
 * of a group's area, and a member of an expanded group stays where it was if its frame would grow
 * over other boxes. Changes of hidden members (those of collapsed groups) are left as they are.
 */
export function keepGroupAreasClear(changes: any[], resolved: ResolvedMetaModelGroup[], nodes: Node[]): any[] {
  if (resolved.length === 0) return changes;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const moved = new Map<string, Position>(
    changes.flatMap((change: any) =>
      change.type === 'position' && change.position ? [[change.id, change.position as Position]] : []),
  );
  const groupOf = new Map<string, ResolvedMetaModelGroup>();
  for (const entry of resolved) for (const id of entry.memberIds) groupOf.set(id, entry);

  return changes.map((change: any) => {
    const node = byId.get(change.id);
    if (change.type !== 'position' || !change.position || !isShownBox(node)) return change;
    const own = groupOf.get(change.id);

    if (own && !own.group.collapsed) {
      const frame = areaOf(own, byId, moved);
      const members = new Set(own.memberIds);
      const blocked = frame !== undefined && nodes.some(other =>
        !members.has(other.id) && isShownBox(other) && overlaps(frame, at(other, moved.get(other.id))));
      if (!blocked) return change;
      moved.set(change.id, node.position);
      return { ...change, position: node.position, positionAbsolute: node.position };
    }

    let position: Position = change.position;
    for (let push = 0; push <= MAX_PUSHES; push++) {
      const rect = at(node, position);
      const area = resolved
        .filter(entry => entry !== own)
        .map(entry => areaOf(entry, byId, moved))
        .find((candidate): candidate is Rect => candidate !== undefined && overlaps(rect, candidate));
      if (!area) {
        moved.set(change.id, position);
        return position === change.position ? change : { ...change, position, positionAbsolute: position };
      }
      position = pushedOut(rect, area);
    }
    moved.set(change.id, node.position);
    return { ...change, position: node.position, positionAbsolute: node.position };
  });
}

/**
 * Keeps a collapsed group's stack where it is if a move would put it onto boxes that aren't its
 * members or onto another group's area, like a box at the VSUM circle. The move stays a move, so
 * that the drag still ends.
 */
export function holdBlockedStackMoves(changes: any[], resolved: ResolvedMetaModelGroup[], nodes: Node[]): any[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const noMoves = new Map<string, Position>();
  return changes.map((change: any) => {
    if (change.type !== 'position' || !change.position) return change;
    const entry = resolved.find(({ group }) => group.collapsed && groupNodeId(group.id) === change.id);
    const primary = entry ? byId.get(entry.primaryId) : undefined;
    if (!entry || !primary) return change;
    const stack = { ...stackRect({ x: change.position.x, y: change.position.y + GROUP_STACK_DEPTH * GROUP_STACK_OFFSET }) };
    const members = new Set(entry.memberIds);
    const onBox = nodes.some(node => !members.has(node.id) && isShownBox(node) && overlaps(stack, memberRect(node)));
    const onArea = resolved.some(other => {
      if (other === entry) return false;
      const area = areaOf(other, byId, noMoves);
      return area !== undefined && overlaps(stack, area);
    });
    if (!onBox && !onArea) return change;
    const held = stackRect(primary.position);
    return { ...change, position: { x: held.x, y: held.y }, positionAbsolute: { x: held.x, y: held.y } };
  });
}

/**
 * Where the members of a group go when it is expanded, for those whose boxes lie on top of another
 * box, e.g. because they were added at once and collapsed right away. The primary member stays;
 * every other member that overlaps goes to the nearest free place. Returns only the boxes that move.
 */
export function spreadOutOverlappingMembers(
  { primaryId, memberIds }: ResolvedMetaModelGroup,
  nodes: Node[],
): Map<string, Position> {
  const members = new Set(memberIds);
  const placed: { position: Position }[] = nodes.filter(node => !members.has(node.id) && isShownBox(node));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const moves = new Map<string, Position>();
  for (const id of [primaryId, ...memberIds.filter(member => member !== primaryId)]) {
    const node = byId.get(id);
    if (!node) continue;
    const { x, y } = node.position;
    const blocked = id !== primaryId && placed.some(other => ecoreRectsOverlap(x, y, other.position.x, other.position.y));
    const position = blocked ? findFreeEcorePosition(placed, node.position) : node.position;
    if (blocked) moves.set(id, position);
    placed.push({ position });
  }
  return moves;
}

