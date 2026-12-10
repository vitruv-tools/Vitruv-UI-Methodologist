vi.mock('../../../utils/ecoreToUml', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).ecoreToUmlMock());
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());
vi.mock('../../../utils/umlClassLayout', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlClassLayoutMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import { createRef } from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import type { UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import { fileName, scopeId } from '../../../testSupport/umlDiagram/fixtures';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

const ATTRIBUTE_ROW = /^Attribute name: String/;

function addOperationButtons(): HTMLElement[] {
  return screen.queryAllByRole('button', { name: 'Add operation' });
}

describe('UMLDiagram level of detail', () => {
  beforeEach(() => localStorage.clear());

  it('hides operations, then all members, for the whole diagram', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    const select = screen.getByRole('combobox', { name: 'Level of detail' });

    fireEvent.change(select, { target: { value: 'attributes' } });
    expect(screen.getByRole('button', { name: ATTRIBUTE_ROW })).toBeInTheDocument();
    expect(addOperationButtons()).toHaveLength(0);

    fireEvent.change(select, { target: { value: 'names' } });
    expect(screen.queryByRole('button', { name: ATTRIBUTE_ROW })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Add attribute' })).toHaveLength(0);

    fireEvent.change(select, { target: { value: 'all' } });
    expect(screen.getByRole('button', { name: ATTRIBUTE_ROW })).toBeInTheDocument();
    expect(addOperationButtons()).toHaveLength(2);
  });

  it('keeps unsaved edits and undo history when the level of detail changes', () => {
    const ref = createRef<UMLDiagramHandle>();
    renderDiagram({ ref, fileName, layoutScopeId: scopeId });
    const classCount = ref.current!.getModel().classes.length;

    fireEvent.click(screen.getByTitle('Add class'));
    expect(ref.current!.getModel().classes).toHaveLength(classCount + 1);

    fireEvent.change(screen.getByRole('combobox', { name: 'Level of detail' }), {
      target: { value: 'names' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /^(Collapse|Expand) class / })[0]);

    expect(ref.current!.getModel().classes).toHaveLength(classCount + 1);
    expect(ref.current!.canUndo()).toBe(true);
  });

  it('highlights Arrange after the box sizes changed', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    expect(screen.getByRole('button', { name: /arrange/i }))
      .toHaveAttribute('title', 'Arrange all classes automatically (layered layout)');

    fireEvent.change(screen.getByRole('combobox', { name: 'Level of detail' }), {
      target: { value: 'names' },
    });

    expect(screen.getByRole('button', { name: /arrange/i }))
      .toHaveAttribute('title', 'Box sizes or groups changed: arrange all classes again');
  });

  it('collapses and expands a single class', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });

    fireEvent.click(screen.getByRole('button', { name: 'Collapse class Person' }));
    expect(screen.queryByRole('button', { name: ATTRIBUTE_ROW })).not.toBeInTheDocument();
    // Only the other class still shows its members.
    expect(addOperationButtons()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Expand class Person' }));
    expect(screen.getByRole('button', { name: ATTRIBUTE_ROW })).toBeInTheDocument();
  });

  it('only draws class names, then plain boxes, when zoomed out', () => {
    const ref = createRef<UMLDiagramHandle>();
    renderDiagram({ ref, fileName, layoutScopeId: scopeId });

    act(() => {
      ref.current?.zoomOut();
      ref.current?.zoomOut();
      ref.current?.zoomOut();
    });
    expect(document.querySelectorAll('[data-uml-class-overview="names"]')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: ATTRIBUTE_ROW })).not.toBeInTheDocument();

    act(() => {
      ref.current?.zoomOut();
      ref.current?.zoomOut();
      ref.current?.zoomOut();
    });
    expect(document.querySelectorAll('[data-uml-class-overview="shapes"]')).toHaveLength(2);
  });
});
