import type { Edge, Node } from 'reactflow';
import {
  addMetaModelGroup,
  buildMetaModelGroupNodes,
  choosePrimaryMember,
  collapsedMemberMap,
  GROUP_STACK_DEPTH,
  GROUP_STACK_OFFSET,
  GROUPED_RELATION_EDGE_TYPE,
  groupIdOfNodeId,
  groupMemberKey,
  groupNodeId,
  hideCollapsedMembers,
  META_MODEL_GROUP_FRAME_NODE_TYPE,
  META_MODEL_GROUP_NODE_TYPE,
  memberMovesForStackMoves,
  type MetaModelGroup,
  removeMetaModelGroup,
  rerouteEdgesForGroups,
  resolveMetaModelGroups,
  setMetaModelGroupCollapsed,
  withoutMembers,
} from '../../utils/metaModelGroups';
import { DEPENDENCY_EDGE_TYPE } from '../../utils/ecoreDependencies';
import {
  loadMetaModelGroups,
  metaModelGroupsEqual,
  metaModelGroupsFromLayout,
  metaModelGroupStorageKey,
  sanitizeMetaModelGroups,
  saveMetaModelGroups,
} from '../../utils/metaModelGroupStorage';

const box = (id: string, libraryId: number | undefined, name: string, x = 0, y = 0): Node => ({
  id,
  type: 'ecoreFile',
  position: { x, y },
  data: {
    fileName: `${name}.ecore`,
    displayName: name,
    ...(libraryId === undefined ? {} : { metaModelId: libraryId, metaModelSourceId: libraryId }),
  },
});

const pcm = box('ecore-1', 10, 'pcm', 100, 200);
const stoex = box('ecore-2', 11, 'stoex', 400, 200);
const units = box('ecore-3', 12, 'units', 400, 500);
const uml = box('ecore-4', 13, 'uml', 900, 200);

const group = (overrides: Partial<MetaModelGroup> = {}): MetaModelGroup => ({
  id: 'g1',
  primaryKey: 'mm:10',
  memberKeys: ['mm:10', 'mm:11', 'mm:12'],
  collapsed: true,
  ...overrides,
});

const actions = { onToggleCollapsed: vi.fn(), onUngroup: vi.fn() };

describe('group member keys', () => {
  it('remembers a box by its library meta model, else by its node id', () => {
    expect(groupMemberKey(pcm)).toBe('mm:10');
    expect(groupMemberKey(box('ecore-9', undefined, 'local'))).toBe('id:ecore-9');
  });

  it('finds a project copy by the library meta model it was copied from', () => {
    const copy: Node = { ...pcm, id: 'ecore-copy', data: { ...pcm.data, metaModelId: 99, metaModelSourceId: 10 } };

    const [resolved] = resolveMetaModelGroups([group()], [copy, stoex]);

    expect(resolved.memberIds).toEqual(['ecore-copy', 'ecore-2']);
    expect(resolved.primaryId).toBe('ecore-copy');
  });
});

describe('resolveMetaModelGroups', () => {
  it('leaves out groups with fewer than 2 members on the canvas', () => {
    expect(resolveMetaModelGroups([group()], [pcm, uml])).toEqual([]);
  });

  it('falls back to the first member when the primary one is missing', () => {
    const [resolved] = resolveMetaModelGroups([group()], [stoex, units]);
    expect(resolved.primaryId).toBe('ecore-2');
  });
});

describe('changing groups', () => {
  it('moves boxes out of their previous group and dissolves groups left with one member', () => {
    const next = addMetaModelGroup([group()], { id: 'g2', primaryKey: 'mm:12', memberKeys: ['mm:11', 'mm:12'], collapsed: false });

    expect(next.map(g => g.id)).toEqual(['g2']);
  });

  it('ignores a group of fewer than 2 boxes', () => {
    const groups = [group()];
    expect(addMetaModelGroup(groups, { id: 'g2', primaryKey: 'mm:13', memberKeys: ['mm:13', 'mm:13'], collapsed: true })).toBe(groups);
  });

  it('dissolves a group once fewer than 2 members are left', () => {
    expect(withoutMembers([group()], ['mm:11'])[0].memberKeys).toEqual(['mm:10', 'mm:12']);
    expect(withoutMembers([group()], ['mm:11', 'mm:12'])).toEqual([]);
    const groups = [group()];
    expect(withoutMembers(groups, ['mm:13'])).toBe(groups);
  });

  it('picks another primary member when the primary one leaves', () => {
    expect(withoutMembers([group()], ['mm:10'])[0].primaryKey).toBe('mm:11');
  });

  it('collapses, expands and ungroups', () => {
    expect(setMetaModelGroupCollapsed([group()], 'g1', false)[0].collapsed).toBe(false);
    expect(removeMetaModelGroup([group()], 'g1')).toEqual([]);
  });
});

