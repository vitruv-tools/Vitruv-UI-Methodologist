import type { DrawerModel } from '../components/canvas/ModelDrawer';
import { apiService } from '../services/api';
import { metaModelToDrawerModel } from './canvasModelLibrary';

/** From how many dependencies on, adding a meta model groups and collapses them with it (#794). */
export const AUTO_GROUP_MIN_DEPENDENCIES = 2;

/** How long adding a meta model waits for its dependencies before it adds the meta model alone. */
export const DEPENDENCY_RESOLUTION_TIMEOUT_MS = 8000;

/** What adding a meta model from the model library adds to the project. */
export interface LibraryImportPlan {
  /** The meta models to add, dependencies first and the chosen meta model last. */
  models: DrawerModel[];
  /** Names of the dependencies that are added together with the chosen meta model. */
  addedDependencyNames: string[];
  /** References of the Ecore files that no library meta model matches. */
  unresolvedReferences: string[];
  /** Whether the dependencies could be resolved; if not, only the chosen meta model is added. */
  resolved: boolean;
  /** Whether the canvas already shows the chosen meta model, so only dependencies are added. */
  alreadyOnCanvas: boolean;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms);
    promise.then(
      value => { globalThis.clearTimeout(timer); resolve(value); },
      error => { globalThis.clearTimeout(timer); reject(error); },
    );
  });
}

/**
 * Plans adding a meta model from the model library: it brings the library meta models its Ecore
 * file depends on, transitively, unless the project or the canvas already has them.
 *
 * If the dependencies can't be resolved in time, e.g. because the server is unavailable or does not
 * know the endpoint yet, the plan adds only the chosen meta model, as before.
 *
 * @param model the chosen meta model
 * @param projectId the open project, whose meta models are reused
 * @param isOnCanvas whether the canvas already shows a library meta model, e.g. added but not saved
 */
export async function planLibraryImport(
  model: DrawerModel,
  projectId: number | undefined,
  isOnCanvas: (libraryId: number) => boolean = () => false,
  timeoutMs: number = DEPENDENCY_RESOLUTION_TIMEOUT_MS,
): Promise<LibraryImportPlan> {
  const libraryId = model.sourceId ?? model.id;
  const alreadyOnCanvas = isOnCanvas(libraryId);
  const chosen = alreadyOnCanvas ? [] : [model];
  try {
    const { data } = await withTimeout(apiService.findMetaModelDependencies(libraryId, projectId), timeoutMs);
    const dependencies = (data?.metaModels ?? [])
      .filter(dependency => !dependency.inVsum)
      .map(dependency => metaModelToDrawerModel(dependency.metaModel, false))
      .filter(dependency => !isOnCanvas(dependency.sourceId ?? dependency.id));
    return {
      models: [...dependencies, ...chosen],
      addedDependencyNames: dependencies.map(dependency => dependency.name),
      unresolvedReferences: [
        ...new Set((data?.unresolvedReferences ?? []).map(unresolved => unresolved.reference)),
      ],
      resolved: true,
      alreadyOnCanvas,
    };
  } catch (error) {
    console.warn('Could not resolve the dependencies of meta model', libraryId, error);
    return { models: chosen, addedDependencyNames: [], unresolvedReferences: [], resolved: false, alreadyOnCanvas };
  }
}

/**
 * The library meta models to group and collapse after adding a meta model: the meta model and the
 * dependencies added with it, if there are at least {@link AUTO_GROUP_MIN_DEPENDENCIES} and the meta
 * model was not on the canvas yet.
 */
export function autoGroupOf(model: DrawerModel, plan: LibraryImportPlan): { primaryLibraryId: number; memberLibraryIds: number[] } | null {
  // A meta model already on the canvas may be in a group of the user's, which is left alone.
  if (plan.alreadyOnCanvas || plan.addedDependencyNames.length < AUTO_GROUP_MIN_DEPENDENCIES) return null;
  const primaryLibraryId = model.sourceId ?? model.id;
  return {
    primaryLibraryId,
    memberLibraryIds: [primaryLibraryId, ...plan.models.map(planned => planned.sourceId ?? planned.id)]
      .filter((id, index, ids) => ids.indexOf(id) === index),
  };
}

type LibraryImportNotice = { message: string; details?: string; type: 'info' | 'success' };

/** The message shown after adding a meta model, or `null` if nothing worth telling happened. */
export function describeLibraryImport(model: DrawerModel, plan: LibraryImportPlan, grouped = false): LibraryImportNotice | null {
  if (!plan.resolved) {
    return plan.alreadyOnCanvas
      ? null
      : { message: `Added ${model.name}. Its dependencies could not be resolved, so add them from the model library if it needs any.`, type: 'info' };
  }
  const unresolved = plan.unresolvedReferences.length > 0
    ? `Not found in the model library: ${plan.unresolvedReferences.join(', ')}`
    : undefined;
  const names = plan.addedDependencyNames;
  if (names.length === 0) {
    return unresolved
      ? { message: `${model.name} references meta models that are not in the model library.`, details: unresolved, type: 'info' }
      : null;
  }
  const count = `${names.length} ${names.length === 1 ? 'dependency' : 'dependencies'}`;
  const added = plan.alreadyOnCanvas
    ? `Added ${count} of ${model.name}: ${names.join(', ')}.`
    : `Added ${model.name} with ${count}: ${names.join(', ')}.`;
  const message = grouped ? `${added} They are collapsed into one group.` : added;
  return { message, details: unresolved, type: unresolved ? 'info' : 'success' };
}
