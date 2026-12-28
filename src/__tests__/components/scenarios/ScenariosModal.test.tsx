import type { Mocked } from 'vitest';
import React from 'react';
import type { Node } from 'reactflow';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ScenariosModal } from '../../../components/scenarios/ScenariosModal';
import { apiService, type ScenarioResponse, type ScenarioStep } from '../../../services/api';
import { PERSONS_SOURCE } from '../../../testSupport/scenarios/ecoreFixtures';

vi.mock('../../../services/api', () => ({
  apiService: {
    getScenarios: vi.fn(),
    createScenario: vi.fn(),
    updateScenario: vi.fn(),
    deleteScenario: vi.fn(),
  },
}));

const api = apiService as Mocked<typeof apiService>;

const nodes = [{
  id: PERSONS_SOURCE.id,
  type: 'ecoreFile',
  position: { x: 0, y: 0 },
  data: { fileName: PERSONS_SOURCE.fileName, displayName: PERSONS_SOURCE.displayName, fileContent: PERSONS_SOURCE.fileContent },
}] as Node[];

const create: ScenarioStep = { metamodel: 'http://persons', eClass: 'http://persons#PersonRegister', feature: null, kind: 'CREATED' };
const rename: ScenarioStep = {
  metamodel: 'http://persons', eClass: 'http://persons#Person', feature: 'http://persons#NamedElement.name', kind: 'ATTRIBUTE_REPLACED',
};
const unknown: ScenarioStep = { metamodel: 'http://families', eClass: 'http://families#Member', feature: null, kind: 'DELETED' };

const scenario = (id: number, name: string, steps: ScenarioStep[]): ScenarioResponse => ({
  id, vsumId: 7, name, steps, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
});

const register = scenario(1, 'Register a family', [create, rename, unknown]);
const other = scenario(2, 'Other', []);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const onClose = vi.fn();

async function renderModal(options: { readOnly?: boolean; scenarios?: ScenarioResponse[] } = {}) {
  api.getScenarios.mockResolvedValue(options.scenarios ?? [register, other]);
  render(<ScenariosModal isOpen vsumId={7} canvasNodes={nodes} readOnly={options.readOnly} onClose={onClose} />);
  await screen.findByRole('list', { name: 'Change scenarios' });
}

async function openRegister() {
  await renderModal();
  fireEvent.click(screen.getByRole('button', { name: /^Register a family/ }));
  return screen.getByRole('list', { name: 'Steps' });
}

const stepTexts = () => within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem').map(li => li.textContent ?? '');
const saveButton = () => screen.getByRole('button', { name: /^Save$|^Saving…$/ });
const nameInput = () => screen.getByRole('textbox', { name: 'Name' });
const confirmIn = (name: string) => fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

