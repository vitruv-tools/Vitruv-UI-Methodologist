import React from 'react';
import type { ChangeKind, ScenarioStep } from '../../services/api';
import type { ScenarioMetamodel } from '../../utils/scenarioMetamodels';
import { isFeatureKind } from '../../utils/scenarioSteps';
import {
  changeClass,
  changeKind,
  changeMetamodel,
  classOptions,
  featureOptions,
  kindOptions,
  metamodelOptions,
  stepFromForm,
  type StepFormOption,
  type StepFormValue,
} from '../../utils/scenarioStepForm';
import { ActionButton } from '../ui/ActionButton';
import { fieldLabelStyle, fieldStyle } from './scenarioStyles';

interface ScenarioStepFormProps {
  value: StepFormValue;
  /** The step being edited; an unchanged form keeps it as it is. */
  original?: ScenarioStep;
  metamodels: ScenarioMetamodel[];
  onChange: (value: StepFormValue) => void;
  onApply: (step: ScenarioStep) => void;
  onCancel: () => void;
}

interface SelectProps {
  label: string;
  value: string;
  placeholder: string;
  options: StepFormOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** Each select is as wide as its longest option and moves to the next row if it doesn't fit. */
const Select: React.FC<SelectProps> = ({ label, value, placeholder, options, disabled, onChange }) => (
  <label style={{ ...fieldLabelStyle, flex: '1 1 auto', minWidth: 160, maxWidth: '100%' }}>
    {label}
    <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)} style={{ ...fieldStyle, width: '100%' }}>
      <option value="">{placeholder}</option>
      {options.map(option => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  </label>
);

/** Chooses metamodel, class, kind and, for the feature kinds, the feature of a step. */
export const ScenarioStepForm: React.FC<ScenarioStepFormProps> = ({
  value, original, metamodels, onChange, onApply, onCancel,
}) => {
  const step = stepFromForm(value, original);
  const needsFeature = value.kind !== '' && isFeatureKind(value.kind);
  const features = featureOptions(value, metamodels);

  return (
    <fieldset
      aria-label={original ? 'Edit step' : 'New step'}
      style={{ border: '1px solid var(--v-border)', borderRadius: 10, padding: 12, margin: '6px 0', background: 'var(--v-surface-muted)', display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Select
          label="Metamodel"
          value={value.metamodel}
          placeholder="Choose a metamodel"
          options={metamodelOptions(value, metamodels)}
          onChange={next => onChange(changeMetamodel(value, next))}
        />
        <Select
          label="Class"
          value={value.eClass}
          placeholder="Choose a class"
          options={classOptions(value, metamodels)}
          disabled={!value.metamodel}
          onChange={next => onChange(changeClass(value, next, metamodels))}
        />
        <Select
          label="Kind of change"
          value={value.kind}
          placeholder="Choose a kind"
          options={kindOptions(value, metamodels)}
          disabled={!value.eClass}
          onChange={next => onChange(next ? changeKind(value, next as ChangeKind, metamodels) : { ...value, kind: '', feature: '' })}
        />
        {needsFeature && (
          <Select
            label="Feature"
            value={value.feature}
            placeholder={features.length === 0 ? 'No fitting feature' : 'Choose a feature'}
            options={features}
            onChange={next => onChange({ ...value, feature: next })}
          />
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <ActionButton variant="secondary" size="sm" onClick={onCancel}>Cancel</ActionButton>
        <ActionButton variant="primary" size="sm" disabled={!step} onClick={() => step && onApply(step)}>
          {original ? 'Apply' : 'Add step'}
        </ActionButton>
      </div>
    </fieldset>
  );
};
