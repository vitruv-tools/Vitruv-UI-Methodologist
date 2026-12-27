/** Kinds, readable text and checks for the steps of a change scenario (#810). */
import type { ChangeKind, ScenarioStep } from '../services/api';
import { deriveModelAlias, extractElementFromEObjectId, FEATURE_SEPARATOR } from './EcoreIdentifiers';
import {
  allFeaturesOf,
  findClass,
  findMetamodel,
  type FeatureType,
  type ScenarioClass,
  type ScenarioFeature,
  type ScenarioMetamodel,
} from './scenarioMetamodels';

export const ELEMENT_KINDS: ChangeKind[] = ['CREATED', 'DELETED', 'INSERTED_AS_ROOT', 'REMOVED_AS_ROOT'];

/** Which features each feature kind changes. */
const FEATURE_KINDS: Partial<Record<ChangeKind, { type: FeatureType; many: boolean }>> = {
  INSERTED_IN: { type: 'reference', many: true },
  REMOVED_FROM: { type: 'reference', many: true },
  REPLACED_AT: { type: 'reference', many: false },
  ATTRIBUTE_INSERTED: { type: 'attribute', many: true },
  ATTRIBUTE_REMOVED: { type: 'attribute', many: true },
  ATTRIBUTE_REPLACED: { type: 'attribute', many: false },
};

export const ALL_KINDS: ChangeKind[] = [...ELEMENT_KINDS, ...(Object.keys(FEATURE_KINDS) as ChangeKind[])];

export const KIND_LABELS: Record<ChangeKind, string> = {
  CREATED: 'create',
  DELETED: 'delete',
  INSERTED_AS_ROOT: 'insert as root',
  REMOVED_AS_ROOT: 'remove as root',
  INSERTED_IN: 'insert into reference',
  REMOVED_FROM: 'remove from reference',
  REPLACED_AT: 'replace reference',
  ATTRIBUTE_INSERTED: 'insert into attribute',
  ATTRIBUTE_REMOVED: 'remove from attribute',
  ATTRIBUTE_REPLACED: 'replace attribute',
};

export function isFeatureKind(kind: ChangeKind): boolean {
  return FEATURE_KINDS[kind] !== undefined;
}

/** Whether a feature can be changed by a step of this kind. */
export function featureFitsKind(feature: ScenarioFeature, kind: ChangeKind): boolean {
  const fit = FEATURE_KINDS[kind];
  return fit !== undefined && fit.type === feature.type && fit.many === feature.many;
}

/** The features of a class, inherited ones included, that a step of this kind can change. */
export function featuresForKind(
  cls: ScenarioClass,
  kind: ChangeKind,
  metamodels: ScenarioMetamodel[],
): ScenarioFeature[] {
  return allFeaturesOf(cls, metamodels).filter(feature => featureFitsKind(feature, kind));
}

/** The element kinds, and the feature kinds for which the class has a fitting feature. */
export function kindsForClass(cls: ScenarioClass, metamodels: ScenarioMetamodel[]): ChangeKind[] {
  const features = allFeaturesOf(cls, metamodels);
  return ALL_KINDS.filter(kind => !isFeatureKind(kind) || features.some(feature => featureFitsKind(feature, kind)));
}

export interface ResolvedStep {
  metamodel?: ScenarioMetamodel;
  cls?: ScenarioClass;
  feature?: ScenarioFeature;
  /** What could not be found, e.g. "class not found"; empty if everything was found. */
  problem: string | null;
}

/** Finds the metamodel, class and feature of a step in the project's metamodels. */
export function resolveStep(step: ScenarioStep, metamodels: ScenarioMetamodel[]): ResolvedStep {
  const metamodel = findMetamodel(metamodels, step.metamodel);
  if (!metamodel) return { problem: 'metamodel not in this project' };
  const cls = findClass(metamodel, step.eClass);
  if (!cls) return { metamodel, problem: 'class not found in the metamodel' };
  if (step.feature === null) return { metamodel, cls, problem: null };
  const feature = allFeaturesOf(cls, metamodels).find(candidate => candidate.id === step.feature);
  if (!feature) return { metamodel, cls, problem: 'feature not found in the class or its supertypes' };
  return { metamodel, cls, feature, problem: null };
}

function nameAfterFragment(id: string): string {
  return extractElementFromEObjectId(id);
}

function featureName(featureId: string): string {
  const element = nameAfterFragment(featureId);
  return element.slice(element.lastIndexOf(FEATURE_SEPARATOR) + 1);
}

function describeChange(kind: ChangeKind, className: string, feature: string): string {
  switch (kind) {
    case 'CREATED': return `create ${className}`;
    case 'DELETED': return `delete ${className}`;
    case 'INSERTED_AS_ROOT': return `insert ${className} as root`;
    case 'REMOVED_AS_ROOT': return `remove ${className} as root`;
    case 'INSERTED_IN':
    case 'ATTRIBUTE_INSERTED': return `insert into ${className}.${feature}`;
    case 'REMOVED_FROM':
    case 'ATTRIBUTE_REMOVED': return `remove from ${className}.${feature}`;
    default: return `replace ${className}.${feature}`;
  }
}

/** A step as text, e.g. "Persons: replace Person.name". Unknown parts are read from the ids. */
export function describeStep(step: ScenarioStep, resolved: ResolvedStep): string {
  const metamodel = resolved.metamodel?.label ?? deriveModelAlias(step.metamodel);
  const className = resolved.cls?.name ?? nameAfterFragment(step.eClass);
  const feature = step.feature === null ? '' : featureName(step.feature);
  return `${metamodel}: ${describeChange(step.kind, className, feature)}`;
}

/** The list with the item at `from` moved to `to`; the same list if either is out of range. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export const MAX_SCENARIO_NAME_LENGTH = 255;

/** Why the backend would reject a scenario name, or null if it is fine. */
export function scenarioNameProblem(name: string): string | null {
  if (name.trim() === '') return 'Enter a name.';
  if (name.length > MAX_SCENARIO_NAME_LENGTH) {
    return `The name can have at most ${MAX_SCENARIO_NAME_LENGTH} characters (now ${name.length}).`;
  }
  return null;
}

export function sameSteps(a: readonly ScenarioStep[], b: readonly ScenarioStep[]): boolean {
  return a.length === b.length && a.every((step, index) => sameStep(step, b[index]));
}

export function sameStep(a: ScenarioStep, b: ScenarioStep): boolean {
  return a.metamodel === b.metamodel && a.eClass === b.eClass && a.feature === b.feature && a.kind === b.kind;
}

/** Closing punctuation, possibly followed by closing quotes or brackets. */
const SENTENCE_END = /[.!?…]["'”’)\]]*$/;

/** The text as a sentence: a period is added unless it already ends with closing punctuation. */
export function asSentence(text: string): string {
  const trimmed = text.trim();
  return trimmed === '' || SENTENCE_END.test(trimmed) ? trimmed : `${trimmed}.`;
}
