// Uses the real layout engine, which src/setupTests.ts replaces by default.
vi.unmock('../../../utils/umlElkLayout');
vi.mock('../../../utils/ecoreToUml', async () => {
  const actual = await vi.importActual<typeof import('../../../utils/ecoreToUml')>('../../../utils/ecoreToUml');
  const cls = (id: string, x: number, y: number) => ({
    id, name: id, isAbstract: false, isInterface: false, attributes: [], operations: [], x, y,
  });
  return {
    ...actual,
    ecoreToUml: () => ({
      classes: [cls('Vehicle', 40, 40), cls('Car', 40, 260), cls('Engine', 320, 260), cls('Unrelated', 600, 40)],
      relationships: [
        { id: 'rel-0', sourceId: 'Car', targetId: 'Vehicle', type: 'inheritance' },
        { id: 'rel-1', sourceId: 'Car', targetId: 'Engine', type: 'composition', label: 'engine' },
      ],
    }),
  };
});
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import { createRef } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import { fileName, scopeId } from '../../../testSupport/umlDiagram/fixtures';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

/** ELK lays out in the test thread; give it time while the full suite runs in parallel. */
const ELK_WAIT = { timeout: 10_000 };

function classWrapper(classId: string): HTMLElement | null {
  return document.querySelector(`[data-uml-class-id="${classId}"]`);
}

function renderedClassIds(): string[] {
  return Array.from(document.querySelectorAll('[data-uml-class-id]'))
    .map(element => element.getAttribute('data-uml-class-id')!);
}

/** Vertical distance between two rendered class boxes. */
function verticalGap(upperId: string, lowerId: string): number {
  return parseFloat(classWrapper(lowerId)!.style.top) - parseFloat(classWrapper(upperId)!.style.top);
}

function openFilter() {
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  return screen.getByRole('dialog', { name: 'Diagram filter' });
}

describe('UMLDiagram focus and filter', () => {
  beforeEach(() => localStorage.clear());

  it('hides relationships of a switched-off type', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    expect(screen.getAllByTestId('uml-relation-line')).toHaveLength(2);

    fireEvent.click(within(openFilter()).getByRole('checkbox', { name: 'Composition' }));
    expect(screen.getAllByTestId('uml-relation-line')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getAllByTestId('uml-relation-line')).toHaveLength(2);
  });

  it('dims everything outside the neighborhood of the hovered class', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });

    fireEvent.mouseEnter(classWrapper('Engine')!);
    expect(classWrapper('Car')).not.toHaveAttribute('data-uml-dimmed');
    expect(classWrapper('Engine')).not.toHaveAttribute('data-uml-dimmed');
    expect(classWrapper('Vehicle')).toHaveAttribute('data-uml-dimmed');
    expect(classWrapper('Unrelated')).toHaveAttribute('data-uml-dimmed');
    const dimmedLines = document.querySelectorAll('[data-rel-dimmed]');
    expect(dimmedLines).toHaveLength(1);

    fireEvent.mouseLeave(classWrapper('Engine')!);
    expect(document.querySelectorAll('[data-uml-dimmed]')).toHaveLength(0);
  });

  it('shows only the selected class and its neighbors in the focus view', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    fireEvent.click(screen.getByRole('button', { name: /Class name: Vehicle/ }));

    fireEvent.click(within(openFilter()).getByRole('button', { name: /Show only the selection/ }));
    expect(renderedClassIds().sort()).toEqual(['Car', 'Vehicle']);

    fireEvent.change(within(openFilter()).getByRole('combobox', { name: 'Focus distance' }), {
      target: { value: '2' },
    });
    expect(renderedClassIds().sort()).toEqual(['Car', 'Engine', 'Vehicle']);

    fireEvent.click(screen.getByRole('button', { name: 'Exit focus (3 of 4)' }));
    expect(renderedClassIds()).toHaveLength(4);
  });

  it('cannot start a focus view without a selection', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    expect(within(openFilter()).getByRole('button', { name: /Show only the selection/ })).toBeDisabled();
  });

  it('finds a class by name and selects it', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    const search = screen.getByRole('combobox', { name: 'Find class' });

    fireEvent.change(search, { target: { value: 'eng' } });
    fireEvent.click(screen.getByRole('option', { name: 'Engine' }));

    expect(classWrapper('Engine')!.querySelector('[data-classbox]')).toHaveAttribute('aria-selected', 'true');
    expect(search).toHaveValue('');
  });

  it('picks search results with the keyboard and leaves a focus view for hidden classes', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    fireEvent.click(screen.getByRole('button', { name: /Class name: Vehicle/ }));
    fireEvent.click(within(openFilter()).getByRole('button', { name: /Show only the selection/ }));
    expect(classWrapper('Unrelated')).toBeNull();

    const search = screen.getByRole('combobox', { name: 'Find class' });
    fireEvent.change(search, { target: { value: 'e' } });
    expect(screen.getAllByRole('option').length).toBeGreaterThan(1);
    fireEvent.change(search, { target: { value: 'unrel' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(classWrapper('Unrelated')).not.toBeNull();
    expect(classWrapper('Unrelated')!.querySelector('[data-classbox]')).toHaveAttribute('aria-selected', 'true');
  });

  it('arranges a focus view on its own without changing the saved positions', { timeout: 20_000 }, async () => {
    const ref = createRef<UMLDiagramHandle>();
    renderDiagram({ ref, fileName, layoutScopeId: scopeId });
    const modelPositions = ref.current!.getModel().classes.map(({ id, x, y }) => ({ id, x, y }));
    expect(verticalGap('Vehicle', 'Car')).toBe(220);

    fireEvent.click(screen.getByRole('button', { name: /Class name: Vehicle/ }));
    const filter = openFilter();
    fireEvent.click(within(filter).getByRole('checkbox', { name: 'Arrange focus view on its own' }));
    fireEvent.click(within(filter).getByRole('button', { name: /Show only the selection/ }));

    await waitFor(() => expect(verticalGap('Vehicle', 'Car')).not.toBe(220), ELK_WAIT);
    expect(verticalGap('Vehicle', 'Car')).toBeGreaterThan(0);
    expect(ref.current!.getModel().classes.map(({ id, x, y }) => ({ id, x, y }))).toEqual(modelPositions);
    expect(ref.current!.isDirty()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Exit focus (2 of 4)' }));
    expect(verticalGap('Vehicle', 'Car')).toBe(220);
  });
});
