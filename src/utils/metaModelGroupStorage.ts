import type { MetaModelGroup } from './metaModelGroups';
import type { VsumLayoutProjectId } from './vsumLayoutStorage';
import { vsumLayoutStorageKey } from './vsumLayoutStorage';

/**
 * The meta model groups of a project are kept next to its box positions, in the browser's layout
 * of the project; where a collapsed group's stack is drawn follows from its primary member's
 * position there.
 */
const GROUPS_SUFFIX = '.groups';
const MAX_GROUPS = 200;
const MAX_MEMBERS = 200;
const MAX_KEY_LENGTH = 512;

export const metaModelGroupStorageKey = (projectId: VsumLayoutProjectId): string =>
  `${vsumLayoutStorageKey(projectId)}${GROUPS_SUFFIX}`;

const isKey = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_KEY_LENGTH;

function sanitizeGroup(raw: unknown): MetaModelGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const { id, primaryKey, memberKeys, collapsed } = raw as Record<string, unknown>;
  if (!isKey(id) || !isKey(primaryKey) || !Array.isArray(memberKeys)) return null;
  const members = [...new Set(memberKeys.filter(isKey))].slice(0, MAX_MEMBERS);
  if (members.length < 2) return null;
  return {
    id,
    primaryKey: members.includes(primaryKey) ? primaryKey : members[0],
    memberKeys: members,
    collapsed: collapsed === true,
  };
}

/** Keeps the well-formed groups of stored data, each box in one group at most. */
export function sanitizeMetaModelGroups(raw: unknown): MetaModelGroup[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const seenMembers = new Set<string>();
  const groups: MetaModelGroup[] = [];
  for (const entry of raw.slice(0, MAX_GROUPS)) {
    const group = sanitizeGroup(entry);
    if (!group || seenIds.has(group.id) || group.memberKeys.some(key => seenMembers.has(key))) continue;
    seenIds.add(group.id);
    group.memberKeys.forEach(key => seenMembers.add(key));
    groups.push(group);
  }
  return groups;
}

export function loadMetaModelGroups(projectId: VsumLayoutProjectId): MetaModelGroup[] {
  try {
    const raw = localStorage.getItem(metaModelGroupStorageKey(projectId));
    return raw ? sanitizeMetaModelGroups(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveMetaModelGroups(projectId: VsumLayoutProjectId, groups: MetaModelGroup[]): void {
  try {
    const key = metaModelGroupStorageKey(projectId);
    if (groups.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(sanitizeMetaModelGroups(groups)));
  } catch {
    /* quota / private browsing */
  }
}
