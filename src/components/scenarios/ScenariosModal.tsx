import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Node } from 'reactflow';
import type { ScenarioResponse } from '../../services/api';
import { metamodelSourcesFromNodes, readScenarioMetamodels } from '../../utils/scenarioMetamodels';
import { ActionButton } from '../ui/ActionButton';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { largeModalPanelStyle, modalCloseButtonStyle, modalPanelHeaderStyle } from '../ui/sharedStyles';
import { MODAL_Z_INDEX, modalBackdropStyle, modalDialogShellStyle, useModalBodyLock } from '../ui/modalUtils';
import { ScenarioEditor } from './ScenarioEditor';
import { ScenarioList } from './ScenarioList';
import { errorBoxStyle, mutedTextStyle } from './scenarioStyles';
import { useScenarios } from './useScenarios';
import { useEditorKeyboard } from './useEditorKeyboard';

interface ScenariosModalProps {
  isOpen: boolean;
  vsumId: number | null;
  /** The canvas nodes; the meta model boxes among them are the project's metamodels. */
  canvasNodes: Node[];
  /** Viewers can open and read scenarios but not change them. */
  readOnly?: boolean;
  onClose: () => void;
}

const EmptyState: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <div style={{ margin: 'auto', textAlign: 'center', padding: '48px 24px', color: 'var(--v-text-secondary)' }}>
    <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--v-text)' }}>{title}</div>
    <p style={{ fontSize: 13, maxWidth: 440, margin: '8px auto 0' }}>{text}</p>
  </div>
);

/** Create, change and delete the change scenarios of a project (#810). */
export const ScenariosModal: React.FC<ScenariosModalProps> = ({ isOpen, vsumId, canvasNodes, readOnly = false, onClose }) => {
  const state = useScenarios(vsumId, isOpen);
  const metamodels = useMemo(() => readScenarioMetamodels(metamodelSourcesFromNodes(canvasNodes)), [canvasNodes]);
  const [naming, setNaming] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScenarioResponse | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalBodyLock(isOpen);

  useEffect(() => {
    if (!isOpen) setNaming(false);
  }, [isOpen]);

  /** Runs `action` at once, or after the user agreed to discard unsaved changes. */
  const guard = (action: () => void) => {
    if (state.unsaved) setPendingDiscard(() => action);
    else action();
  };
  const requestClose = () => guard(onClose);
  const dialogOpen = pendingDiscard !== null || deleteTarget !== null;

  /** Escape closes an open confirmation dialog, or else the editor (after asking if needed). */
  const handleEscape = () => {
    if (pendingDiscard) setPendingDiscard(null);
    else if (deleteTarget) setDeleteTarget(null);
    else requestClose();
  };

  useEditorKeyboard({
    isOpen: isOpen && vsumId !== null,
    dialogRef,
    focusRef: panelRef,
    confirmOpen: dialogOpen,
    onEscape: handleEscape,
  });

  if (!isOpen || vsumId === null) return null;

  const startNew = () => guard(() => {
    state.open(null);
    setNaming(true);
  });

  const create = async (name: string) => {
    const created = await state.create(name);
    if (created) setNaming(false);
    return created;
  };

  const openScenario = (scenario: ScenarioResponse) => {
    if (scenario.id === state.selected?.id) return;
    guard(() => {
      setNaming(false);
      state.open(scenario);
    });
  };

  const confirmDelete = () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (target) void state.remove(target);
  };

  const renderBody = () => {
    if (state.loading && state.scenarios.length === 0) {
      return <output style={{ ...mutedTextStyle, padding: 20, display: 'block' }}>Loading change scenarios…</output>;
    }
    if (state.loadError) {
      return (
        <div style={{ padding: 20 }}>
          <div role="alert" style={errorBoxStyle}>
            <span style={{ flex: 1 }}>{state.loadError}</span>
            <ActionButton variant="secondary" size="sm" onClick={() => { void state.reload(); }}>Retry</ActionButton>
          </div>
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <ScenarioList
          scenarios={state.scenarios}
          selectedId={state.selected?.id ?? null}
          readOnly={readOnly}
          busy={state.running !== null}
          naming={naming}
          onStartNew={startNew}
          onCancelNew={() => setNaming(false)}
          onCreate={create}
          onOpen={openScenario}
          onDelete={setDeleteTarget}
        />
        {state.selected ? (
          <ScenarioEditor state={state} metamodels={metamodels} readOnly={readOnly} />
        ) : (
          <EmptyState
            title={state.scenarios.length === 0 ? 'No change scenarios yet' : 'No scenario open'}
            text={state.scenarios.length === 0 && !readOnly
              ? 'A change scenario is a named sequence of changes to the metamodels of this project. Create one with + New.'
              : 'Choose a scenario on the left to see its steps.'}
          />
        )}
      </div>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      open
      aria-labelledby="scenarios-title"
      style={{ ...modalDialogShellStyle, zIndex: MODAL_Z_INDEX }}
      // Escape is handled in onKeyDown only, so one key press never does two things.
      onCancel={e => e.preventDefault()}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          handleEscape();
        }
      }}
    >
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={requestClose}
        style={{ ...modalBackdropStyle, position: 'absolute' }}
      />
      <div ref={panelRef} tabIndex={-1} style={{ ...largeModalPanelStyle, maxWidth: 1100, outline: 'none' }}>
        <div style={{ ...modalPanelHeaderStyle, borderBottom: '1px solid var(--v-chrome-divider)' }}>
          <div style={{ minWidth: 0 }}>
            <h3 id="scenarios-title" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--v-text)' }}>Change scenarios</h3>
            <div style={{ fontSize: 12, color: 'var(--v-text-muted)', marginTop: 2 }}>
              {readOnly ? 'You can read the scenarios of this project but not change them.' : 'Describe use cases of this project as sequences of changes.'}
            </div>
          </div>
          <button type="button" aria-label="Close change scenarios" onClick={requestClose} style={modalCloseButtonStyle}>×</button>
        </div>

        {state.actionError && (
          <div role="alert" style={{ ...errorBoxStyle, borderRadius: 0, borderWidth: '0 0 1px 0' }}>
            <span style={{ flex: 1 }}>{state.actionError}</span>
            <button type="button" aria-label="Dismiss error" onClick={state.dismissActionError} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer' }}>×</button>
          </div>
        )}

        {renderBody()}
      </div>

      <ConfirmDialog
        isOpen={pendingDiscard !== null}
        title="Discard unsaved changes"
        message={`The changes to '${state.draft?.name ?? ''}' are not saved. Discard them?`}
        confirmText="Discard"
        cancelText="Keep editing"
        zIndex={MODAL_Z_INDEX + 20}
        onConfirm={() => {
          const action = pendingDiscard;
          setPendingDiscard(null);
          action?.();
        }}
        onCancel={() => setPendingDiscard(null)}
      />
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Delete change scenario"
        message={`Delete '${deleteTarget?.name ?? ''}' and all its steps? This can't be undone.`}
        confirmText="Delete"
        zIndex={MODAL_Z_INDEX + 20}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </dialog>
  );
};
