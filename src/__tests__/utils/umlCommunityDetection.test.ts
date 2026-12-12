import { describe, expect, it } from 'vitest';
import { detectCommunities } from '../../utils/umlCommunityDetection';

const clique = (ids: string[]) => ids.flatMap((a, i) => ids.slice(i + 1).map(b => ({ source: a, target: b })));

describe('detectCommunities', () => {
  it('separates two dense groups joined by a single edge', () => {
    const left = ['a1', 'a2', 'a3', 'a4'];
    const right = ['b1', 'b2', 'b3', 'b4'];
    const result = detectCommunities(
      [...left, ...right],
      [...clique(left), ...clique(right), { source: 'a1', target: 'b1' }],
    );

    const leftCommunity = result.get('a1');
    const rightCommunity = result.get('b1');
    expect(leftCommunity).not.toBe(rightCommunity);
    left.forEach(id => expect(result.get(id)).toBe(leftCommunity));
    right.forEach(id => expect(result.get(id)).toBe(rightCommunity));
  });

  it('puts nodes without edges into communities of their own', () => {
    const result = detectCommunities(['x', 'y', 'z'], [{ source: 'x', target: 'y' }]);
    expect(result.get('x')).toBe(result.get('y'));
    expect(result.get('z')).not.toBe(result.get('x'));
  });

  it('ignores self-loops and edges to unknown nodes', () => {
    const result = detectCommunities(['a', 'b'], [
      { source: 'a', target: 'a' },
      { source: 'a', target: 'missing' },
    ]);
    expect(result.get('a')).not.toBe(result.get('b'));
  });

  it('numbers communities from zero in order of first appearance', () => {
    const result = detectCommunities(['a', 'b', 'c'], []);
    expect([...result.values()]).toEqual([0, 1, 2]);
  });

  it('merges small groups across levels (ring of cliques)', () => {
    const groups = Array.from({ length: 6 }, (_, g) => Array.from({ length: 5 }, (_, i) => `g${g}n${i}`));
    const ring = groups.map((group, g) => ({ source: group[0], target: groups[(g + 1) % groups.length][0] }));
    const result = detectCommunities(groups.flat(), [...groups.flatMap(clique), ...ring]);
    groups.forEach(group => {
      const community = result.get(group[0]);
      group.forEach(id => expect(result.get(id)).toBe(community));
    });
    expect(new Set(result.values()).size).toBeGreaterThan(1);
  });

  it('is deterministic', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const edges = [...clique(['a', 'b', 'c']), { source: 'c', target: 'd' }, { source: 'd', target: 'e' }];
    expect(detectCommunities(ids, edges)).toEqual(detectCommunities(ids, edges));
  });
});
