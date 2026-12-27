import type { ScenarioStep } from '../../services/api';
import { readScenarioMetamodels } from '../../utils/scenarioMetamodels';
import {
  changeClass,
  changeKind,
  changeMetamodel,
  classOptions,
  EMPTY_STEP_FORM,
  featureOptions,
  formFromStep,
  kindOptions,
  metamodelOptions,
  stepFromForm,
} from '../../utils/scenarioStepForm';
import { FAMILIES_SOURCE, PERSONS_SOURCE } from '../../testSupport/scenarios/ecoreFixtures';

const metamodels = readScenarioMetamodels([PERSONS_SOURCE, FAMILIES_SOURCE]);
const PERSON = 'http://persons#Person';

describe('step form choices', () => {
  it('offers only the metamodels of the project and the classes with their subpackages', () => {
    expect(metamodelOptions(EMPTY_STEP_FORM, metamodels).map(o => o.label)).toEqual(['Persons', 'Families']);
    const form = changeMetamodel(EMPTY_STEP_FORM, 'http://persons');
    expect(classOptions(form, metamodels).map(o => o.label)).toEqual([
      'contact.Address', 'NamedElement', 'Person', 'PersonRegister',
    ]);
  });

  it('marks inherited features with the class that declares them', () => {
    const form = { metamodel: 'http://persons', eClass: PERSON, kind: 'ATTRIBUTE_REPLACED' as const, feature: '' };
    expect(featureOptions(form, metamodels)).toEqual([
      { value: 'http://persons#Person.note', label: 'note' },
      { value: 'http://persons#NamedElement.name', label: 'name (from NamedElement)' },
    ]);
  });

  it('keeps values that are not in the project as marked options', () => {
    const form = formFromStep({
      metamodel: 'http://gone', eClass: 'http://gone#Thing', feature: 'http://gone#Thing.size', kind: 'ATTRIBUTE_REPLACED',
    });
    expect(metamodelOptions(form, metamodels).at(-1)).toEqual({ value: 'http://gone', label: 'gone (not in this project)', missing: true });
    expect(classOptions(form, metamodels)).toEqual([{ value: 'http://gone#Thing', label: 'Thing (not found)', missing: true }]);
    expect(kindOptions(form, metamodels).at(-1)).toMatchObject({ value: 'ATTRIBUTE_REPLACED', missing: true });
    expect(featureOptions(form, metamodels)).toEqual([
      { value: 'http://gone#Thing.size', label: 'Thing.size (not found or doesn\'t fit)', missing: true },
    ]);
  });

  it('resets what no longer fits when an earlier choice changes', () => {
    const form = { metamodel: 'http://persons', eClass: PERSON, kind: 'REPLACED_AT' as const, feature: 'http://persons#Person.spouse' };
    expect(changeMetamodel(form, 'http://families')).toEqual({ ...EMPTY_STEP_FORM, metamodel: 'http://families' });
    // NamedElement has no single-valued reference, so the kind goes too.
    expect(changeClass(form, 'http://persons#NamedElement', metamodels)).toMatchObject({ kind: '', feature: '' });
    expect(changeClass({ ...form, kind: 'CREATED', feature: '' }, 'http://persons#NamedElement', metamodels)).toMatchObject({ kind: 'CREATED' });
    expect(changeKind(form, 'INSERTED_IN', metamodels).feature).toBe('');
    const many = { ...form, kind: 'ATTRIBUTE_INSERTED' as const, feature: 'http://persons#Person.nicknames' };
    expect(changeKind(many, 'ATTRIBUTE_REMOVED', metamodels).feature).toBe('http://persons#Person.nicknames');
  });
});

describe('stepFromForm', () => {
  it('needs a feature exactly for the feature kinds', () => {
    const form = { metamodel: 'http://persons', eClass: PERSON, kind: 'ATTRIBUTE_REPLACED' as const, feature: '' };
    expect(stepFromForm(form)).toBeNull();
    expect(stepFromForm({ ...form, feature: 'http://persons#NamedElement.name' })).toEqual({
      metamodel: 'http://persons', eClass: PERSON, feature: 'http://persons#NamedElement.name', kind: 'ATTRIBUTE_REPLACED',
    });
    expect(stepFromForm({ ...form, kind: 'CREATED', feature: 'left over' })?.feature).toBeNull();
  });

  it('gives back the original step when nothing changed', () => {
    const original: ScenarioStep = { metamodel: 'http://gone', eClass: 'http://gone#Thing', feature: null, kind: 'DELETED' };
    expect(stepFromForm(formFromStep(original), original)).toBe(original);
  });
});
