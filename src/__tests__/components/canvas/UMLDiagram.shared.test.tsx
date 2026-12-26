/* eslint-disable import/first, testing-library/no-container, testing-library/no-node-access */

vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());

import { createRef, type RefObject } from 'react';
import * as Y from 'yjs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UMLDiagram, type UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import { ProjectDocument } from '../../../collaboration/projectDocument';
import type { UmlSharedDocument } from '../../../hooks/useUmlSharedDocument';
import type { UMLModel } from '../../../utils/ecoreToUml';
import { hasSavedUmlLayout, loadUmlViewport, saveUmlLayout, buildUmlLayoutPayload } from '../../../utils/umlLayoutStorage';
import { buildDocument, sync } from '../../collaboration/testDocuments';
import { addEntries, builtIn, type ClassifierInput } from '../../collaboration/umlTestEntries';
import { Awareness } from 'y-protocols/awareness';

const INPUT: ClassifierInput[] = [
  { id: 'car', name: 'Car', attributes: [{ id: 'doors', name: 'doors', type: builtIn('EInt') }] },
  { id: 'wheel', name: 'Wheel' },
];

function project({
  withEntries = true,
  editable = true,
  problems = [] as string[],
  positions,
}: {
  withEntries?: boolean;
  editable?: boolean;
  problems?: string[];
  positions?: Record<string, { x: number; y: number }>;
} = {}): ProjectDocument {
  const doc = buildDocument({ models: [{ id: 12, name: 'cars' }] });
  if (withEntries) addEntries(doc, INPUT, { editable, problems, positions });
  return new ProjectDocument(doc);
}

function renderShared(
  p: ProjectDocument,
  overrides: Partial<UmlSharedDocument> = {},
  ref = createRef<UMLDiagramHandle>(),
  awareness: Awareness | null = null,
) {
  return render(
    <UMLDiagram
      ref={ref}
      ecoreContent=""
      fileName="cars.ecore"
      interactive
      shared={{ project: p, sourceId: 12, writable: true, ...overrides }}
      awareness={awareness}
      cursorName="Me Myself"
    />,
  );
}

const positions = (ref: RefObject<UMLDiagramHandle | null>) =>
  Object.fromEntries(ref.current!.getModel().classes.map(c => [c.name, { x: c.x, y: c.y }]));

function classBox(className: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[data-classbox]')].find(candidate => (
    candidate.getAttribute('aria-label')?.includes(` ${className}`)
  ));
}

const shownNames = (p: ProjectDocument) => p.readUmlModel(12)!.model.classes.map(c => c.name);

/** jsdom's PointerEvent drops client coordinates; a bubbling mouse event named pointermove keeps them. */
function pointerMove(element: HTMLElement, clientX: number, clientY: number) {
  fireEvent(element, new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX, clientY }));
}

function localUmlEditing(awareness: Awareness) {
  return (awareness.getLocalState() as { umlEditing: { classifierId?: string; field?: string } | null } | null)?.umlEditing;
}

function renamed(model: UMLModel, id: string, name: string): UMLModel {
  return { ...model, classes: model.classes.map(c => (c.id === id ? { ...c, name } : c)) };
}

