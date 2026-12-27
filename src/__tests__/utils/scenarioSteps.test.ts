import type { ScenarioStep } from '../../services/api';
import { findClass, findMetamodel, readScenarioMetamodels } from '../../utils/scenarioMetamodels';
import {
  describeStep,
  featuresForKind,
  kindsForClass,
  moveItem,
  resolveStep,
  asSentence,
  sameSteps,
  scenarioNameProblem,
} from '../../utils/scenarioSteps';
import { FAMILIES_SOURCE, PERSONS_SOURCE, SHAPES_SOURCE } from '../../testSupport/scenarios/ecoreFixtures';

const metamodels = readScenarioMetamodels([PERSONS_SOURCE, FAMILIES_SOURCE, SHAPES_SOURCE]);
const person = findClass(findMetamodel(metamodels, 'http://persons'), 'http://persons#Person')!;
const top = findClass(findMetamodel(metamodels, 'http://shapes'), 'http://shapes#Top')!;

const names = (list: { name: string }[]) => list.map(item => item.name);

describe('featuresForKind', () => {
  it('offers only the features that fit the kind, inherited ones included', () => {
    expect(names(featuresForKind(person, 'ATTRIBUTE_REPLACED', metamodels))).toEqual(['note', 'name']);
    expect(names(featuresForKind(person, 'ATTRIBUTE_INSERTED', metamodels))).toEqual(['nicknames', 'titles']);
    expect(names(featuresForKind(person, 'ATTRIBUTE_REMOVED', metamodels))).toEqual(['nicknames', 'titles']);
    expect(names(featuresForKind(person, 'REPLACED_AT', metamodels))).toEqual(['spouse']);
    expect(names(featuresForKind(person, 'INSERTED_IN', metamodels))).toEqual(['addresses']);
    expect(names(featuresForKind(person, 'REMOVED_FROM', metamodels))).toEqual(['addresses']);
  });

  it('offers no features for the element kinds', () => {
    expect(featuresForKind(person, 'CREATED', metamodels)).toEqual([]);
  });
});

describe('kindsForClass', () => {
  it('offers the element kinds and only the feature kinds with a fitting feature', () => {
    expect(kindsForClass(top, metamodels)).toEqual([
      'CREATED', 'DELETED', 'INSERTED_AS_ROOT', 'REMOVED_AS_ROOT', 'ATTRIBUTE_REPLACED',
    ]);
    expect(kindsForClass(person, metamodels)).toHaveLength(10);
  });
});

describe('resolveStep and describeStep', () => {
  const step = (overrides: Partial<ScenarioStep>): ScenarioStep => ({
    metamodel: 'http://persons', eClass: 'http://persons#Person', feature: null, kind: 'CREATED', ...overrides,
  });

  it('describes known steps readably', () => {
    const cases: [Partial<ScenarioStep>, string][] = [
      [{}, 'Persons: create Person'],
      [{ kind: 'DELETED' }, 'Persons: delete Person'],
      [{ kind: 'INSERTED_AS_ROOT' }, 'Persons: insert Person as root'],
      [{ kind: 'REMOVED_AS_ROOT' }, 'Persons: remove Person as root'],
      [{ kind: 'ATTRIBUTE_REPLACED', feature: 'http://persons#NamedElement.name' }, 'Persons: replace Person.name'],
      [{ kind: 'ATTRIBUTE_INSERTED', feature: 'http://persons#Person.nicknames' }, 'Persons: insert into Person.nicknames'],
      [{ kind: 'REMOVED_FROM', feature: 'http://persons#Person.addresses' }, 'Persons: remove from Person.addresses'],
    ];
    for (const [overrides, text] of cases) {
      const value = step(overrides);
      const resolved = resolveStep(value, metamodels);
      expect(resolved.problem).toBeNull();
      expect(describeStep(value, resolved)).toBe(text);
    }
  });

  it('resolves an inherited feature to the class that declares it', () => {
    const resolved = resolveStep(step({ kind: 'ATTRIBUTE_REPLACED', feature: 'http://persons#NamedElement.name' }), metamodels);
    expect(resolved.feature?.declaringClass.name).toBe('NamedElement');
  });

  it('names what is missing and still describes the step from its ids', () => {
    const unknownMetamodel = step({ metamodel: 'http://gone/model', eClass: 'http://gone/model#Thing' });
    expect(resolveStep(unknownMetamodel, metamodels).problem).toBe('metamodel not in this project');
    expect(describeStep(unknownMetamodel, resolveStep(unknownMetamodel, metamodels))).toBe('model: create Thing');

    const unknownClass = step({ eClass: 'http://persons#Ghost' });
    expect(resolveStep(unknownClass, metamodels).problem).toBe('class not found in the metamodel');
    expect(describeStep(unknownClass, resolveStep(unknownClass, metamodels))).toBe('Persons: create Ghost');

    const unknownFeature = step({ kind: 'ATTRIBUTE_REPLACED', feature: 'http://persons#Person.age' });
    expect(resolveStep(unknownFeature, metamodels).problem).toBe('feature not found in the class or its supertypes');
    expect(describeStep(unknownFeature, resolveStep(unknownFeature, metamodels))).toBe('Persons: replace Person.age');
  });
});

describe('moveItem', () => {
  it('moves an item up and down', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
  });

  it('keeps the order for moves out of range', () => {
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
  });
});

describe('scenarioNameProblem', () => {
  it('rejects blank names and names over 255 characters', () => {
    expect(scenarioNameProblem('')).toBe('Enter a name.');
    expect(scenarioNameProblem('   ')).toBe('Enter a name.');
    expect(scenarioNameProblem('x'.repeat(255))).toBeNull();
    expect(scenarioNameProblem('x'.repeat(256))).toMatch(/at most 255 characters \(now 256\)/);
  });
});

describe('sameSteps', () => {
  it('compares steps by value and order', () => {
    const a: ScenarioStep = { metamodel: 'm', eClass: 'm#A', feature: null, kind: 'CREATED' };
    const b: ScenarioStep = { ...a, kind: 'DELETED' };
    expect(sameSteps([a, b], [{ ...a }, { ...b }])).toBe(true);
    expect(sameSteps([a, b], [b, a])).toBe(false);
    expect(sameSteps([a], [a, b])).toBe(false);
  });
});

describe('asSentence', () => {
  it('adds a period only without closing punctuation', () => {
    expect(asSentence('Server error')).toBe('Server error.');
    expect(asSentence('  Server error  ')).toBe('Server error.');
    expect(asSentence('Saved.')).toBe('Saved.');
    expect(asSentence('Really?')).toBe('Really?');
    expect(asSentence('Stop!')).toBe('Stop!');
    expect(asSentence('Wait…')).toBe('Wait…');
    expect(asSentence('Name "x" is taken."')).toBe('Name "x" is taken."');
    expect(asSentence('(see the log.)')).toBe('(see the log.)');
    expect(asSentence('')).toBe('');
  });
});
