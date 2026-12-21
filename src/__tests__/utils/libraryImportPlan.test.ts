import type { MockedFunction } from 'vitest';
import type { DrawerModel } from '../../components/canvas/ModelDrawer';
import { apiService } from '../../services/api';
import type { VsumMetaModelRef } from '../../types/vsum';
import { autoGroupOf, describeLibraryImport, planLibraryImport } from '../../utils/libraryImportPlan';

vi.mock('../../services/api', () => ({
  apiService: {
    findMetaModelDependencies: vi.fn(),
  },
}));

const metaModel = (id: number, name: string): VsumMetaModelRef => ({
  id,
  name,
  description: name,
  domain: 'pcm',
  sourceId: undefined as unknown as number,
  keyword: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ecoreFileId: id + 100,
  genModelFileId: id + 200,
});

const pcm: DrawerModel = { id: 10, name: 'pcm', ecoreFileId: 110 };

describe('planLibraryImport', () => {
  const findDependencies = apiService.findMetaModelDependencies as MockedFunction<
    typeof apiService.findMetaModelDependencies
  >;

  beforeEach(() => {
    findDependencies.mockReset();
  });

  it('adds the dependencies that are neither in the project nor on the canvas, before the meta model', async () => {
    findDependencies.mockResolvedValue({
      data: {
        metaModelId: 10,
        metaModels: [
          { metaModel: metaModel(11, 'identifier'), inVsum: true },
          { metaModel: metaModel(12, 'stoex'), inVsum: false },
          { metaModel: metaModel(13, 'units'), inVsum: false },
          { metaModel: metaModel(14, 'probfunction'), inVsum: false },
        ],
        dependencies: [],
        unresolvedReferences: [
          { metaModelId: 10, reference: 'missing.ecore' },
          { metaModelId: 12, reference: 'missing.ecore' },
        ],
      },
    });

    const plan = await planLibraryImport(pcm, 7, libraryId => libraryId === 13);

    expect(findDependencies).toHaveBeenCalledWith(10, 7);
    expect(plan.models.map(model => model.id)).toEqual([12, 14, 10]);
    expect(plan.models[0]).toMatchObject({ name: 'stoex', sourceId: 12, ecoreFileId: 112 });
    expect(plan.addedDependencyNames).toEqual(['stoex', 'probfunction']);
    expect(plan.unresolvedReferences).toEqual(['missing.ecore']);
    expect(plan.resolved).toBe(true);
  });

  it('asks by the library id of a project copy', async () => {
    findDependencies.mockResolvedValue({
      data: { metaModelId: 70, metaModels: [], dependencies: [], unresolvedReferences: [] },
    });

    await planLibraryImport({ ...pcm, id: 7, sourceId: 70 }, undefined);

    expect(findDependencies).toHaveBeenCalledWith(70, undefined);
  });

  it('adds only the meta model if the dependencies cannot be resolved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    findDependencies.mockRejectedValue(new Error('offline'));

    const plan = await planLibraryImport(pcm, 7);

    expect(plan).toEqual({
      models: [pcm], addedDependencyNames: [], unresolvedReferences: [], resolved: false, alreadyOnCanvas: false,
    });
    warn.mockRestore();
  });

  it('adds only the meta model if the dependencies take too long', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    findDependencies.mockReturnValue(new Promise(() => undefined));

    const plan = await planLibraryImport(pcm, 7, () => false, 10);

    expect(plan.models).toEqual([pcm]);
    expect(plan.resolved).toBe(false);
    warn.mockRestore();
  });

  it('adds only the missing dependencies if the canvas already shows the meta model', async () => {
    findDependencies.mockResolvedValue({
      data: {
        metaModelId: 10,
        metaModels: [{ metaModel: metaModel(12, 'stoex'), inVsum: false }],
        dependencies: [],
        unresolvedReferences: [],
      },
    });

    const plan = await planLibraryImport(pcm, 7, libraryId => libraryId === 10);

    expect(plan.models.map(model => model.id)).toEqual([12]);
    expect(plan.alreadyOnCanvas).toBe(true);
  });

  it('copes with a response without data', async () => {
    findDependencies.mockResolvedValue({ data: undefined as never });

    const plan = await planLibraryImport(pcm, 7);

    expect(plan.models).toEqual([pcm]);
    expect(plan.resolved).toBe(true);
  });
});