describe('choosePrimaryMember', () => {
  const dependency = (source: string, target: string): Edge => ({ id: `${source}-${target}`, source, target, type: DEPENDENCY_EDGE_TYPE });

  it('picks the member the others are dependencies of', () => {
    const edges = [dependency('ecore-1', 'ecore-2'), dependency('ecore-1', 'ecore-3'), dependency('ecore-2', 'ecore-3')];
    expect(choosePrimaryMember(['ecore-3', 'ecore-2', 'ecore-1'], edges)).toBe('ecore-1');
  });

  it('picks the first member without dependencies between them', () => {
    expect(choosePrimaryMember(['ecore-3', 'ecore-2'], [])).toBe('ecore-3');
  });
});

describe('buildMetaModelGroupNodes', () => {
  it('draws a collapsed group as a stack where its primary member is', () => {
    const resolved = resolveMetaModelGroups([group()], [pcm, stoex, units]);

    const [stack] = buildMetaModelGroupNodes(resolved, [pcm, stoex, units], { actions });

    expect(stack).toMatchObject({
      id: groupNodeId('g1'),
      type: META_MODEL_GROUP_NODE_TYPE,
      position: { x: 100, y: 200 - GROUP_STACK_DEPTH * GROUP_STACK_OFFSET },
      data: { groupId: 'g1', name: 'pcm', memberCount: 3 },
      selectable: false,
      hidden: false,
    });
    expect(stack.draggable).toBeUndefined();
    expect(groupIdOfNodeId(stack.id)).toBe('g1');
  });

  it('draws a frame around the members of an expanded group', () => {
    const resolved = resolveMetaModelGroups([group({ collapsed: false })], [pcm, stoex, units]);

    const [frame] = buildMetaModelGroupNodes(resolved, [pcm, stoex, units], { actions });

    expect(frame.type).toBe(META_MODEL_GROUP_FRAME_NODE_TYPE);
    expect(frame.position.x).toBeLessThan(100);
    expect(frame.position.y).toBeLessThan(200);
    expect(frame.position.x + (frame.width ?? 0)).toBeGreaterThan(400 + 118);
    expect(frame.position.y + (frame.height ?? 0)).toBeGreaterThan(500 + 126);
    expect(frame.draggable).toBe(false);
  });

  it('hides the stacks while all members are hidden, e.g. in the reaction view', () => {
    const hiddenBoxes = [{ ...pcm, hidden: true }, { ...stoex, hidden: true }];
    const resolved = resolveMetaModelGroups([group()], hiddenBoxes);
    expect(buildMetaModelGroupNodes(resolved, hiddenBoxes, { actions })[0]).toMatchObject({ hidden: true, draggable: false });
  });
});

