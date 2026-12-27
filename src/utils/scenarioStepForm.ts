/**
 * The values and choices of the step form of the change scenario editor (#810). The form holds the
 * raw ids, so a value that is not in the project's metamodels stays as it is until it is changed.
 */
import type { ChangeKind, ScenarioStep } from '../services/api';
import { deriveModelAlias, extractElementFromEObjectId } from './EcoreIdentifiers';
import { findClass, findMetamodel, qualifiedClassName, type ScenarioMetamodel } from './scenarioMetamodels';
import { featuresForKind, isFeatureKind, KIND_LABELS, kindsForClass, ALL_KINDS, ELEMENT_KINDS, sameStep } from './scenarioSteps';

export interface StepFormValue {
  metamodel: string;
  eClass: string;
  kind: ChangeKind | '';
  feature: string;
}

export interface StepFormOption {
  value: string;
  label: string;
  /** The current value, which is not offered for the other choices of the form. */
  missing?: boolean;
}

export const EMPTY_STEP_FORM: StepFormValue = { metamodel: '', eClass: '', kind: '', feature: '' };

export function formFromStep(step: ScenarioStep): StepFormValue {
  return { metamodel: step.metamodel, eClass: step.eClass, kind: step.kind, feature: step.feature ?? '' };
}

export function sameForm(a: StepFormValue, b: StepFormValue): boolean {
  return a.metamodel === b.metamodel && a.eClass === b.eClass && a.kind === b.kind && a.feature === b.feature;
}

/** Adds the current value if it is not among the options, so it is never dropped silently. */
function withCurrent(options: StepFormOption[], current: string, label: string): StepFormOption[] {
  if (!current || options.some(option => option.value === current)) return options;
  return [...options, { value: current, label, missing: true }];
}

export function metamodelOptions(form: StepFormValue, metamodels: ScenarioMetamodel[]): StepFormOption[] {
  const options = metamodels.map(metamodel => ({ value: metamodel.nsUri, label: metamodel.label }));
  return withCurrent(options, form.metamodel, `${deriveModelAlias(form.metamodel)} (not in this project)`);
}

export function classOptions(form: StepFormValue, metamodels: ScenarioMetamodel[]): StepFormOption[] {
  const metamodel = findMetamodel(metamodels, form.metamodel);
  const options = (metamodel?.classes ?? [])
    .filter((cls, index, classes) => classes.findIndex(other => other.id === cls.id) === index)
    .map(cls => ({ value: cls.id, label: qualifiedClassName(cls) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return withCurrent(options, form.eClass, `${extractElementFromEObjectId(form.eClass)} (not found)`);
}

function offeredKinds(form: StepFormValue, metamodels: ScenarioMetamodel[]): ChangeKind[] {
  const cls = findClass(findMetamodel(metamodels, form.metamodel), form.eClass);
  return cls ? kindsForClass(cls, metamodels) : ELEMENT_KINDS;
}

export function kindOptions(form: StepFormValue, metamodels: ScenarioMetamodel[]): StepFormOption[] {
  const offered = offeredKinds(form, metamodels);
  const options = ALL_KINDS.filter(kind => offered.includes(kind)).map(kind => ({ value: kind, label: KIND_LABELS[kind] }));
  return withCurrent(options, form.kind, form.kind ? `${KIND_LABELS[form.kind]} (no fitting feature)` : '');
}

export function featureOptions(form: StepFormValue, metamodels: ScenarioMetamodel[]): StepFormOption[] {
  if (!form.kind || !isFeatureKind(form.kind)) return [];
  const cls = findClass(findMetamodel(metamodels, form.metamodel), form.eClass);
  const options = (cls ? featuresForKind(cls, form.kind, metamodels) : []).map(feature => ({
    value: feature.id,
    label: feature.declaringClass === cls ? feature.name : `${feature.name} (from ${feature.declaringClass.name})`,
  }));
  return withCurrent(options, form.feature, `${extractElementFromEObjectId(form.feature)} (not found or doesn't fit)`);
}

export function changeMetamodel(_form: StepFormValue, metamodel: string): StepFormValue {
  return { ...EMPTY_STEP_FORM, metamodel };
}

/** A new class keeps the kind if the class offers it; the feature is chosen again. */
export function changeClass(form: StepFormValue, eClass: string, metamodels: ScenarioMetamodel[]): StepFormValue {
  const next = { ...form, eClass, feature: '' };
  const keepKind = next.kind !== '' && offeredKinds(next, metamodels).includes(next.kind);
  return keepKind ? next : { ...next, kind: '' };
}

/** A new kind keeps the feature if it fits the kind too. */
export function changeKind(form: StepFormValue, kind: ChangeKind, metamodels: ScenarioMetamodel[]): StepFormValue {
  const next = { ...form, kind };
  const keepFeature = featureOptions(next, metamodels).some(option => option.value === form.feature && !option.missing);
  return keepFeature ? next : { ...next, feature: '' };
}

/**
 * The step the form describes, or null while it is incomplete. An unchanged form gives back the
 * original step itself.
 */
export function stepFromForm(form: StepFormValue, original?: ScenarioStep): ScenarioStep | null {
  if (!form.metamodel || !form.eClass || !form.kind) return null;
  const needsFeature = isFeatureKind(form.kind);
  if (needsFeature && !form.feature) return null;
  const step: ScenarioStep = {
    metamodel: form.metamodel,
    eClass: form.eClass,
    feature: needsFeature ? form.feature : null,
    kind: form.kind,
  };
  return original && sameStep(original, step) ? original : step;
}