describe('describeLibraryImport', () => {
  const plan = (names: string[], unresolved: string[] = [], extra: { resolved?: boolean; alreadyOnCanvas?: boolean } = {}) => ({
    models: [pcm],
    addedDependencyNames: names,
    unresolvedReferences: unresolved,
    resolved: extra.resolved ?? true,
    alreadyOnCanvas: extra.alreadyOnCanvas ?? false,
  });

  it('says nothing if only the meta model was added', () => {
    expect(describeLibraryImport(pcm, plan([]))).toBeNull();
  });

  it('names the added dependencies', () => {
    expect(describeLibraryImport(pcm, plan(['stoex']))).toEqual({
      message: 'Added pcm with 1 dependency: stoex.',
      details: undefined,
      type: 'success',
    });
    expect(describeLibraryImport(pcm, plan(['stoex', 'units']))?.message)
      .toBe('Added pcm with 2 dependencies: stoex, units.');
  });

  it('lists references that are not in the model library', () => {
    expect(describeLibraryImport(pcm, plan(['stoex'], ['missing.ecore']))).toEqual({
      message: 'Added pcm with 1 dependency: stoex.',
      details: 'Not found in the model library: missing.ecore',
      type: 'info',
    });
    expect(describeLibraryImport(pcm, plan([], ['missing.ecore']))).toEqual({
      message: 'pcm references meta models that are not in the model library.',
      details: 'Not found in the model library: missing.ecore',
      type: 'info',
    });
  });

  it('tells that the dependencies could not be resolved', () => {
    expect(describeLibraryImport(pcm, plan([], [], { resolved: false }))).toEqual({
      message: 'Added pcm. Its dependencies could not be resolved, so add them from the model library if it needs any.',
      type: 'info',
    });
    expect(describeLibraryImport(pcm, plan([], [], { resolved: false, alreadyOnCanvas: true }))).toBeNull();
  });

  it('only names the dependencies if the meta model was already on the canvas', () => {
    expect(describeLibraryImport(pcm, plan(['stoex', 'units'], [], { alreadyOnCanvas: true }))?.message)
      .toBe('Added 2 dependencies of pcm: stoex, units.');
  });

  it('tells that the dependencies were collapsed into a group', () => {
    expect(describeLibraryImport(pcm, plan(['stoex', 'units']), true)?.message)
      .toBe('Added pcm with 2 dependencies: stoex, units. They are collapsed into one group.');
  });
});

describe('autoGroupOf', () => {
  const planWith = (models: DrawerModel[], names: string[]) => ({
    models,
    addedDependencyNames: names,
    unresolvedReferences: [],
    resolved: true,
    alreadyOnCanvas: false,
  });
  const dependency = (id: number, name: string) => ({ ...pcm, id, sourceId: undefined, name });

  it('groups the meta model with at least 2 dependencies added with it', () => {
    const models = [dependency(11, 'stoex'), dependency(12, 'units'), pcm];

    expect(autoGroupOf(pcm, planWith(models, ['stoex', 'units']))).toEqual({ primaryLibraryId: 10, memberLibraryIds: [10, 11, 12] });
  });

  it('does not group a single dependency', () => {
    expect(autoGroupOf(pcm, planWith([dependency(11, 'stoex'), pcm], ['stoex']))).toBeNull();
  });

  it('leaves a meta model alone that was already on the canvas', () => {
    const models = [dependency(11, 'stoex'), dependency(12, 'units')];
    expect(autoGroupOf(pcm, { ...planWith(models, ['stoex', 'units']), alreadyOnCanvas: true })).toBeNull();
  });
});
