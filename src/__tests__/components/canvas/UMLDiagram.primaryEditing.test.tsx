/* eslint-disable import/first, testing-library/no-container, testing-library/no-node-access */

vi.mock('../../../utils/ecoreToUml', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).ecoreToUmlMock());
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());
vi.mock('../../../utils/umlClassLayout', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlClassLayoutMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import React, { createRef } from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import type { UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import type { UMLModel } from '../../../utils/ecoreToUml';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

type DiagramRef = React.RefObject<UMLDiagramHandle | null>;

function renderEditingDiagram() {
  const diagramRef = createRef<UMLDiagramHandle>();
  const view = renderDiagram({ ref: diagramRef });
  return { ...view, diagramRef };
}

function currentModel(diagramRef: DiagramRef): UMLModel {
  const model = diagramRef.current?.getModel();
  if (!model) throw new Error('Expected the UMLDiagram imperative handle');
  return model;
}

function classBox(className: string): HTMLElement {
  const box = screen.getAllByRole('group').find(candidate => (
    candidate.hasAttribute('data-classbox')
      && candidate.getAttribute('aria-label')?.includes(` ${className}`)
  ));
  if (!box) throw new Error(`Missing class box ${className}`);
  return box;
}

function connectClasses(source: string, target: string): void {
  fireEvent.click(screen.getByTitle('Connect two classes'));
  fireEvent.click(classBox(source));
  fireEvent.click(classBox(target));
}

function undo(diagramRef: DiagramRef): void {
  act(() => diagramRef.current?.undo());
}

describe('UMLDiagram primary editing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates, edits, deletes, and restores an association with keyboard history', () => {
    const { container, diagramRef } = renderEditingDiagram();
    const before = new Set(currentModel(diagramRef).relationships.map(relationship => relationship.id));

    connectClasses('Person', 'Employee');
    const created = currentModel(diagramRef).relationships.find(relationship => !before.has(relationship.id));
    expect(created).toEqual(expect.objectContaining({
      sourceId: 'Person', targetId: 'Employee', type: 'association',
    }));
    const selectAssociation = () => fireEvent.click(container.querySelector(
      `[data-rel-hit-line][data-rel-id="${created!.id}"]`,
    ) as Element);

    selectAssociation();
    fireEvent.change(screen.getByLabelText('Connection name'), { target: { value: 'manages' } });
    fireEvent.keyDown(globalThis, { key: 'z', ctrlKey: true });
    expect(currentModel(diagramRef).relationships.find(({ id }) => id === created!.id))
      .not.toHaveProperty('label');
    fireEvent.keyDown(globalThis, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(currentModel(diagramRef).relationships).toContainEqual(
      expect.objectContaining({ id: created!.id, label: 'manages' }),
    );

    selectAssociation();
    fireEvent.keyDown(globalThis, { key: 'Delete' });
    expect(currentModel(diagramRef).relationships.some(({ id }) => id === created!.id)).toBe(false);

    undo(diagramRef);
    expect(currentModel(diagramRef).relationships).toContainEqual(
      expect.objectContaining({ id: created!.id, label: 'manages' }),
    );
  });

  it('updates documentation from the class and relationship editors', () => {
    const { container, diagramRef } = renderEditingDiagram();

    fireEvent.click(classBox('Person'));
    fireEvent.change(screen.getAllByLabelText('Documentation').at(-1)!, {
      target: { value: 'A person in the organization.' },
    });
    expect(currentModel(diagramRef).classes.find(({ id }) => id === 'Person')?.documentation)
      .toBe('A person in the organization.');

    connectClasses('Person', 'Employee');
    const relationHitLines = container.querySelectorAll('[data-rel-hit-line]');
    fireEvent.click(relationHitLines[relationHitLines.length - 1]);
    fireEvent.change(screen.getAllByLabelText('Documentation').at(-1)!, {
      target: { value: 'The employee associated with this person.' },
    });
    expect(currentModel(diagramRef).relationships.find(({ type }) => type === 'association')?.documentation)
      .toBe('The employee associated with this person.');
  });
});
