import type { MetaModelGroup } from './metaModelGroups';

/** Writes the groups of one project to the backend. Rejects if that failed. */
export type SaveMetaModelGroups = (projectId: number, groups: MetaModelGroup[]) => Promise<void>;

/**
 * Saves the meta model groups of a project as soon as the user changes them (#794), one request at
 * a time per project. Changes made while a request runs are sent afterwards, only the latest ones,
 * so the backend never ends up with older groups than the canvas.
 *
 * @param save writes the groups of a project
 * @param onError called when a save failed; the next change tries again
 */
export function createMetaModelGroupAutoSave(
  save: SaveMetaModelGroups,
  onError: (error: unknown) => void,
): (projectId: number, groups: MetaModelGroup[]) => Promise<void> {
  const running = new Map<number, Promise<void>>();
  const latest = new Map<number, MetaModelGroup[]>();

  async function drain(projectId: number): Promise<void> {
    for (let groups = latest.get(projectId); groups !== undefined; groups = latest.get(projectId)) {
      latest.delete(projectId);
      try {
        await save(projectId, groups);
      } catch (error) {
        onError(error);
      }
    }
    running.delete(projectId);
  }

  return (projectId, groups) => {
    latest.set(projectId, groups);
    const current = running.get(projectId);
    if (current !== undefined) return current;
    const next = drain(projectId);
    running.set(projectId, next);
    return next;
  };
}
