import type { Mock } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Edge, Node } from 'reactflow';
import { CorrespondenceModal } from '../../../components/flow/CorrespondenceModal';
import { useProjectStore } from '../../../store/Project';
import { createVsumDetailsStore, deleteVsumDetailsStore, VsumDetailsHelper } from '../../../store/VsumDetails';
import type { EditableFineGranularMetaModelRelation } from '../../../types/FineGranularMetaModelRelation';
import { downloadBlobAsFile, downloadTextAsFile } from '../../../utils/downloadFile';
import { svgToPng } from '../../../utils/svgExport';

vi.mock('../../../utils/downloadFile', () => ({ downloadBlobAsFile: vi.fn(), downloadTextAsFile: vi.fn() }));
vi.mock('../../../utils/svgExport', async importOriginal => ({
  ...await importOriginal<typeof import('../../../utils/svgExport')>(),
  svgToPng: vi.fn(),
}));

const VSUM_ID = 5;

const box = (sourceId: number, name: string, classes: string[]): Node => ({
  id: `ecore-${sourceId}`,
  type: 'ecoreFile',
  position: { x: 0, y: 0 },
  data: {
    metaModelSourceId: sourceId,
    fileName: `${name}.ecore`,
    nsUri: `http://${name}`,
    fileContent: `<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
      xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="${name}" nsURI="http://${name}">${
      classes.map(cls => `<eClassifiers xsi:type="ecore:EClass" name="${cls}"/>`).join('')}</ecore:EPackage>`,
  },
});
const nodes = [
  box(10, 'persons', ['PersonRegister', 'Person']),
  box(20, 'families', ['FamilyRegister', 'Member', 'Family']),
  box(30, 'pcm', ['Component']),
];
const edges: Edge[] = [
  { id: 'persons-families', type: 'reactions', source: 'ecore-10', target: 'ecore-20', data: { reactionFileId: 7 } },
  { id: 'families-pcm', type: 'reactions', source: 'ecore-20', target: 'ecore-30', data: {} },
];

const fine = (source: string, target: string, reactionName: string): EditableFineGranularMetaModelRelation => ({
  id: null,
  sourceId: `http://${source}`,
  targetId: `http://${target}`,
  lowCodeReactionRequestBase: { reactionName },
});

function addFine(sourceId: number, targetId: number, relation: EditableFineGranularMetaModelRelation) {
  const details = new VsumDetailsHelper(VSUM_ID);
  details.addFineGranularMetaModelRelation(sourceId, targetId, relation);
  details.saveToStore();
}

function renderModal(props: Partial<React.ComponentProps<typeof CorrespondenceModal>> = {}) {
  const handlers = { onOpenMapping: vi.fn(), onOpenReactionsFile: vi.fn(), onClose: vi.fn() };
  render(<CorrespondenceModal nodes={nodes} edges={edges} {...handlers} {...props} />);
  return handlers;
}

const line = (name: string | RegExp) => screen.getByRole('button', { name });

