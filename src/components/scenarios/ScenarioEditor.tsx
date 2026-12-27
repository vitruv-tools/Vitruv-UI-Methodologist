import React from 'react';
import type { ScenarioMetamodel } from '../../utils/scenarioMetamodels';
import { asSentence, MAX_SCENARIO_NAME_LENGTH, scenarioNameProblem } from '../../utils/scenarioSteps';
import { EMPTY_STEP_FORM, formFromStep } from '../../utils/scenarioStepForm';
import { ActionButton } from '../ui/ActionButton';
import { ScenarioStepForm } from './ScenarioStepForm';
import { ScenarioStepList } from './ScenarioStepList';
import { errorBoxStyle, fieldStyle, mutedTextStyle } from './scenarioStyles';
import { NEW_STEP, stepFormIsDirty, type ScenariosState } from './useScenarios';

interface ScenarioEditorProps {
  state: ScenariosState;
  metamodels: ScenarioMetamodel[];
  readOnly: boolean;
}

/** Why Save is not possible right now, or null if it is. */
function saveBlocker(state: ScenariosState, nameProblem: string | null): string | null {
  if (stepFormIsDirty(state.stepForm)) return 'Apply or cancel the open step first.';
  if (nameProblem) return 'Fix the name first.';
  if (state.running !== null) return 'Wait until the current request is done.';
  return null;
}

/** The name and steps of the open scenario, with an explicit Save. */
export const ScenarioEditor: React.FC<ScenarioEditorProps> = ({ state, metamodels, readOnly }) => {
  const { draft, stepForm, selected } = state;
  if (!draft || !selected) return null;

  const nameProblem = scenarioNameProblem(draft.name);
  const blocker = saveBlocker(state, nameProblem);
  const stepsOf = (key: string) => draft.steps.find(item => item.key === key)?.step;

  const renderForm = (target: string) => {
    if (stepForm?.target !== target) return null;
    return (
      <ScenarioStepForm
        value={stepForm.value}
        original={target === NEW_STEP ? undefined : stepsOf(target)}
        metamodels={metamodels}
        onChange={value => state.setStepForm({ ...stepForm, value })}
        onApply={step => state.applyStepForm(target, step)}
        onCancel={() => state.setStepForm(null)}
      />
    );
  };

  const openForm = (target: string) => {
    const step = target === NEW_STEP ? undefined : stepsOf(target);
    const initial = step ? formFromStep(step) : EMPTY_STEP_FORM;
    state.setStepForm({ target, initial, value: initial });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--v-chrome-divider)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {readOnly ? (
          <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--v-text)' }}>{draft.name}</h4>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, fontSize: 12, fontWeight: 700, color: 'var(--v-text-secondary)' }}>
              <span>Name</span>
              <input
                value={draft.name}
                onChange={e => state.setName(e.target.value)}
                aria-invalid={nameProblem !== null}
                aria-describedby={nameProblem ? 'scenario-name-problem' : undefined}
                style={{ ...fieldStyle, flex: 1, fontSize: 14 }}
              />
            </label>
            {state.unsaved && (
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--v-warning-text)', background: 'var(--v-warning-bg)', border: '1px solid var(--v-warning-border)', borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' }}>
                Unsaved changes
              </span>
            )}
          </div>
        )}
        {!readOnly && nameProblem && (
          <div id="scenario-name-problem" style={{ fontSize: 12, color: 'var(--v-danger-text)' }}>{nameProblem}</div>
        )}
        {!readOnly && !nameProblem && draft.name.length > MAX_SCENARIO_NAME_LENGTH - 20 && (
          <div style={{ ...mutedTextStyle, fontSize: 12 }}>{draft.name.length} / {MAX_SCENARIO_NAME_LENGTH} characters</div>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
        {state.saveError && (
          <div role="alert" style={{ ...errorBoxStyle, marginBottom: 10 }}>
            <span style={{ flex: 1 }}>Not saved: {asSentence(state.saveError)} Your changes are still here.</span>
          </div>
        )}
        <ScenarioStepList
          steps={draft.steps}
          metamodels={metamodels}
          readOnly={readOnly}
          locked={stepForm !== null}
          onChange={steps => state.setSteps(() => steps)}
          onEdit={openForm}
          onRemove={state.removeStep}
          renderForm={renderForm}
        />
        {renderForm(NEW_STEP)}
        {!readOnly && metamodels.length === 0 && (
          <div style={{ ...mutedTextStyle, fontSize: 12, marginTop: 10 }}>
            Add a metamodel to the project to describe steps.
          </div>
        )}
      </div>

      {!readOnly && (
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--v-chrome-divider)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <ActionButton variant="secondary" size="sm" disabled={stepForm !== null || metamodels.length === 0} onClick={() => openForm(NEW_STEP)}>
            + Step
          </ActionButton>
          <span style={{ flex: 1 }} />
          {blocker && state.unsaved && (
            <span id="scenario-save-blocker" style={{ fontSize: 12, color: 'var(--v-text-muted)' }}>{blocker}</span>
          )}
          <ActionButton
            variant="primary"
            size="sm"
            disabled={!state.unsaved || blocker !== null}
            aria-describedby={blocker && state.unsaved ? 'scenario-save-blocker' : undefined}
            onClick={() => { void state.save(); }}
          >
            {state.running === 'save' ? 'Saving…' : 'Save'}
          </ActionButton>
        </div>
      )}
    </div>
  );
};
