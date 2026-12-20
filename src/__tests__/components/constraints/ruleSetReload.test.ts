import { describe, expect, it } from 'vitest';
import type { ConstraintRule, RuleSet } from '../../../components/constraints/ConstraintsView';
import { keepRuleIds, mergeReloadedRuleSets, needsRuleSetsReload } from '../../../components/constraints/ruleSetReload';

const rule = (id: string, name: string, body = 'true', ruleSetId = 'rs_1'): ConstraintRule => ({
  id,
  name,
  description: '',
  severity: 'WARNING',
  ruleSetId,
  oclDefinition: `context a::A inv ${name}:\n  ${body}`,
  scope: ['a'],
  type: 'Single-Metamodel',
  createdAt: `created ${id}`,
  modifiedAt: '',
});

const set = (id: string, backendId: number | undefined, rules: ConstraintRule[], extra: Partial<RuleSet> = {}): RuleSet => ({
  id,
  backendId,
  name: `Set ${id}`,
  color: '#3b82f6',
  description: '',
  rules,
  collapsed: false,
  ...extra,
});

describe('needsRuleSetsReload', () => {
  it('reloads when the revision changes while synced', () => {
    expect(needsRuleSetsReload({ synced: true, revision: null }, { synced: true, revision: 1 })).toBe(true);
    expect(needsRuleSetsReload({ synced: true, revision: 3 }, { synced: true, revision: 4 })).toBe(true);
  });

  it('reloads when the revision starts again at 1 in a new room', () => {
    expect(needsRuleSetsReload({ synced: true, revision: 5 }, { synced: true, revision: 1 })).toBe(true);
  });

  it('reloads when the connection syncs again after it was lost, also with the same revision', () => {
    expect(needsRuleSetsReload({ synced: false, revision: 2 }, { synced: true, revision: 2 })).toBe(true);
    expect(needsRuleSetsReload(null, { synced: true, revision: null })).toBe(true);
  });

  it('does not reload while not synced, or when nothing changed', () => {
    expect(needsRuleSetsReload({ synced: true, revision: 2 }, { synced: false, revision: 3 })).toBe(false);
    expect(needsRuleSetsReload({ synced: true, revision: 2 }, { synced: true, revision: 2 })).toBe(false);
    expect(needsRuleSetsReload({ synced: true, revision: 2 }, null)).toBe(false);
  });
});

describe('keepRuleIds', () => {
  it('keeps the same object for a rule whose OCL did not change', () => {
    const known = [rule('r1', 'A'), rule('r2', 'B')];

    const kept = keepRuleIds([rule('new1', 'A'), rule('new2', 'B')], known, 'rs_1');

    expect(kept[0]).toBe(known[0]);
    expect(kept[1]).toBe(known[1]);
  });

  it('keeps the ID of a rule someone else edited, matched by name', () => {
    const known = [rule('r1', 'A'), rule('r2', 'B')];

    const kept = keepRuleIds([rule('new1', 'A'), rule('new2', 'B', 'false')], known, 'rs_1');

    expect(kept.map(r => r.id)).toEqual(['r1', 'r2']);
    expect(kept[1].oclDefinition).toContain('false');
    expect(kept[1].createdAt).toBe('created r2');
  });

  it('gives added rules new IDs and drops deleted ones', () => {
    const known = [rule('r1', 'A'), rule('r2', 'B')];

    const kept = keepRuleIds([rule('new1', 'B'), rule('new2', 'C')], known, 'rs_1');

    expect(kept.map(r => r.id)).toEqual(['r2', 'new2']);
  });

  it('uses each known rule once, also for rules with the same OCL', () => {
    const known = [rule('r1', 'A'), rule('r2', 'A')];

    const kept = keepRuleIds([rule('new1', 'A'), rule('new2', 'A'), rule('new3', 'A')], known, 'rs_1');

    expect(kept.map(r => r.id)).toEqual(['r1', 'r2', 'new3']);
  });

  it('puts the rules into the set they are kept in', () => {
    const known = [rule('r1', 'A', 'true', 'rs_local')];

    const kept = keepRuleIds([rule('new1', 'A'), rule('new2', 'B')], known, 'rs_local');

    expect(kept.map(r => r.ruleSetId)).toEqual(['rs_local', 'rs_local']);
    expect(kept[0]).toBe(known[0]);
  });
});

describe('mergeReloadedRuleSets', () => {
  it('keeps the ID, collapsed state and rule IDs of a set that is still there', () => {
    const current = [set('rs_local', 9, [rule('r1', 'A', 'true', 'rs_local')], { collapsed: true })];
    const loaded = [set('rs_9', 9, [rule('new1', 'A', 'true', 'rs_9'), rule('new2', 'B', 'true', 'rs_9')], { name: 'Renamed' })];

    const [merged] = mergeReloadedRuleSets(loaded, current, true);

    expect(merged).toMatchObject({ id: 'rs_local', backendId: 9, name: 'Renamed', collapsed: true });
    expect(merged.rules.map(r => r.id)).toEqual(['r1', 'new2']);
  });

  it('adds sets someone else created and drops saved sets someone else deleted, in the backend order', () => {
    const current = [set('rs_1', 1, []), set('rs_2', 2, [])];
    const loaded = [set('rs_2', 2, []), set('rs_3', 3, [])];

    expect(mergeReloadedRuleSets(loaded, current, true).map(rs => rs.id)).toEqual(['rs_2', 'rs_3']);
  });

  it('keeps unsaved local sets after the loaded ones, unless told not to', () => {
    const current = [set('crate-rules', undefined, []), set('rs_1', 1, [])];
    const loaded = [set('rs_1', 1, [])];

    expect(mergeReloadedRuleSets(loaded, current, true).map(rs => rs.id)).toEqual(['rs_1', 'crate-rules']);
    expect(mergeReloadedRuleSets(loaded, current, false).map(rs => rs.id)).toEqual(['rs_1']);
  });
});
