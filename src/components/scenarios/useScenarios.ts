import { useCallback, useEffect, useRef, useState } from 'react';
import { apiService, type ScenarioResponse, type ScenarioStep } from '../../services/api';
import { extractApiErrorMessage } from '../../utils/apiErrorMessage';
import { sameSteps } from '../../utils/scenarioSteps';
import { sameForm, type StepFormValue } from '../../utils/scenarioStepForm';

/** A step of the draft; the key stays the same when the step moves or changes. */
export interface DraftStep {
  key: string;
  step: ScenarioStep;
}

export interface ScenarioDraft {
  scenarioId: number;
  name: string;
  steps: DraftStep[];
}

/** Target of the step form for a step that is not in the list yet. */
export const NEW_STEP = 'new';

export interface StepFormState {
  /** Key of the edited step, or {@link NEW_STEP}. */
  target: string;
  initial: StepFormValue;
  value: StepFormValue;
}

export type ScenarioRequestKind = 'save' | 'create' | 'delete';

export function draftIsDirty(draft: ScenarioDraft | null, saved: ScenarioResponse | undefined): boolean {
  if (!draft || !saved) return false;
  return draft.name !== saved.name || !sameSteps(draft.steps.map(item => item.step), saved.steps);
}

export function stepFormIsDirty(stepForm: StepFormState | null): boolean {
  return stepForm !== null && !sameForm(stepForm.value, stepForm.initial);
}

/**
 * The scenarios of a VSUM and the draft of the open one. Only one request that changes scenarios
 * runs at a time, and a response that arrives late only updates the scenario it belongs to: it
 * never replaces the draft or opens a scenario over the user's newer choice.
 */
export function useScenarios(vsumId: number | null, isOpen: boolean) {
  const [scenarios, setScenarios] = useState<ScenarioResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<ScenarioDraft | null>(null);
  const [stepForm, setStepForm] = useState<StepFormState | null>(null);
  const [running, setRunning] = useState<ScenarioRequestKind | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ scenarioId: number; message: string } | null>(null);

  // Responses of an earlier opening of the modal are ignored.
  const generationRef = useRef(0);
  const runningRef = useRef<ScenarioRequestKind | null>(null);
  const selectedIdRef = useRef<number | null>(null);
  const nextKeyRef = useRef(0);

  const newKey = useCallback(() => `step-${nextKeyRef.current++}`, []);

  const open = useCallback((scenario: ScenarioResponse | null) => {
    selectedIdRef.current = scenario?.id ?? null;
    setSelectedId(scenario?.id ?? null);
    setDraft(scenario && {
      scenarioId: scenario.id,
      name: scenario.name,
      steps: scenario.steps.map(step => ({ key: newKey(), step })),
    });
    setStepForm(null);
    setSaveError(null);
  }, [newKey]);

  const load = useCallback(async () => {
    if (vsumId === null) return;
    const generation = generationRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await apiService.getScenarios(vsumId);
      if (generation === generationRef.current) setScenarios(loaded ?? []);
    } catch (error) {
      if (generation === generationRef.current) {
        setLoadError(extractApiErrorMessage(error, 'The change scenarios could not be loaded.'));
      }
    } finally {
      if (generation === generationRef.current) setLoading(false);
    }
  }, [vsumId]);

  useEffect(() => {
    generationRef.current += 1;
    runningRef.current = null;
    setRunning(null);
    setActionError(null);
    setScenarios([]);
    open(null);
    if (isOpen) void load();
  }, [isOpen, load, open]);

  /** Runs one request at a time; returns undefined if another is running or the modal was reopened. */
  const run = useCallback(async <T,>(kind: ScenarioRequestKind, request: () => Promise<T>): Promise<{ result: T } | { error: unknown } | undefined> => {
    if (runningRef.current !== null || vsumId === null) return undefined;
    const generation = generationRef.current;
    runningRef.current = kind;
    setRunning(kind);
    try {
      const result = await request();
      return generation === generationRef.current ? { result } : undefined;
    } catch (error) {
      return generation === generationRef.current ? { error } : undefined;
    } finally {
      if (generation === generationRef.current) {
        runningRef.current = null;
        setRunning(null);
      }
    }
  }, [vsumId]);

  const replaceScenario = (saved: ScenarioResponse) =>
    setScenarios(list => list.map(scenario => (scenario.id === saved.id ? saved : scenario)));

  const save = useCallback(async () => {
    if (!draft || vsumId === null) return;
    const { scenarioId, name } = draft;
    const steps = draft.steps.map(item => item.step);
    setSaveError(null);
    const outcome = await run('save', () => apiService.updateScenario(vsumId, scenarioId, { name, steps }));
    if (!outcome) return;
    if ('error' in outcome) {
      setSaveError({ scenarioId, message: extractApiErrorMessage(outcome.error, 'The scenario could not be saved.') });
      return;
    }
    replaceScenario(outcome.result);
  }, [draft, run, vsumId]);

  /** Creates a scenario and opens it, unless the user opened another one in the meantime. */
  const create = useCallback(async (name: string): Promise<boolean> => {
    if (vsumId === null) return false;
    setActionError(null);
    const outcome = await run('create', () => apiService.createScenario(vsumId, { name, steps: [] }));
    if (!outcome) return false;
    if ('error' in outcome) {
      setActionError(extractApiErrorMessage(outcome.error, 'The scenario could not be created.'));
      return false;
    }
    const created = outcome.result;
    setScenarios(list => [...list, created]);
    if (selectedIdRef.current === null) open(created);
    return true;
  }, [open, run, vsumId]);

  const remove = useCallback(async (scenario: ScenarioResponse) => {
    if (vsumId === null) return;
    setActionError(null);
    const outcome = await run('delete', () => apiService.deleteScenario(vsumId, scenario.id));
    if (!outcome) return;
    if ('error' in outcome) {
      setActionError(extractApiErrorMessage(outcome.error, `The scenario '${scenario.name}' could not be deleted.`));
      return;
    }
    setScenarios(list => list.filter(item => item.id !== scenario.id));
    if (selectedIdRef.current === scenario.id) open(null);
  }, [open, run, vsumId]);

  const setName = useCallback((name: string) => {
    setDraft(current => current && { ...current, name });
  }, []);

  const setSteps = useCallback((update: (steps: DraftStep[]) => DraftStep[]) => {
    setDraft(current => current && { ...current, steps: update(current.steps) });
  }, []);

  const removeStep = useCallback((key: string) => {
    setSteps(steps => steps.filter(item => item.key !== key));
    setStepForm(current => (current?.target === key ? null : current));
  }, [setSteps]);

  const applyStepForm = useCallback((target: string, step: ScenarioStep) => {
    setSteps(steps => (target === NEW_STEP
      ? [...steps, { key: newKey(), step }]
      : steps.map(item => (item.key === target ? { ...item, step } : item))));
    setStepForm(null);
  }, [newKey, setSteps]);

  const selected = scenarios.find(scenario => scenario.id === selectedId);

  return {
    scenarios,
    loading,
    loadError,
    reload: load,
    selected,
    draft,
    stepForm,
    setStepForm,
    running,
    actionError,
    dismissActionError: () => setActionError(null),
    saveError: saveError && saveError.scenarioId === selectedId ? saveError.message : null,
    unsaved: draftIsDirty(draft, selected) || stepFormIsDirty(stepForm),
    open,
    save,
    create,
    remove,
    setName,
    setSteps,
    removeStep,
    applyStepForm,
  };
}

export type ScenariosState = ReturnType<typeof useScenarios>;