describe('collapsed groups on the canvas', () => {
  const resolved = resolveMetaModelGroups([group()], [pcm, stoex, units, uml]);
  const collapsed = collapsedMemberMap(resolved);
  const stack = groupNodeId('g1');

  it('hides the boxes of collapsed members', () => {
    const shown = hideCollapsedMembers([pcm, stoex, units, uml], collapsed);
    expect(shown.filter(node => node.hidden).map(node => node.id)).toEqual(['ecore-1', 'ecore-2', 'ecore-3']);
    expect(hideCollapsedMembers([pcm], new Map())).toEqual([pcm]);
  });

  it('leaves out inner edges and leads outer ones to the stack', () => {
    const edges: Edge[] = [
      { id: 'dependency:ecore-1->ecore-2', source: 'ecore-1', target: 'ecore-2', type: DEPENDENCY_EDGE_TYPE },
      { id: 'r1', source: 'ecore-4', target: 'ecore-1', type: 'reactions' },
      { id: 'r2', source: 'ecore-4', target: 'ecore-2', type: 'reactions' },
      { id: 'r3', source: 'ecore-1', target: 'ecore-4', type: 'reactions', sourceHandle: 'right', targetHandle: 'left', style: { stroke: '#f97316' }, data: { reactionFileId: 9 } },
      { id: 'dependency:ecore-4->ecore-3', source: 'ecore-4', target: 'ecore-3', type: DEPENDENCY_EDGE_TYPE },
    ];

    const drawn = rerouteEdgesForGroups(edges, collapsed);

    expect(drawn.map(edge => [edge.type, edge.source, edge.target, edge.data?.count])).toEqual([
      [DEPENDENCY_EDGE_TYPE, 'ecore-4', stack, undefined],
      [GROUPED_RELATION_EDGE_TYPE, 'ecore-4', stack, 2],
      ['reactions', stack, 'ecore-4', undefined],
    ]);
  });

  it('keeps the only relation between two ends as it is, with its handles, only ending at the stack', () => {
    const relation: Edge = {
      id: 'r3', source: 'ecore-1', target: 'ecore-4', type: 'reactions',
      sourceHandle: 'right', targetHandle: 'left', style: { stroke: '#f97316' }, data: { reactionFileId: 9 },
    };

    expect(rerouteEdgesForGroups([relation], collapsed)).toEqual([{ ...relation, source: stack }]);
  });

  it('draws several relations as one stacked relation in their colour, which expands the groups', () => {
    const onExpand = vi.fn();
    const edges: Edge[] = [
      { id: 'r1', source: 'ecore-4', target: 'ecore-1', type: 'reactions', style: { stroke: '#f97316' } },
      { id: 'r2', source: 'ecore-4', target: 'ecore-2', type: 'reactions', style: { stroke: '#f97316' } },
    ];

    const [stacked] = rerouteEdgesForGroups(edges, collapsed, onExpand);
    stacked.data.onExpand();

    expect(stacked).toMatchObject({ type: GROUPED_RELATION_EDGE_TYPE, data: { count: 2, color: '#f97316' } });
    expect(onExpand).toHaveBeenCalledWith([groupIdOfNodeId(stack)]);
  });

  it('keeps edges of expanded groups', () => {
    const edges: Edge[] = [{ id: 'r1', source: 'ecore-4', target: 'ecore-1', type: 'reactions' }];
    expect(rerouteEdgesForGroups(edges, new Map())).toBe(edges);
  });

  it('moves the members along with the stack', () => {
    const moves = memberMovesForStackMoves(
      [{ id: stack, type: 'position', dragging: true, position: { x: 150, y: 288 } }, { id: 'ecore-4', type: 'position' }],
      resolved,
      [pcm, stoex, units, uml],
    );

    expect(moves.map(move => [move.id, move.position, move.dragging])).toEqual([
      ['ecore-1', { x: 150, y: 300 }, true],
      ['ecore-2', { x: 450, y: 300 }, true],
      ['ecore-3', { x: 450, y: 600 }, true],
    ]);
  });
});

describe('metaModelGroupStorage', () => {
  beforeEach(() => localStorage.clear());

  it('stores the groups of a project next to its layout', () => {
    saveMetaModelGroups(7, [group()]);

    expect(localStorage.getItem(metaModelGroupStorageKey(7))).not.toBeNull();
    expect(loadMetaModelGroups(7)).toEqual([group()]);
    expect(loadMetaModelGroups(8)).toEqual([]);
  });

  it('forgets the groups once there are none', () => {
    saveMetaModelGroups(7, [group()]);
    saveMetaModelGroups(7, []);
    expect(localStorage.getItem(metaModelGroupStorageKey(7))).toBeNull();
  });

  it('keeps only well-formed groups with each box in one group', () => {
    expect(sanitizeMetaModelGroups([
      group(),
      group({ id: 'g2', memberKeys: ['mm:12', 'mm:13'], primaryKey: 'mm:13' }),
      { id: 'g3', primaryKey: 'mm:20', memberKeys: ['mm:20'] },
      { id: 'g4', primaryKey: 'x', memberKeys: ['mm:30', 'mm:31'], collapsed: 'yes' },
      'nonsense',
    ])).toEqual([
      group(),
      { id: 'g4', primaryKey: 'mm:30', memberKeys: ['mm:30', 'mm:31'], collapsed: false },
    ]);
    expect(sanitizeMetaModelGroups({})).toEqual([]);
  });

  it('copes with unreadable stored data', () => {
    localStorage.setItem(metaModelGroupStorageKey(7), '{not json');
    expect(loadMetaModelGroups(7)).toEqual([]);
  });
});

describe('meta model groups in the V-SUM layout', () => {
  it('reads the groups, or nothing from a layout without groups', () => {
    expect(metaModelGroupsFromLayout({ metaModelGroups: [group()] })).toEqual([group()]);
    expect(metaModelGroupsFromLayout({ metaModelGroups: 'broken' })).toEqual([]);
    expect(metaModelGroupsFromLayout({ positions: {} })).toBeUndefined();
    expect(metaModelGroupsFromLayout(null)).toBeUndefined();
    expect(metaModelGroupsFromLayout([])).toBeUndefined();
  });

  it('compares groups regardless of their order', () => {
    const other = group({ id: 'g2', memberKeys: ['mm:20', 'mm:21'], primaryKey: 'mm:20' });
    expect(metaModelGroupsEqual([group(), other], [other, group()])).toBe(true);
    expect(metaModelGroupsEqual([group()], [group({ collapsed: false })])).toBe(false);
  });
});