describe('CorrespondenceModal', () => {
  beforeEach(() => {
    useProjectStore.getState().setActiveId(VSUM_ID);
    createVsumDetailsStore(VSUM_ID, { metaModels: [], metaModelsRelation: [] });
    addFine(10, 20, fine('persons#PersonRegister', 'families#FamilyRegister', 'registerCreated'));
    addFine(10, 20, fine('persons#Person', 'families#Member', 'personCreated'));
    addFine(20, 10, fine('families#Member.firstName', 'persons#Person.name', 'memberRenamed'));
  });

  afterEach(() => {
    deleteVsumDetailsStore(VSUM_ID);
    useProjectStore.getState().setActiveId(null);
  });

  it('shows the classes of both meta models and a labelled line for each two that correspond', () => {
    renderModal();
    const diagram = within(screen.getByLabelText('Corresponding classes of persons and families'));

    ['persons', 'families'].forEach(name => expect(diagram.getByText(name)).toBeInTheDocument());
    ['PersonRegister', 'Person', 'FamilyRegister', 'Member', 'Family'].forEach(name => (
      expect(diagram.getByText(name, { selector: 'text' })).toBeInTheDocument()
    ));
    expect(diagram.getAllByRole('button').map(element => element.getAttribute('aria-label'))).toEqual([
      'PersonRegister and FamilyRegister: registerCreated',
      'Person and Member: personCreated, memberRenamed',
    ]);
    expect(diagram.getByText('personCreated →')).toBeInTheDocument();
    expect(diagram.getByText('← memberRenamed')).toBeInTheDocument();
  });

  it('opens the reaction of a clicked line', () => {
    const { onOpenMapping } = renderModal();
    fireEvent.click(line(/^PersonRegister and/));

    expect(onOpenMapping).toHaveBeenCalledTimes(1);
    expect(onOpenMapping).toHaveBeenCalledWith({
      mapping: expect.objectContaining({ label: 'registerCreated' }),
      from: expect.objectContaining({ name: 'persons' }),
      to: expect.objectContaining({ name: 'families' }),
    });
  });

  it.each(['Enter', ' '])('opens the reaction of the focused line with the key "%s"', key => {
    const { onOpenMapping } = renderModal();
    fireEvent.keyDown(line(/^PersonRegister and/), { key: 'a' });
    expect(onOpenMapping).not.toHaveBeenCalled();
    fireEvent.keyDown(line(/^PersonRegister and/), { key });
    expect(onOpenMapping).toHaveBeenCalledTimes(1);
  });

  it('asks which reaction to open when a line stands for several', () => {
    const { onOpenMapping } = renderModal();
    fireEvent.click(line(/^Person and Member/));
    expect(onOpenMapping).not.toHaveBeenCalled();

    // This one goes from the right to the left, so the meta models are swapped.
    fireEvent.click(screen.getByRole('button', { name: 'memberRenamed' }));
    expect(onOpenMapping).toHaveBeenCalledWith({
      mapping: expect.objectContaining({ label: 'memberRenamed', direction: 'rightToLeft' }),
      from: expect.objectContaining({ name: 'families', nodeId: 'ecore-20' }),
      to: expect.objectContaining({ name: 'persons', nodeId: 'ecore-10' }),
    });
  });

  it('hides the classes without reactions on request', () => {
    renderModal();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show classes without reactions' }));
    expect(screen.queryByText('Family', { selector: 'text' })).not.toBeInTheDocument();
    expect(screen.getByText('Member', { selector: 'text' })).toBeInTheDocument();
  });

  it('starts with the given relation and can switch to others', () => {
    renderModal({ initialRelationId: '20-30' });
    const picker = screen.getByRole('combobox', { name: 'Related meta-models' });
    expect(within(picker).getAllByRole('option').map(option => option.textContent))
      .toEqual(['persons ↔ families', 'families ↔ pcm']);
    expect(picker).toHaveValue('20-30');
    expect(screen.getByText('Component', { selector: 'text' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No low-code reaction connects classes');

    fireEvent.change(picker, { target: { value: '10-20' } });
    expect(screen.getByText('Person', { selector: 'text' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says that the reactions file is not covered and opens it', () => {
    const { onOpenReactionsFile } = renderModal();
    expect(screen.getByText(/reactions file are not shown here yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open persons → families' }));
    expect(onOpenReactionsFile).toHaveBeenCalledWith('persons-families');
  });

  it('names reactions whose class is gone', () => {
    addFine(10, 20, fine('persons#Human', 'families#Member', 'humanCreated'));
    renderModal();
    expect(screen.getByRole('status')).toHaveTextContent('humanCreated (Human → Member)');
  });

  it('shows a reaction another user adds while it is open', () => {
    renderModal();
    act(() => addFine(10, 20, fine('persons#Person', 'families#Family', 'familyCreated')));
    expect(line('Person and Family: familyCreated')).toBeInTheDocument();
  });

  it('works without the details of the project and says so when nothing is related', () => {
    deleteVsumDetailsStore(VSUM_ID);
    renderModal({ edges: [] });
    expect(screen.getByText('No meta-models on the canvas are related any more.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export SVG' })).toBeDisabled();
  });

  it('exports the diagram as SVG', () => {
    renderModal();
    fireEvent.mouseEnter(line(/^PersonRegister and/));
    fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }));

    const [content, fileName, type] = (downloadTextAsFile as Mock).mock.calls[0];
    expect(fileName).toBe('correspondences-persons-families.svg');
    expect(type).toContain('image/svg+xml');
    expect(content).toContain('registerCreated →');
    expect(content).not.toMatch(/var\(|data-export|role=/);
  });

  it('exports the diagram as PNG', async () => {
    const png = new Blob(['png']);
    (svgToPng as Mock).mockResolvedValue(png);
    renderModal();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Export PNG' })));

    expect(svgToPng).toHaveBeenCalledWith(
      expect.stringContaining('<svg'),
      expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
    );
    expect(downloadBlobAsFile).toHaveBeenCalledWith(png, 'correspondences-persons-families.png');
  });

  it('says so if the PNG cannot be created', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (svgToPng as Mock).mockRejectedValue(new Error('too large'));
    renderModal();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Export PNG' })));
    expect(screen.getByRole('alert')).toHaveTextContent('could not be created');
    expect(downloadBlobAsFile).not.toHaveBeenCalled();
  });

  it('closes with the button and with Escape', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Close correspondences' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
