import type { Node } from 'reactflow';
import { describe, expect, it } from 'vitest';
import { ECORE_FILE_BOX_SIZE } from '../../components/flow/flowCanvasConstants';
import { GROUP_AREA_GAP, holdBlockedStackMoves, keepGroupAreasClear } from '../../utils/metaModelGroupBounds';
import {
  FRAME_PADDING,
  GROUP_STACK_DEPTH,
  GROUP_STACK_OFFSET,
  groupNodeId,
  type ResolvedMetaModelGroup,
} from '../../utils/metaModelGroups';

const W = ECORE_FILE_BOX_SIZE.width;
const box = (id: string, x: number, y = 0, hidden = false): Node => ({
  id, type: 'ecoreFile', position: { x, y }, data: {}, ...(hidden ? { hidden } : {}),
});
const move = (id: string, x: number, y = 0, dragging = true) => ({ id, type: 'position', position: { x, y }, dragging });
const group = (collapsed: boolean, memberIds = ['a', 'b']): ResolvedMetaModelGroup => ({
  group: { id: 'g', primaryKey: 'mm:a', memberKeys: memberIds.map(id => `mm:${id}`), collapsed },
  primaryId: memberIds[0],
  memberIds,
});

describe('keepGroupAreasClear', () => {
  it('stops a box that is not a member at the edge of an expanded group, like the VSUM circle', () => {
    const nodes = [box('a', 0), box('b', W + 40), box('c', 3000)];
    const frameRight = 2 * W + 40 + FRAME_PADDING;

    const [change] = keepGroupAreasClear([move('c', frameRight - 50)], [group(false)], nodes);

    expect(change.position).toEqual({ x: frameRight + GROUP_AREA_GAP, y: 0 });
    expect(change.dragging).toBe(true);
  });

  it('stops a box at the stack of a collapsed group', () => {
    const nodes = [box('a', 0), box('b', 0, 0, true), box('c', 3000)];

    const [change] = keepGroupAreasClear([move('c', 100)], [group(true)], nodes);

    expect(change.position.x).toBeGreaterThan(W);
  });

  it('keeps a member where it is if the frame would grow over another box', () => {
    const nodes = [box('a', 0), box('b', W + 40), box('c', 2 * W + 150)];

    const [change] = keepGroupAreasClear([move('b', 2 * W + 100)], [group(false)], nodes);

    expect(change.position).toEqual({ x: W + 40, y: 0 });
  });

  it('lets members move within their group, and boxes move freely away from groups', () => {
    const nodes = [box('a', 0), box('b', W + 40), box('c', 3000)];
    const changes = [move('b', W + 80), move('c', 3100)];

    expect(keepGroupAreasClear(changes, [group(false)], nodes)).toEqual(changes);
  });

  it('leaves the hidden members of a collapsed group to their stack', () => {
    const nodes = [box('a', 0), box('b', 50, 0, true), box('c', 3000)];
    const changes = [move('b', 3000)];

    expect(keepGroupAreasClear(changes, [group(true)], nodes)).toEqual(changes);
  });
});

describe('holdBlockedStackMoves', () => {
  const stackAt = (x: number, y: number) => ({ x, y: y - GROUP_STACK_DEPTH * GROUP_STACK_OFFSET });

  it('lets a stack move onto free space', () => {
    const nodes = [box('a', 0), box('b', 0, 0, true), box('c', 3000)];
    const changes = [{ id: groupNodeId('g'), type: 'position', position: stackAt(500, 0), dragging: true }];

    expect(holdBlockedStackMoves(changes, [group(true)], nodes)).toEqual(changes);
  });

  it('holds a stack that would be dropped onto another box, and keeps the move so the drag ends', () => {
    const nodes = [box('a', 0), box('b', 0, 0, true), box('c', 3000)];
    const changes = [{ id: groupNodeId('g'), type: 'position', position: stackAt(2990, 0), dragging: false }];

    const [held] = holdBlockedStackMoves(changes, [group(true)], nodes);

    expect(held.position).toEqual(stackAt(0, 0));
    expect(held.dragging).toBe(false);
  });
});
