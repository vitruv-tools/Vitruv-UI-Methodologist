/* eslint-disable import/first, testing-library/no-container, testing-library/no-node-access */

vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());

import { createRef, type RefObject } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { UMLDiagram, type UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import { ProjectDocument } from '../../../collaboration/projectDocument';
import type { UmlSharedDocument } from '../../../hooks/useUmlSharedDocument';
import type { UMLModel } from '../../../utils/ecoreToUml';
import { buildUmlLayoutPayload, hasSavedUmlLayout, saveUmlLayout } from '../../../utils/umlLayoutStorage';
import { buildDocument } from '../../collaboration/testDocuments';
import { addEntries, builtIn, type ClassifierInput } from '../../collaboration/umlTestEntries';

const INPUT: ClassifierInput[] = [
  { id: 'car', name: 'Car', attributes: [{ id: 'doors', name: 'doors', type: builtIn('EInt') }] },
  { id: 'wheel', name: 'Wheel' },
];

function project({ withEntries = true, editable = true, problems = [] as string[] } = {}): ProjectDocument {
  const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
  if (withEntries) addEntries(doc, INPUT, { editable, problems });
  return new ProjectDocument(doc);
}

function renderShared(p: ProjectDocument, overrides: Partial<UmlSharedDocument> = {}, ref = createRef<UMLDiagramHandle>()) {
  return render(
    <UMLDiagram
      ref={ref}
      ecoreContent=""
      fileName="cars.ecore"
      interactive
      shared={{ project: p, sourceId: 12, writable: true, ...overrides }}
    />,
  );
}

const positions = (ref: RefObject<UMLDiagramHandle | null>) =>
  Object.fromEntries(ref.current!.getModel().classes.map(c => [c.name, { x: c.x, y: c.y }]));

function classBox(className: string): HTMLElement | undefined {
  return screen.queryAllByRole('group').find(candidate => (
    candidate.hasAttribute('data-classbox')
      && candidate.getAttribute('aria-label')?.includes(` ${className}`)
  ));
}

const shownNames = (p: ProjectDocument) => p.readUmlModel(12)!.model.classes.map(c => c.name);

function renamed(model: UMLModel, id: string, name: string): UMLModel {
  return { ...model, classes: model.classes.map(c => (c.id === id ? { ...c, name } : c)) };
}

describe('UMLDiagram in a project', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows the classes of the shared document, without Save, Undo and Redo', () => {
    renderShared(project());

    expect(classBox('Car')).toBeDefined();
    expect(classBox('Wheel')).toBeDefined();
    expect(screen.getByTitle('Add class')).toBeInTheDocument();
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Undo (Ctrl+Z)')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Redo (Ctrl+Shift+Z)')).not.toBeInTheDocument();
  });

  it('shows that the metamodel is loading until its entries are in the document', () => {
    const p = project({ withEntries: false });
    renderShared(p);

    expect(screen.getByTestId('uml-diagram-loading')).toHaveTextContent('Loading the metamodel');

    act(() => addEntries(p.doc, INPUT));

    expect(screen.queryByTestId('uml-diagram-loading')).not.toBeInTheDocument();
    expect(classBox('Car')).toBeDefined();
  });

  it('writes an edit into the document right away', () => {
    const p = project();
    renderShared(p);

    fireEvent.click(screen.getByTitle('Add class'));

    expect(shownNames(p)).toHaveLength(3);
  });

  it('only marks a deleted class as deleted in the document', () => {
    const p = project();
    renderShared(p);

    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByTitle('Delete selected class or connection'));

    expect(shownNames(p)).toEqual(['Car']);
    expect(classBox('Wheel')).toBeUndefined();
  });

  it('shows the changes of other users right away', () => {
    const p = project();
    renderShared(p);

    act(() => p.changeUmlModel(12, p.readUmlModel(12)!.model, renamed(p.readUmlModel(12)!.model, 'wheel', 'Tire')));

    expect(classBox('Tire')).toBeDefined();
    expect(classBox('Wheel')).toBeUndefined();
  });

  it('can only be looked at by viewers and while the project is unavailable', () => {
    renderShared(project(), { writable: false });

    expect(classBox('Car')).toBeDefined();
    expect(screen.queryByTitle('Add class')).not.toBeInTheDocument();
  });

  it('becomes editable when the project is available again', () => {
    const p = project();
    const { rerender } = renderShared(p, { writable: false });

    rerender(<UMLDiagram ecoreContent="" fileName="cars.ecore" interactive shared={{ project: p, sourceId: 12, writable: true }} />);

    expect(screen.getByTitle('Add class')).toBeInTheDocument();
  });

  it('says why a metamodel the document marks as not editable can only be looked at', () => {
    renderShared(project({ editable: false, problems: ['sub-packages'] }));

    expect(screen.getByTestId('uml-diagram-read-only')).toHaveTextContent('sub-packages');
    expect(screen.queryByTitle('Add class')).not.toBeInTheDocument();
  });

  describe('class positions', () => {
    const saved = { Car: { x: 100, y: 50 }, Wheel: { x: 500, y: 50 } };
    const saveLayout = () => saveUmlLayout('default', 'cars.ecore', buildUmlLayoutPayload(
      Object.entries(saved).map(([name, position]) => ({ id: name, name, ...position })),
    ));

    it('shows the classes where this browser saved them', () => {
      saveLayout();
      const ref = createRef<UMLDiagramHandle>();

      renderShared(project(), {}, ref);

      expect(positions(ref)).toEqual(saved);
    });

    it('keeps the classes where they are when another user changes the metamodel', () => {
      saveLayout();
      const p = project();
      const ref = createRef<UMLDiagramHandle>();
      renderShared(p, {}, ref);

      act(() => p.changeUmlModel(12, p.readUmlModel(12)!.model, renamed(p.readUmlModel(12)!.model, 'wheel', 'Tire')));

      expect(positions(ref)).toEqual({ Car: saved.Car, Tire: saved.Wheel });
    });

    it('keeps this browser\'s positions when the layout is kept, since there is no Save', () => {
      const ref = createRef<UMLDiagramHandle>();
      renderShared(project(), {}, ref);
      expect(hasSavedUmlLayout('default', 'cars.ecore')).toBe(false);

      act(() => ref.current!.flushLayout());

      expect(hasSavedUmlLayout('default', 'cars.ecore')).toBe(true);
    });
  });
});
