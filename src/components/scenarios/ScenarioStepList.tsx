import React, { useEffect, useRef, useState } from 'react';
import type { ScenarioMetamodel } from '../../utils/scenarioMetamodels';
import { describeStep, moveItem, resolveStep } from '../../utils/scenarioSteps';
import type { DraftStep } from './useScenarios';
import { iconButtonStyle, mutedTextStyle, visuallyHiddenStyle } from './scenarioStyles';

interface ScenarioStepListProps {
  steps: DraftStep[];
  metamodels: ScenarioMetamodel[];
  readOnly: boolean;
  /** While a step form is open, steps can't be moved, edited or removed. */
  locked: boolean;
  onChange: (steps: DraftStep[]) => void;
  onEdit: (key: string) => void;
  onRemove: (key: string) => void;
  /** The form shown below a step that is being edited. */
  renderForm: (key: string) => React.ReactNode;
}

type FocusTarget = { key: string; control: 'handle' | 'up' | 'down' };

interface StepRowProps {
  item: DraftStep;
  index: number;
  count: number;
  metamodels: ScenarioMetamodel[];
  readOnly: boolean;
  locked: boolean;
  dragging: boolean;
  onMove: (to: number, control: FocusTarget['control']) => void;
  onHandleKeyDown: (event: React.KeyboardEvent) => void;
  onEdit: () => void;
  onRemove: () => void;
}

/** One step as text, with a warning if its metamodel, class or feature can't be found. */
const StepRow: React.FC<StepRowProps> = ({
  item, index, count, metamodels, readOnly, locked, dragging, onMove, onHandleKeyDown, onEdit, onRemove,
}) => {
  const resolved = resolveStep(item.step, metamodels);
  const inherited = resolved.feature && resolved.feature.declaringClass !== resolved.cls ? resolved.feature.declaringClass.name : null;
  const position = index + 1;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 10px',
        border: `1px solid ${resolved.problem ? 'var(--v-warning-border)' : 'var(--v-border)'}`,
        borderRadius: 8,
        background: resolved.problem ? 'var(--v-warning-bg)' : 'var(--v-surface)',
        opacity: dragging ? 0.5 : 1,
      }}
    >
      {!readOnly && (
        <button
          type="button"
          data-control="handle"
          disabled={locked}
          aria-label={`Move step ${position}. Drag, or press Alt+Arrow up or down.`}
          onKeyDown={onHandleKeyDown}
          style={{ ...iconButtonStyle, border: 'none', background: 'transparent', cursor: 'grab' }}
        >
          ⠿
        </button>
      )}
      <span style={{ width: 22, textAlign: 'right', fontSize: 12, fontWeight: 600, color: 'var(--v-text-muted)' }}>{position}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: 'var(--v-text)', overflowWrap: 'anywhere' }} title={[item.step.eClass, item.step.feature].filter(Boolean).join('\n')}>
          {resolved.problem && <span aria-hidden="true" style={{ color: 'var(--v-warning-text)', marginRight: 6 }}>⚠</span>}
          {describeStep(item.step, resolved)}
          {inherited && <span style={{ ...mutedTextStyle, fontSize: 12 }}> (from {inherited})</span>}
        </div>
        {resolved.problem && (
          <div style={{ fontSize: 12, color: 'var(--v-warning-text)', marginTop: 2 }}>
            {resolved.problem}. The step is kept as it is.
          </div>
        )}
      </div>
      {!readOnly && (
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button type="button" data-control="up" aria-label={`Move step ${position} up`} disabled={locked || index === 0} onClick={() => onMove(index - 1, 'up')} style={iconButtonStyle}>↑</button>
          <button type="button" data-control="down" aria-label={`Move step ${position} down`} disabled={locked || index === count - 1} onClick={() => onMove(index + 1, 'down')} style={iconButtonStyle}>↓</button>
          <button type="button" aria-label={`Edit step ${position}`} disabled={locked} onClick={onEdit} style={iconButtonStyle}>✎</button>
          <button type="button" aria-label={`Remove step ${position}`} disabled={locked} onClick={onRemove} style={{ ...iconButtonStyle, color: 'var(--v-danger-text)' }}>×</button>
        </div>
      )}
    </div>
  );
};

/**
 * The steps of a scenario in order. They are moved by dragging, with the arrow buttons, or with
 * Alt+Arrow up/down on the handle.
 */
export const ScenarioStepList: React.FC<ScenarioStepListProps> = ({
  steps, metamodels, readOnly, locked, onChange, onEdit, onRemove, renderForm,
}) => {
  const listRef = useRef<HTMLOListElement>(null);
  const focusRef = useRef<FocusTarget | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const editable = !readOnly && !locked;

  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    focusRef.current = null;
    const row = listRef.current?.querySelector(`[data-step-key="${target.key}"]`);
    const control = row?.querySelector<HTMLButtonElement>(`[data-control="${target.control}"]:not(:disabled)`)
      ?? row?.querySelector<HTMLButtonElement>('[data-control="handle"]');
    control?.focus();
  }, [steps]);

  const move = (from: number, to: number, control: FocusTarget['control']) => {
    if (!editable || to < 0 || to >= steps.length) return;
    focusRef.current = { key: steps[from].key, control };
    onChange(moveItem(steps, from, to));
    setAnnouncement(`Step moved from position ${from + 1} to ${to + 1} of ${steps.length}.`);
  };

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    move(index, event.key === 'ArrowUp' ? index - 1 : index + 1, 'handle');
  };

  if (steps.length === 0) {
    return <div style={{ ...mutedTextStyle, padding: '16px 0' }}>No steps yet.</div>;
  }

  return (
    <>
      <ol ref={listRef} aria-label="Steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.map((item, index) => (
          <li
            key={item.key}
            data-step-key={item.key}
            draggable={editable}
            onDragStart={event => {
              setDragIndex(index);
              event.dataTransfer?.setData('text/plain', item.key);
            }}
            onDragOver={event => { if (dragIndex !== null) event.preventDefault(); }}
            onDrop={event => {
              event.preventDefault();
              if (dragIndex !== null) move(dragIndex, index, 'handle');
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
          >
            <StepRow
              item={item}
              index={index}
              count={steps.length}
              metamodels={metamodels}
              readOnly={readOnly}
              locked={locked}
              dragging={dragIndex === index}
              onMove={(to, control) => move(index, to, control)}
              onHandleKeyDown={event => handleKeyDown(event, index)}
              onEdit={() => onEdit(item.key)}
              onRemove={() => onRemove(item.key)}
            />
            {renderForm(item.key)}
          </li>
        ))}
      </ol>
      <div aria-live="polite" style={visuallyHiddenStyle}>{announcement}</div>
    </>
  );
};
