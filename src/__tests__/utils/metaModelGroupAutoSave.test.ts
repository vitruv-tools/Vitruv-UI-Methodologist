import { describe, expect, it, vi } from 'vitest';
import { createMetaModelGroupAutoSave } from '../../utils/metaModelGroupAutoSave';
import type { MetaModelGroup } from '../../utils/metaModelGroups';

const group = (id: string): MetaModelGroup => ({ id, primaryKey: 'mm:1', memberKeys: ['mm:1', 'mm:2'], collapsed: true });

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('createMetaModelGroupAutoSave', () => {
  it('saves the groups of a project right away', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const autoSave = createMetaModelGroupAutoSave(save, vi.fn());

    await autoSave(7, [group('a')]);

    expect(save).toHaveBeenCalledWith(7, [group('a')]);
  });

  it('sends one request at a time, and only the latest groups after a running one', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const autoSave = createMetaModelGroupAutoSave(save, vi.fn());

    const done = autoSave(7, [group('a')]);
    void autoSave(7, [group('b')]);
    void autoSave(7, [group('c')]);
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve();
    await done;

    expect(save.mock.calls.map(([, groups]) => groups[0].id)).toEqual(['a', 'c']);
  });

  it('saves projects independently', async () => {
    const save = vi.fn().mockReturnValue(new Promise(() => undefined));
    const autoSave = createMetaModelGroupAutoSave(save, vi.fn());

    void autoSave(1, [group('a')]);
    void autoSave(2, [group('b')]);

    expect(save).toHaveBeenCalledTimes(2);
  });

  it('reports a failed save, and tries again with the next change', async () => {
    const onError = vi.fn();
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const autoSave = createMetaModelGroupAutoSave(save, onError);

    await autoSave(7, [group('a')]);
    await autoSave(7, [group('b')]);

    expect(onError).toHaveBeenCalledWith(new Error('offline'));
    expect(save).toHaveBeenLastCalledWith(7, [group('b')]);
  });
});