describe('UMLDiagram in a project', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows the classes of the shared document, with Undo and Redo but without Save', () => {
    renderShared(project());

    expect(classBox('Car')).toBeDefined();
    expect(classBox('Wheel')).toBeDefined();
    expect(screen.getByTitle('Add class')).toBeInTheDocument();
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
    expect(screen.getByTitle('Undo (Ctrl+Z)')).toBeDisabled();
    expect(screen.getByTitle('Redo (Ctrl+Shift+Z)')).toBeDisabled();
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

  it('greys out a deleted class and keeps it in the document', () => {
    const p = project();
    renderShared(p);

    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByTitle('Delete selected class or connection'));

    expect(shownNames(p)).toEqual(['Car', 'Wheel']);
    expect(classBox('Wheel')).toBeDefined();
    expect(screen.getAllByTestId('uml-deleted-badge').length).toBeGreaterThan(0);
    expect(p.readUmlModel(12)!.model.classes.find(c => c.id === 'wheel')?.deleted).toBe(true);
  });

  it('lets an editor restore a deleted class, or delete it permanently after confirming', () => {
    const p = project();
    renderShared(p);

    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByTitle('Delete selected class or connection'));
    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restore' }));

    expect(p.readUmlModel(12)!.model.classes.find(c => c.id === 'wheel')?.deleted).not.toBe(true);
    expect(screen.queryByTestId('uml-deleted-badge')).not.toBeInTheDocument();

    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByTitle('Delete selected class or connection'));
    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete permanently' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));

    expect(shownNames(p)).toEqual(['Car']);
    expect(classBox('Wheel')).toBeUndefined();
  });

  it('shows a deleted class to a viewer, without Restore or Delete permanently', () => {
    const p = project();
    const before = p.readUmlModel(12)!.model;
    const after = structuredClone(before);
    after.classes.find(c => c.id === 'wheel')!.deleted = true;
    p.changeUmlModel(12, before, after);
    renderShared(p, { writable: false });

    expect(classBox('Wheel')).toBeDefined();
    expect(screen.getAllByTestId('uml-deleted-badge').length).toBeGreaterThan(0);
    fireEvent.click(classBox('Wheel')!);
    expect(screen.queryByRole('menuitem', { name: 'Restore' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete permanently' })).not.toBeInTheDocument();
  });

  it('keeps an arrow to a deleted class and lists it as a warning', () => {
    const p = project();
    const before = p.readUmlModel(12)!.model;
    const after = structuredClone(before);
    after.relationships.push({ id: 'wheels', sourceId: 'car', targetId: 'wheel', type: 'composition', label: 'wheels' });
    p.changeUmlModel(12, before, after);
    renderShared(p);

    fireEvent.click(classBox('Wheel')!);
    fireEvent.click(screen.getByTitle('Delete selected class or connection'));

    expect(p.readUmlModel(12)!.model.relationships).toEqual([
      expect.objectContaining({ id: 'wheels', targetId: 'wheel' }),
    ]);
    expect(screen.getByText(/points to deleted class "Wheel"/)).toBeInTheDocument();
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

  describe('undo and redo', () => {
    const saved = { car: { x: 100, y: 50 }, wheel: { x: 500, y: 50 } };
    const undoButton = () => screen.getByTitle('Undo (Ctrl+Z)');
    const redoButton = () => screen.getByTitle('Redo (Ctrl+Shift+Z)');
    const isDeleted = (p: ProjectDocument, id: string) => (
      p.readUmlModel(12)!.model.classes.find(c => c.id === id)?.deleted === true
    );

    it('undoes and redoes with the toolbar, and clears the selection', () => {
      const p = project({ positions: saved });
      renderShared(p);

      fireEvent.click(screen.getByTitle('Add class'));
      expect(shownNames(p)).toHaveLength(3);

      fireEvent.click(undoButton());
      expect(shownNames(p)).toEqual(['Car', 'Wheel']);
      expect(p.readUmlLayout(12).size).toBe(2);
      expect(undoButton()).toBeDisabled();
      expect(screen.getByTitle('Delete selected class or connection')).toBeDisabled();

      fireEvent.click(redoButton());
      expect(shownNames(p)).toHaveLength(3);
      expect(p.readUmlLayout(12).size).toBe(3);
      expect(redoButton()).toBeDisabled();
    });

    it('undoes and redoes with the keyboard, and keeps what another user changed', () => {
      const p = project({ positions: saved });
      const bob = new ProjectDocument(new Y.Doc());
      sync(p.doc, bob.doc);
      renderShared(p);
      fireEvent.click(classBox('Wheel')!);
      fireEvent.click(screen.getByTitle('Delete selected class or connection'));
      bob.changeUmlModel(12, bob.readUmlModel(12)!.model, renamed(bob.readUmlModel(12)!.model, 'car', 'Auto'));
      act(() => sync(bob.doc, p.doc));

      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
      expect(isDeleted(p, 'wheel')).toBe(false);
      expect(classBox('Auto')).toBeDefined();

      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
      expect(isDeleted(p, 'wheel')).toBe(true);
      expect(classBox('Auto')).toBeDefined();
    });

    it('undoes one drag at a time, however many positions were written', () => {
      const p = project({ positions: saved });
      renderShared(p);
      const drag = (from: number, to: number[]) => {
        fireEvent.mouseDown(classBox('Car')!, { clientX: from, clientY: 100, button: 0 });
        to.forEach(x => fireEvent.mouseMove(window, { clientX: x, clientY: 100 }));
        fireEvent.mouseUp(window, { clientX: to.at(-1), clientY: 100 });
      };
      drag(100, [120, 140, 160]);
      const afterFirst = p.readUmlLayout(12).get('car');
      drag(160, [180, 200]);

      fireEvent.click(undoButton());
      expect(p.readUmlLayout(12).get('car')).toEqual(afterFirst);
      fireEvent.click(undoButton());
      expect(p.readUmlLayout(12).get('car')).toEqual(saved.car);
      expect(undoButton()).toBeDisabled();
    });

    it('has nothing to undo after the first automatic layout is stored', async () => {
      const p = project();
      renderShared(p);

      await waitFor(() => expect(p.readUmlLayout(12).size).toBe(2));

      expect(undoButton()).toBeDisabled();
    });

    it('does nothing for a user who may no longer edit', () => {
      const p = project({ positions: saved });
      const { rerender } = renderShared(p);
      fireEvent.click(screen.getByTitle('Add class'));

      rerender(<UMLDiagram ecoreContent="" fileName="cars.ecore" interactive shared={{ project: p, sourceId: 12, writable: false }} />);
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });

      expect(shownNames(p)).toHaveLength(3);
      expect(screen.queryByTitle('Undo (Ctrl+Z)')).not.toBeInTheDocument();
    });

    it('reports what can be undone', () => {
      const onHistoryChange = vi.fn();
      const p = project({ positions: saved });
      render(<UMLDiagram ecoreContent="" fileName="cars.ecore" interactive onHistoryChange={onHistoryChange} shared={{ project: p, sourceId: 12, writable: true }} />);

      fireEvent.click(screen.getByTitle('Add class'));

      expect(onHistoryChange).toHaveBeenLastCalledWith({ canUndo: true, canRedo: false });
    });
  });

  describe('class positions', () => {
    const saved = { car: { x: 100, y: 50 }, wheel: { x: 500, y: 50 } };
    const savedByName = { Car: saved.car, Wheel: saved.wheel };

    it('shows the classes where the document has them, not where this browser saved them', () => {
      saveUmlLayout('default', 'cars.ecore', buildUmlLayoutPayload(
        [{ id: 'Car', name: 'Car', x: 1, y: 2 }, { id: 'Wheel', name: 'Wheel', x: 3, y: 4 }],
      ));
      const ref = createRef<UMLDiagramHandle>();

      renderShared(project({ positions: saved }), {}, ref);

      expect(positions(ref)).toEqual(savedByName);
    });

    it('keeps the classes where they are when another user changes the metamodel', () => {
      const p = project({ positions: saved });
      const ref = createRef<UMLDiagramHandle>();
      renderShared(p, {}, ref);

      act(() => p.changeUmlModel(12, p.readUmlModel(12)!.model, renamed(p.readUmlModel(12)!.model, 'wheel', 'Tire')));

      expect(positions(ref)).toEqual({ Car: saved.car, Tire: saved.wheel });
    });

    it('writes a move into the document while the class is dragged', () => {
      const p = project({ positions: saved });
      const ref = createRef<UMLDiagramHandle>();
      renderShared(p, {}, ref);

      fireEvent.mouseDown(classBox('Car')!, { clientX: 100, clientY: 100, button: 0 });
      fireEvent.mouseMove(window, { clientX: 140, clientY: 130 });

      expect(p.readUmlLayout(12).get('car')).toEqual({ x: 140, y: 80 });

      fireEvent.mouseUp(window, { clientX: 140, clientY: 130 });
    });

    it('shows the class where the user drags it, and where they let it go', () => {
      const ref = createRef<UMLDiagramHandle>();
      renderShared(project({ positions: saved }), {}, ref);

      fireEvent.mouseDown(classBox('Car')!, { clientX: 100, clientY: 100, button: 0 });
      fireEvent.mouseMove(window, { clientX: 140, clientY: 130 });
      expect(positions(ref).Car).toEqual({ x: 140, y: 80 });

      fireEvent.mouseUp(window, { clientX: 140, clientY: 130 });
      expect(positions(ref).Car).toEqual({ x: 140, y: 80 });
    });

    it('shows a move of another user right away', () => {
      const p = project({ positions: saved });
      const ref = createRef<UMLDiagramHandle>();
      renderShared(p, {}, ref);

      act(() => p.moveUmlClasses(12, new Map([['car', { x: 220, y: 60 }]])));

      expect(positions(ref).Car).toEqual({ x: 220, y: 60 });
    });

    it('lets viewers see positions live, but not move classes', () => {
      const p = project({ positions: saved });
      const ref = createRef<UMLDiagramHandle>();
      renderShared(p, { writable: false }, ref);

      fireEvent.mouseDown(classBox('Car')!, { clientX: 100, clientY: 100, button: 0 });
      fireEvent.mouseMove(window, { clientX: 180, clientY: 180 });
      fireEvent.mouseUp(window, { clientX: 180, clientY: 180 });

      expect(p.readUmlLayout(12).get('car')).toEqual(saved.car);

      act(() => p.moveUmlClasses(12, new Map([['car', { x: 10, y: 20 }]])));
      expect(positions(ref).Car).toEqual({ x: 10, y: 20 });
    });

    it('keeps zoom and scroll in this browser, and does not store class positions locally', () => {
      const ref = createRef<UMLDiagramHandle>();
      renderShared(project({ positions: saved }), {}, ref);
      expect(hasSavedUmlLayout('default', 'cars.ecore')).toBe(false);

      act(() => ref.current!.flushLayout());

      expect(hasSavedUmlLayout('default', 'cars.ecore')).toBe(false);
      expect(loadUmlViewport('default', 'cars.ecore')).not.toBeNull();
    });
  });

  describe('presence', () => {
    it('shows the cursor, selection and editing mark of another user in this metamodel', () => {
      const p = project({ positions: { car: { x: 100, y: 50 }, wheel: { x: 500, y: 50 } } });
      const awareness = new Awareness(p.doc);
      awareness.states.set(7, {
        user: { name: 'Ahmed Ibrahim', color: '#3cb44b' },
        umlCursor: { metaModelId: 12, x: 40, y: 50 },
        umlEditing: { metaModelId: 12, classifierId: 'car', field: 'class' },
      });
      awareness.states.set(8, {
        user: { name: 'Other Panel', color: '#4363d8' },
        umlCursor: { metaModelId: 99, x: 1, y: 2 },
        umlEditing: { metaModelId: 99, classifierId: 'car', field: 'name' },
      });

      renderShared(p, {}, createRef<UMLDiagramHandle>(), awareness);

      expect(screen.getByTestId('remote-cursor-initials')).toHaveTextContent('AI');
      expect(screen.getByTestId('uml-remote-selection-initials')).toHaveTextContent('AI');
      expect(screen.queryByText('Other Panel')).not.toBeInTheDocument();
    });

    it('shows the name of the user editing a field, and a viewer never publishes an editing mark', () => {
      const p = project();
      const awareness = new Awareness(p.doc);
      awareness.states.set(7, {
        user: { name: 'Ahmed Ibrahim', color: '#3cb44b' },
        umlEditing: { metaModelId: 12, classifierId: 'car', memberId: 'doors', field: 'attribute' },
      });
      renderShared(p, { writable: false }, createRef<UMLDiagramHandle>(), awareness);

      expect(screen.getByTestId('uml-remote-editing')).toHaveTextContent('Ahmed Ibrahim');

      fireEvent.click(classBox('Car')!);
      expect(localUmlEditing(awareness)).toBeNull();
    });

    it('publishes the selected class and the field an editor is changing', () => {
      const p = project();
      const awareness = new Awareness(p.doc);
      renderShared(p, {}, createRef<UMLDiagramHandle>(), awareness);

      fireEvent.click(classBox('Car')!);
      expect(localUmlEditing(awareness)).toMatchObject({ classifierId: 'car', field: 'class' });

      fireEvent.click(screen.getByRole('button', { name: /Class name: Car/ }));
      expect(localUmlEditing(awareness)).toMatchObject({ classifierId: 'car', field: 'name' });
    });

    it('publishes the local cursor in diagram coordinates and clears it when the pointer leaves', () => {
      const p = project();
      const awareness = new Awareness(p.doc);
      renderShared(p, {}, createRef<UMLDiagramHandle>(), awareness);

      const canvas = screen.getByLabelText('UML diagram canvas');
      act(() => pointerMove(canvas, 80, 90));
      expect((awareness.getLocalState() as { umlCursor: { metaModelId: number } | null }).umlCursor?.metaModelId)
        .toBe(12);

      act(() => {
        fireEvent.pointerLeave(canvas);
      });
      expect((awareness.getLocalState() as { umlCursor: unknown }).umlCursor).toBeNull();
    });
  });
});
