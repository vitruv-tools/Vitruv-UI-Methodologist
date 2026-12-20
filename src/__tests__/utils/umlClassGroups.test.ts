import { describe, expect, it } from 'vitest';
import {
  bundleUmlRelationships,
  computeUmlGroupedView,
  computeUmlGroupPaths,
  findCollapsedAncestor,
  hasUmlPackages,
  isUmlPackageNodeId,
  umlGroupKey,
  umlPackageNodeId,
  UML_GROUP_LABEL_HEIGHT,
  UML_GROUP_PADDING,
  type UmlGroupableClass,
  type UmlGroupableRelationship,
} from '../../utils/umlClassGroups';

const cls = (id: string, x: number, y: number, packagePath?: string[]): UmlGroupableClass => ({
  id, name: id.toUpperCase(), x, y, packagePath,
});
const rel = (
  id: string,
  sourceId: string,
  targetId: string,
  type: UmlGroupableRelationship['type'] = 'association',
): UmlGroupableRelationship => ({ id, sourceId, targetId, type });
const size = { width: 100, heightOf: () => 50 };

describe('computeUmlGroupPaths', () => {
  const classes = [cls('a', 0, 0, ['core']), cls('b', 0, 0, ['core', 'sub']), cls('c', 0, 0)];

  it('uses package paths and leaves classes without package out', () => {
    const paths = computeUmlGroupPaths('package', classes, []);
    expect(paths.get('a')).toEqual(['core']);
    expect(paths.get('b')).toEqual(['core', 'sub']);
    expect(paths.has('c')).toBe(false);
  });

  it('returns no groups when grouping is off', () => {
    expect(computeUmlGroupPaths('none', classes, []).size).toBe(0);
  });

  it('names clusters after their most connected class and skips single-class clusters', () => {
    const items = [cls('hub', 0, 0), cls('x', 0, 0), cls('y', 0, 0), cls('alone', 0, 0)];
    const paths = computeUmlGroupPaths('cluster', items, [
      rel('1', 'x', 'hub'), rel('2', 'y', 'hub'), rel('3', 'x', 'y'),
    ]);
    expect(paths.get('hub')).toEqual(['HUB cluster']);
    expect(paths.get('x')).toEqual(['HUB cluster']);
    expect(paths.has('alone')).toBe(false);
  });

  it('detects packages', () => {
    expect(hasUmlPackages(classes)).toBe(true);
    expect(hasUmlPackages([cls('c', 0, 0), cls('d', 0, 0, [])])).toBe(false);
  });
});

describe('findCollapsedAncestor', () => {
  it('returns the outermost collapsed group', () => {
    const collapsed = new Set([umlGroupKey(['a', 'b']), umlGroupKey(['a'])]);
    expect(findCollapsedAncestor(['a', 'b', 'c'], collapsed)).toEqual(['a']);
    expect(findCollapsedAncestor(['z'], collapsed)).toBeNull();
    expect(findCollapsedAncestor(undefined, collapsed)).toBeNull();
  });
});

describe('computeUmlGroupedView', () => {
  const classes = [
    cls('a', 0, 0, ['core']),
    cls('b', 200, 100, ['core', 'sub']),
    cls('c', 500, 500),
  ];
  const paths = computeUmlGroupPaths('package', classes, []);

  it('frames each group around its classes and nests parent frames around child frames', () => {
    const view = computeUmlGroupedView(classes, paths, new Set(), size);
    expect(view.shownClasses).toHaveLength(3);
    expect(view.packageNodes).toEqual([]);
    expect(view.frames.map(frame => frame.path)).toEqual([['core'], ['core', 'sub']]);

    const sub = view.frames[1];
    expect(sub).toMatchObject({
      x: 200 - UML_GROUP_PADDING,
      y: 100 - UML_GROUP_PADDING - UML_GROUP_LABEL_HEIGHT,
      width: 100 + 2 * UML_GROUP_PADDING,
      height: 50 + 2 * UML_GROUP_PADDING + UML_GROUP_LABEL_HEIGHT,
      classCount: 1,
    });
    const core = view.frames[0];
    expect(core.classCount).toBe(2);
    expect(core.x).toBe(-UML_GROUP_PADDING);
    expect(core.y).toBeLessThan(sub.y - UML_GROUP_LABEL_HEIGHT);
    expect(core.x + core.width).toBe(sub.x + sub.width + UML_GROUP_PADDING);
  });

  it('replaces a collapsed group by one package node at the top-left of its classes', () => {
    const view = computeUmlGroupedView(classes, paths, new Set([umlGroupKey(['core'])]), size);
    expect(view.shownClasses.map(c => c.id)).toEqual(['c']);
    expect(view.packageNodes).toEqual([expect.objectContaining({
      id: umlPackageNodeId(['core']),
      name: 'core',
      x: 0,
      y: 0,
      classCount: 2,
    })]);
    expect(view.frames).toEqual([]);
    expect(isUmlPackageNodeId(view.packageNodes[0].id)).toBe(true);
  });

  it('keeps the parent frame around a collapsed sub-package', () => {
    const view = computeUmlGroupedView(classes, paths, new Set([umlGroupKey(['core', 'sub'])]), size);
    expect(view.packageNodes.map(node => node.name)).toEqual(['sub']);
    expect(view.frames.map(frame => frame.path)).toEqual([['core']]);
    expect(view.frames[0].classCount).toBe(2);
  });
});

describe('bundleUmlRelationships', () => {
  const nodeIdOf = (id: string) => (id.startsWith('p') ? 'group::P' : id);

  it('keeps relationships between shown classes unchanged', () => {
    const result = bundleUmlRelationships([rel('r1', 'a', 'b')], nodeIdOf);
    expect(result).toEqual([expect.objectContaining({ id: 'r1', sourceId: 'a', targetId: 'b', parallelCount: 1 })]);
  });

  it('merges relationships to the same package node and labels them with a count', () => {
    const result = bundleUmlRelationships([
      rel('r1', 'a', 'p1', 'composition'),
      rel('r2', 'a', 'p2', 'inheritance'),
      rel('r3', 'p1', 'p2'),
      { ...rel('r4', 'b', 'p1'), label: 'owner', targetMultiplicity: '1' },
    ], nodeIdOf);

    expect(result).toHaveLength(2);
    const bundle = result.find(r => r.sourceId === 'a')!;
    expect(bundle).toMatchObject({
      id: 'bundle::a->group::P',
      targetId: 'group::P',
      type: 'association',
      label: '2 relationships',
      targetMultiplicity: undefined,
    });
    // A single relationship keeps its id and label so it can still be edited.
    expect(result.find(r => r.sourceId === 'b')).toMatchObject({
      id: 'r4', targetId: 'group::P', label: 'owner',
    });
  });

  it('keeps the type when all bundled relationships share it', () => {
    const result = bundleUmlRelationships([
      rel('r1', 'a', 'p1', 'inheritance'),
      rel('r2', 'a', 'p2', 'inheritance'),
    ], nodeIdOf);
    expect(result[0].type).toBe('inheritance');
  });
});
