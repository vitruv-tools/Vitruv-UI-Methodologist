import React, { useEffect, useRef, useState } from 'react';
import type { ScenarioResponse } from '../../services/api';
import { scenarioNameProblem } from '../../utils/scenarioSteps';
import { ActionButton } from '../ui/ActionButton';
import { fieldStyle, iconButtonStyle, mutedTextStyle } from './scenarioStyles';

interface ScenarioListProps {
  scenarios: ScenarioResponse[];
  selectedId: number | null;
  readOnly: boolean;
  /** A request is running; New and Delete wait for it. */
  busy: boolean;
  /** The name field for a new scenario is shown. */
  naming: boolean;
  onStartNew: () => void;
  onCancelNew: () => void;
  onCreate: (name: string) => Promise<boolean>;
  onOpen: (scenario: ScenarioResponse) => void;
  onDelete: (scenario: ScenarioResponse) => void;
}

const NewScenarioField: React.FC<{ busy: boolean; onCreate: (name: string) => Promise<boolean>; onCancel: () => void }> = ({ busy, onCreate, onCancel }) => {
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const problem = scenarioNameProblem(name);
  const submit = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (problem || busy) return;
    await onCreate(name);
  };
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px' }}>
      <input
        aria-label="Name of the new scenario"
        placeholder="Scenario name"
        ref={inputRef}
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
        aria-invalid={touched && problem !== null}
        style={fieldStyle}
      />
      {touched && problem && <div style={{ fontSize: 12, color: 'var(--v-danger-text)' }}>{problem}</div>}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <ActionButton type="button" variant="secondary" size="sm" onClick={onCancel}>Cancel</ActionButton>
        <ActionButton type="submit" variant="primary" size="sm" disabled={busy}>{busy ? 'Creating…' : 'Create'}</ActionButton>
      </div>
    </form>
  );
};

/** The scenarios of the project; one of them is open in the editor. */
export const ScenarioList: React.FC<ScenarioListProps> = ({
  scenarios, selectedId, readOnly, busy, naming, onStartNew, onCancelNew, onCreate, onOpen, onDelete,
}) => (
  <div style={{ width: 280, flexShrink: 0, borderRight: '1px solid var(--v-chrome-divider)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', borderBottom: '1px solid var(--v-chrome-divider)' }}>
      <span style={{ flex: 1, fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--v-text-muted)' }}>Scenarios</span>
      {!readOnly && (
        <ActionButton variant="primary" size="sm" disabled={busy || naming} onClick={onStartNew}>+ New</ActionButton>
      )}
    </div>
    {naming && <NewScenarioField busy={busy} onCreate={onCreate} onCancel={onCancelNew} />}
    <ul aria-label="Change scenarios" style={{ listStyle: 'none', margin: 0, padding: 6, overflowY: 'auto', flex: 1 }}>
      {scenarios.map(scenario => {
        const selected = scenario.id === selectedId;
        return (
          <li key={scenario.id} style={{ display: 'flex', alignItems: 'center', gap: 4, borderRadius: 8, background: selected ? 'var(--v-uml-primary-soft)' : 'transparent' }}>
            <button
              type="button"
              aria-current={selected ? 'true' : undefined}
              onClick={() => onOpen(scenario)}
              style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent', padding: '8px 10px', cursor: 'pointer', color: 'var(--v-text)', fontSize: 13, fontWeight: selected ? 600 : 400 }}
            >
              <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{scenario.name}</span>
              <span style={{ ...mutedTextStyle, fontSize: 11.5 }}>
                {scenario.steps.length === 1 ? '1 step' : `${scenario.steps.length} steps`}
              </span>
            </button>
            {!readOnly && (
              <button
                type="button"
                aria-label={`Delete scenario ${scenario.name}`}
                disabled={busy}
                onClick={() => onDelete(scenario)}
                style={{ ...iconButtonStyle, marginRight: 6, color: 'var(--v-danger-text)' }}
              >
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  </div>
);
