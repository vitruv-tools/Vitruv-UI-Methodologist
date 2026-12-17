vi.mock('../../../utils/ecoreToUml', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).ecoreToUmlMock());
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlElkLayout', () => ({ computeUmlElkLayout: vi.fn() }));

import { createRef } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { UMLDiagramHandle } from '../../../components/canvas/UMLDiagram';
import { computeUmlElkLayout } from '../../../utils/umlElkLayout';
import { saveUmlLayout } from '../../../utils/umlLayoutStorage';
import { loadUmlEdgeRoutes } from '../../../utils/umlEdgeRoutes';
import { fileName, scopeId, SIMPLE_ECORE } from '../../../testSupport/umlDiagram/fixtures';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

const mockedLayout = vi.mocked(computeUmlElkLayout);

const saveContext = {
  metaModelId: '1',
  ecoreFileId: 42,
  modelName: 'simple',
};

/** Simple model: Employee inherits from Person (see mockFactories). */
function layoutResult(childY: number) {
  return {
    positions: new Map([['Person', { x: 40, y: 40 }], ['Employee', { x: 40, y: childY }]]),
    routes: new Map([['rel-inherit', [{ x: 135, y: childY }, { x: 135, y: 160 }]]]),
    groups: [],
  };
}

function classBoxWrapper(classId: string): HTMLElement {
  return document.querySelector(`[data-uml-class-id="${classId}"]`) as HTMLElement;
}

describe('UMLDiagram automatic layout', () => {
  beforeEach(() => {
    localStorage.clear();
    mockedLayout.mockReset();
  });

  it('lays out a diagram without saved positions on load without making it dirty', async () => {
    mockedLayout.mockResolvedValue(layoutResult(300));
    renderDiagram({ fileName, layoutScopeId: scopeId, saveContext });

    await waitFor(() => expect(mockedLayout).toHaveBeenCalled());
    const [nodes] = mockedLayout.mock.calls[0];
    expect(nodes.map(node => node.id)).toEqual(['Person', 'Employee']);
    await waitFor(() => {
      const person = classBoxWrapper('Person').style.top;
      const employee = classBoxWrapper('Employee').style.top;
      expect(parseFloat(employee) - parseFloat(person)).toBe(260);
    });
    expect(screen.getByTitle('No unsaved changes')).toBeDisabled();
  });

  it('keeps saved positions and does not lay out again', async () => {
    saveUmlLayout(scopeId, fileName, {
      Person: { x: 40, y: 40 },
      Employee: { x: 280, y: 40 },
    });
    renderDiagram({ fileName, layoutScopeId: scopeId, saveContext });

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedLayout).not.toHaveBeenCalled();
  });

  it('arranges on request as an undoable change and saves the routes with the positions', async () => {
    saveUmlLayout(scopeId, fileName, {
      Person: { x: 40, y: 40 },
      Employee: { x: 280, y: 40 },
    });
    const ref = createRef<UMLDiagramHandle>();
    renderDiagram({ ref, fileName, layoutScopeId: scopeId, saveContext });
    mockedLayout.mockResolvedValue(layoutResult(400));

    fireEvent.click(screen.getByRole('button', { name: /arrange/i }));

    await waitFor(() => expect(screen.getByTitle('Save class positions')).toBeEnabled());
    expect(classBoxWrapper('Employee').style.left).toBe(classBoxWrapper('Person').style.left);

    act(() => ref.current?.undo());
    expect(parseFloat(classBoxWrapper('Employee').style.left))
      .toBeGreaterThan(parseFloat(classBoxWrapper('Person').style.left));
    act(() => ref.current?.redo());

    await act(async () => {
      await ref.current?.save();
    });
    expect(Object.keys(loadUmlEdgeRoutes(scopeId, fileName))).toEqual([
      'inheritance|Employee|Person|',
    ]);
  });

  it('shows an error when the layout fails', async () => {
    saveUmlLayout(scopeId, fileName, { Person: { x: 40, y: 40 }, Employee: { x: 280, y: 40 } });
    renderDiagram({ fileName, layoutScopeId: scopeId });
    mockedLayout.mockRejectedValue(new Error('worker crashed'));

    fireEvent.click(screen.getByRole('button', { name: /arrange/i }));

    expect(await screen.findByText('Could not arrange the diagram. worker crashed')).toBeInTheDocument();
  });
});