describe('ScenariosModal', () => {
  it('shows loading, then the empty state', async () => {
    const load = deferred<ScenarioResponse[]>();
    api.getScenarios.mockReturnValue(load.promise);
    render(<ScenariosModal isOpen vsumId={7} canvasNodes={nodes} onClose={onClose} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading change scenarios');
    await act(async () => load.resolve([]));
    expect(screen.getByText('No change scenarios yet')).toBeInTheDocument();
  });

  it('shows a load error with Retry', async () => {
    api.getScenarios.mockRejectedValueOnce(new Error('Server down')).mockResolvedValueOnce([other]);
    render(<ScenariosModal isOpen vsumId={7} canvasNodes={nodes} onClose={onClose} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Other/ })).toBeInTheDocument();
  });

  it('shows steps readably and keeps a step that is not found', async () => {
    await openRegister();
    const texts = stepTexts();
    expect(texts[0]).toContain('Persons: create PersonRegister');
    expect(texts[1]).toContain('Persons: replace Person.name');
    expect(texts[1]).toContain('(from NamedElement)');
    expect(texts[2]).toContain('families: delete Member');
    expect(texts[2]).toContain('metamodel not in this project. The step is kept as it is.');
  });

  it('saves the unknown step unchanged together with other changes', async () => {
    await openRegister();
    api.updateScenario.mockResolvedValue({ ...register, name: 'Renamed' });
    fireEvent.change(nameInput(), { target: { value: 'Renamed' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.updateScenario).toHaveBeenCalledWith(7, 1, { name: 'Renamed', steps: [create, rename, unknown] }));
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument());
  });

  it('keeps an unknown step when its form is opened and cancelled', async () => {
    await openRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Edit step 3' }));
    const form = screen.getByRole('group', { name: 'Edit step' });
    expect(within(form).getByRole('combobox', { name: 'Metamodel' })).toHaveDisplayValue('families (not in this project)');
    expect(within(form).getByRole('button', { name: 'Apply' })).toBeEnabled();
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('reorders steps with the buttons and the keyboard and keeps focus on the moved step', async () => {
    await openRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Move step 3 up' }));
    expect(stepTexts()[1]).toContain('delete Member');
    expect(screen.getByRole('button', { name: 'Move step 2 up' })).toHaveFocus();

    const handle = screen.getByRole('button', { name: /^Move step 1\./ });
    fireEvent.keyDown(handle, { key: 'ArrowDown', altKey: true });
    expect(stepTexts()[1]).toContain('create PersonRegister');
    expect(screen.getByRole('button', { name: /^Move step 2\./ })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: /^Move step 2\./ }), { key: 'ArrowDown' });
    expect(stepTexts()[1]).toContain('create PersonRegister');

    api.updateScenario.mockResolvedValue(register);
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.updateScenario).toHaveBeenCalledWith(7, 1, { name: 'Register a family', steps: [unknown, create, rename] }));
  });

  it('reorders steps by dragging', async () => {
    await openRegister();
    const items = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    fireEvent.dragStart(items[0]);
    fireEvent.dragOver(items[2]);
    fireEvent.drop(items[2]);
    expect(stepTexts()[2]).toContain('create PersonRegister');
  });

  it('adds a step by choosing metamodel, class, kind and a fitting feature', async () => {
    await openRegister();
    fireEvent.click(screen.getByRole('button', { name: '+ Step' }));
    const form = screen.getByRole('group', { name: 'New step' });
    fireEvent.change(within(form).getByRole('combobox', { name: 'Metamodel' }), { target: { value: 'http://persons' } });
    fireEvent.change(within(form).getByRole('combobox', { name: 'Class' }), { target: { value: 'http://persons/contact#Address' } });
    fireEvent.change(within(form).getByRole('combobox', { name: 'Kind of change' }), { target: { value: 'ATTRIBUTE_REPLACED' } });
    const feature = within(form).getByRole('combobox', { name: 'Feature' });
    expect(within(feature).getAllByRole('option').map(o => o.textContent)).toEqual([
      'Choose a feature', 'street', 'name (from NamedElement)',
    ]);
    fireEvent.change(feature, { target: { value: 'http://persons#NamedElement.name' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add step' }));
    expect(stepTexts()[3]).toContain('Persons: replace Address.name');

    api.updateScenario.mockResolvedValue(register);
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.updateScenario.mock.calls[0][2].steps[3]).toEqual({
      metamodel: 'http://persons',
      eClass: 'http://persons/contact#Address',
      feature: 'http://persons#NamedElement.name',
      kind: 'ATTRIBUTE_REPLACED',
    }));
  });

  it('removes a step', async () => {
    await openRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }));
    expect(stepTexts()).toHaveLength(2);
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  describe('an open step form with changes that were not applied', () => {
    async function openDirtyForm() {
      await openRegister();
      fireEvent.click(screen.getByRole('button', { name: '+ Step' }));
      const form = screen.getByRole('group', { name: 'New step' });
      fireEvent.change(within(form).getByRole('combobox', { name: 'Metamodel' }), { target: { value: 'http://persons' } });
    }

    it('counts as unsaved and blocks Save with a reason', async () => {
      await openDirtyForm();
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
      expect(screen.getByText('Apply or cancel the open step first.')).toBeInTheDocument();
    });

    it('blocks Save also when the draft has other changes', async () => {
      await openDirtyForm();
      fireEvent.change(nameInput(), { target: { value: 'Renamed' } });
      expect(saveButton()).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(saveButton()).toBeEnabled();
    });

    it('asks before closing', async () => {
      await openDirtyForm();
      fireEvent.click(screen.getByRole('button', { name: 'Close change scenarios' }));
      expect(screen.getByRole('alertdialog')).toHaveTextContent('Discard unsaved changes');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('does not count while it is unchanged', async () => {
      await openRegister();
      fireEvent.click(screen.getByRole('button', { name: '+ Step' }));
      expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Close change scenarios' }));
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('discarding changes', () => {
    it('asks before switching and keeps the edits on Keep editing', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
      confirmIn('Keep editing');
      expect(nameInput()).toHaveValue('Changed');
    });

    it('switches after Discard', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
      confirmIn('Discard');
      expect(nameInput()).toHaveValue('Other');
    });

    it('asks before closing with Escape and closes after Discard', async () => {
      await openRegister();
      fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }));
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
      confirmIn('Discard');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks before starting a new scenario', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.click(screen.getByRole('button', { name: '+ New' }));
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Name of the new scenario' })).not.toBeInTheDocument();
    });
  });

  it('shows a failed save and keeps the edits', async () => {
    await openRegister();
    api.updateScenario.mockRejectedValue(new Error('Server error'));
    fireEvent.change(nameInput(), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }));
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: Server error');
    expect(nameInput()).toHaveValue('Changed');
    expect(stepTexts()).toHaveLength(2);
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  describe('the name', () => {
    it('must not be blank or longer than 255 characters before saving', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: '   ' } });
      expect(screen.getByText('Enter a name.')).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
      fireEvent.change(nameInput(), { target: { value: 'x'.repeat(256) } });
      expect(screen.getByText(/at most 255 characters/)).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
      fireEvent.change(nameInput(), { target: { value: 'x'.repeat(255) } });
      expect(saveButton()).toBeEnabled();
    });

    it('of a new scenario is checked before it is created', async () => {
      await renderModal();
      fireEvent.click(screen.getByRole('button', { name: '+ New' }));
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      expect(screen.getByText('Enter a name.')).toBeInTheDocument();
      expect(api.createScenario).not.toHaveBeenCalled();
    });
  });

  it('creates a scenario and opens it', async () => {
    await renderModal();
    api.createScenario.mockResolvedValue(scenario(3, 'Fresh', []));
    fireEvent.click(screen.getByRole('button', { name: '+ New' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of the new scenario' }), { target: { value: 'Fresh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(nameInput()).toHaveValue('Fresh'));
    expect(api.createScenario).toHaveBeenCalledWith(7, { name: 'Fresh', steps: [] });
    expect(screen.getByText('No steps yet.')).toBeInTheDocument();
  });

  it('deletes a scenario after confirmation', async () => {
    await openRegister();
    api.deleteScenario.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Delete scenario Register a family' }));
    confirmIn('Delete');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Register a family/ })).not.toBeInTheDocument());
    expect(api.deleteScenario).toHaveBeenCalledWith(7, 1);
    expect(screen.getByText('No scenario open')).toBeInTheDocument();
  });

  describe('while a request is running', () => {
    it('prevents a second Save, New and Delete', async () => {
      await openRegister();
      const save = deferred<ScenarioResponse>();
      api.updateScenario.mockReturnValue(save.promise);
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.click(saveButton());
      fireEvent.click(saveButton());
      expect(saveButton()).toBeDisabled();
      expect(saveButton()).toHaveTextContent('Saving…');
      expect(screen.getByRole('button', { name: '+ New' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Delete scenario Other' })).toBeDisabled();
      await act(async () => save.resolve({ ...register, name: 'Changed' }));
      expect(api.updateScenario).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: '+ New' })).toBeEnabled();
    });

    it('does not overwrite edits made after Save was clicked', async () => {
      await openRegister();
      const save = deferred<ScenarioResponse>();
      api.updateScenario.mockReturnValue(save.promise);
      fireEvent.change(nameInput(), { target: { value: 'First' } });
      fireEvent.click(saveButton());
      fireEvent.change(nameInput(), { target: { value: 'Second' } });
      await act(async () => save.resolve({ ...register, name: 'First' }));
      expect(nameInput()).toHaveValue('Second');
      expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^First/ })).toBeInTheDocument();
    });

    it('does not overwrite another scenario that was opened meanwhile', async () => {
      await openRegister();
      const save = deferred<ScenarioResponse>();
      api.updateScenario.mockReturnValue(save.promise);
      fireEvent.change(nameInput(), { target: { value: 'First' } });
      fireEvent.click(saveButton());
      fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
      confirmIn('Discard');
      await act(async () => save.resolve({ ...register, name: 'First' }));
      expect(nameInput()).toHaveValue('Other');
      expect(screen.getByRole('button', { name: /^First/ })).toBeInTheDocument();
    });

    it('does not show a late save error on another scenario', async () => {
      await openRegister();
      const save = deferred<ScenarioResponse>();
      api.updateScenario.mockReturnValue(save.promise);
      fireEvent.change(nameInput(), { target: { value: 'First' } });
      fireEvent.click(saveButton());
      fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
      confirmIn('Discard');
      await act(async () => save.reject(new Error('Server error')));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('does not open a created scenario over one the user opened meanwhile', async () => {
      await renderModal();
      const created = deferred<ScenarioResponse>();
      api.createScenario.mockReturnValue(created.promise);
      fireEvent.click(screen.getByRole('button', { name: '+ New' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Name of the new scenario' }), { target: { value: 'Fresh' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      fireEvent.click(screen.getByRole('button', { name: /^Other/ }));
      await act(async () => created.resolve(scenario(3, 'Fresh', [])));
      expect(nameInput()).toHaveValue('Other');
      expect(screen.getByRole('button', { name: /^Fresh/ })).toBeInTheDocument();
    });
  });

  it('lets viewers read scenarios but not change them', async () => {
    await renderModal({ readOnly: true });
    expect(screen.queryByRole('button', { name: '+ New' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete scenario/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Register a family/ }));
    expect(screen.getByRole('heading', { name: 'Register a family' })).toBeInTheDocument();
    expect(stepTexts()[1]).toContain('Persons: replace Person.name');
    expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Step' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move step|Edit step|Remove step/ })).not.toBeInTheDocument();
  });

  describe('Escape and focus', () => {
    const escapeOnBody = () => fireEvent.keyDown(document.body, { key: 'Escape' });
    const dialog = () => screen.getByRole('dialog', { name: 'Change scenarios' });

    it('moves the focus into the editor when it opens', async () => {
      await renderModal();
      expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    });

    it('closes a clean editor once with Escape when the focus is outside it', async () => {
      await renderModal();
      (document.activeElement as HTMLElement).blur();
      escapeOnBody();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes a clean editor once with Escape inside it', async () => {
      await renderModal();
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks first after focus was lost, and the next Escape closes only the question', async () => {
      await openRegister();
      fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }));
      escapeOnBody();
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      escapeOnBody();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(stepTexts()).toHaveLength(2);
    });

    it('closes only the question with Escape inside the editor', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.keyDown(nameInput(), { key: 'Escape' });
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      fireEvent.keyDown(nameInput(), { key: 'Escape' });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(nameInput()).toHaveValue('Changed');
    });

    it('closes only the delete question with Escape', async () => {
      await renderModal();
      fireEvent.click(screen.getByRole('button', { name: 'Delete scenario Other' }));
      escapeOnBody();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(api.deleteScenario).not.toHaveBeenCalled();
    });

    it('moves the focus back into the editor after the question closes', async () => {
      await openRegister();
      fireEvent.change(nameInput(), { target: { value: 'Changed' } });
      fireEvent.click(screen.getByRole('button', { name: 'Close change scenarios' }));
      confirmIn('Keep editing');
      expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    });

    it('cancels only the new scenario name with Escape in its field', async () => {
      await renderModal();
      fireEvent.click(screen.getByRole('button', { name: '+ New' }));
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name of the new scenario' }), { key: 'Escape' });
      expect(screen.queryByRole('textbox', { name: 'Name of the new scenario' })).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('gives the focus back to where it was when the editor closes', async () => {
      api.getScenarios.mockResolvedValue([]);
      const Host = () => {
        const [open, setOpen] = React.useState(false);
        return (
          <>
            <button type="button" onClick={() => setOpen(true)}>Open scenarios</button>
            <ScenariosModal isOpen={open} vsumId={7} canvasNodes={nodes} onClose={() => setOpen(false)} />
          </>
        );
      };
      render(<Host />);
      const opener = screen.getByRole('button', { name: 'Open scenarios' });
      opener.focus();
      fireEvent.click(opener);
      await screen.findByText('No change scenarios yet');
      expect(opener).not.toHaveFocus();
      fireEvent.click(screen.getByRole('button', { name: 'Close change scenarios' }));
      expect(opener).toHaveFocus();
    });

    it('keeps keys outside the editor away from the canvas while it is open', async () => {
      const canvasKeys = vi.fn();
      document.addEventListener('keydown', canvasKeys);
      try {
        await renderModal();
        for (const key of ['Delete', 'Backspace', 'z']) {
          fireEvent.keyDown(document.body, { key, ctrlKey: key === 'z' });
        }
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Delete' });
        expect(canvasKeys).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', canvasKeys);
      }
    });

    it('lets keys reach the canvas again after it closed', async () => {
      const canvasKeys = vi.fn();
      document.addEventListener('keydown', canvasKeys);
      try {
        api.getScenarios.mockResolvedValue([]);
        const { rerender } = render(<ScenariosModal isOpen vsumId={7} canvasNodes={nodes} onClose={onClose} />);
        await screen.findByText('No change scenarios yet');
        rerender(<ScenariosModal isOpen={false} vsumId={7} canvasNodes={nodes} onClose={onClose} />);
        fireEvent.keyDown(document.body, { key: 'Delete' });
        expect(canvasKeys).toHaveBeenCalledTimes(1);
      } finally {
        document.removeEventListener('keydown', canvasKeys);
      }
    });
  });

  it('ends the server message of a failed save with a period', async () => {
    await openRegister();
    api.updateScenario.mockRejectedValueOnce(new Error('Server error')).mockRejectedValueOnce(new Error('Name taken!'));
    fireEvent.change(nameInput(), { target: { value: 'Changed' } });
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: Server error. Your changes are still here.');
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Not saved: Name taken! Your changes are still here.'));
  });
});
