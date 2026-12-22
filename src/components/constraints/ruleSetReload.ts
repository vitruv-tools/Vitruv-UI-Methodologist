import type { ConstraintRule, RuleSet } from './ConstraintsView';

/**
 * What the collaboration connection tells about the project's rule sets: whether it is synced, and
 * the shared revision, which changes whenever someone changes the rule sets (`null` until then).
 */
export interface SharedRuleSets {
  synced: boolean;
  revision: number | null;
}

/**
 * Whether the rule sets have to be loaded again, going from `previous` to `next`: when the revision
 * changed, or when the connection synced again after it wasn't (changes may have been missed
 * meanwhile). The revision is compared for equality only, as a new room starts counting again.
 */
export function needsRuleSetsReload(previous: SharedRuleSets | null, next: SharedRuleSets | null): boolean {
  if (!next?.synced) return false;
  return !previous?.synced || previous.revision !== next.revision;
}

/**
 * The rule sets after loading them again: the loaded ones in the backend's order, followed by the
 * unsaved local ones if `keepUnsaved`. A saved local set the backend no longer has was deleted by
 * someone else and is left out. A set that is still there keeps its ID, whether it is collapsed, and
 * the IDs of its rules (see {@link keepRuleIds}), so an open editor still finds them.
 */
export function mergeReloadedRuleSets(loaded: RuleSet[], current: RuleSet[], keepUnsaved: boolean): RuleSet[] {
  const known = new Map(current.filter(rs => rs.backendId != null).map(rs => [rs.backendId, rs]));
  const merged = loaded.map(rs => {
    const before = known.get(rs.backendId);
    if (!before) return rs;
    return { ...rs, id: before.id, collapsed: before.collapsed, rules: keepRuleIds(rs.rules, before.rules, before.id) };
  });
  const unsaved = keepUnsaved ? current.filter(rs => rs.backendId == null) : [];
  return [...merged, ...unsaved];
}

/**
 * The `loaded` rules of a set, with the IDs of the rules it had before (`known`), as the backend
 * stores a set as one OCL text without rule IDs. A loaded rule gets the ID of a known rule with the
 * same OCL, or else of one with the same name (it was edited); each known rule is used once. A rule
 * whose OCL didn't change stays the same object.
 */
export function keepRuleIds(loaded: ConstraintRule[], known: ConstraintRule[], ruleSetId: string): ConstraintRule[] {
  const unused = [...known];
  const take = (matches: (rule: ConstraintRule) => boolean) => {
    const index = unused.findIndex(matches);
    return index < 0 ? undefined : unused.splice(index, 1)[0];
  };
  const sameOcl = loaded.map(rule => take(k => k.oclDefinition === rule.oclDefinition));
  return loaded.map((rule, i) => {
    const unchanged = sameOcl[i];
    if (unchanged) return unchanged.ruleSetId === ruleSetId ? unchanged : { ...unchanged, ruleSetId };
    const edited = take(k => k.name === rule.name);
    return edited
      ? { ...rule, id: edited.id, ruleSetId, createdAt: edited.createdAt }
      : { ...rule, ruleSetId };
  });
}
