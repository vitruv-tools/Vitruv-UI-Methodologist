import type { MockedFunction } from 'vitest';
/* eslint-disable import/first, testing-library/no-container, testing-library/no-node-access */

vi.mock('../../../utils/ecoreToUml', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).ecoreToUmlMock());
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => {
  const actual = (await vi.importActual<any>('../../../utils/umlValidation'));
  return { ...actual, validateUmlModel: vi.fn(() => []) };
});
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());
vi.mock('../../../utils/umlClassLayout', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlClassLayoutMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';
import { validateUmlModel } from '../../../utils/umlValidation';

const validateUmlModelMock = validateUmlModel as MockedFunction<typeof validateUmlModel>;

describe('UMLDiagram status overlays', () => {
  beforeEach(() => {
    validateUmlModelMock.mockReset();
    validateUmlModelMock.mockReturnValue([
      { severity: 'error', message: 'Class names must be unique' },
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  it('shows validation feedback only while the diagram is interactive', () => {
    const { container, unmount } = renderDiagram();
    expect(container.querySelector('[data-uml-validation]'))
      .toHaveTextContent('Class names must be unique');
    unmount();

    const { container: readOnlyContainer } = renderDiagram({ interactive: false });
    expect(readOnlyContainer.querySelector('[data-uml-validation]')).not.toBeInTheDocument();
  });

  it('lists every problem and selects the class a problem is about when clicked', () => {
    const issues = Array.from({ length: 6 }, (_, i) => ({
      severity: 'warning' as const,
      message: `Problem ${i + 1}`,
      target: { kind: 'class' as const, classId: 'Person' },
    }));
    validateUmlModelMock.mockReturnValue(issues);
    const { container } = renderDiagram();
    const banner = container.querySelector('[data-uml-validation]');
    expect(banner).toHaveTextContent('Metamodel problems: 6 warnings');
    expect(banner).toHaveTextContent('Problem 6');
    expect(container.querySelector('[data-class-edit-panel]')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Problem 6/ }));
    expect(container.querySelector('[data-class-edit-panel]')).toBeInTheDocument();
  });

  it('focuses and highlights the attribute a problem is about when clicked', async () => {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });
    // Without a canvas size the zoom is too small to show the attribute rows.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    validateUmlModelMock.mockReturnValue([{
      severity: 'warning',
      message: 'Duplicate attribute',
      target: { kind: 'attribute', classId: 'Person', memberId: 'Person-0' },
    }]);
    const { container } = renderDiagram();

    fireEvent.click(screen.getByRole('button', { name: /Duplicate attribute/ }));

    await waitFor(() => {
      expect(container.querySelector('[data-uml-member="Person-0"] button')).toHaveFocus();
    });
    expect(animate.mock.contexts).toEqual([container.querySelector('[data-uml-member="Person-0"]')]);
  });

  it('opens the relationship a problem is about when clicked', () => {
    validateUmlModelMock.mockReturnValue([{
      severity: 'error',
      message: 'Wrong bounds',
      target: { kind: 'relationship', relationshipId: 'rel-inherit', classId: 'Employee' },
    }]);
    const { container } = renderDiagram();

    fireEvent.click(screen.getByRole('button', { name: /Wrong bounds/ }));

    expect(container.querySelector('[data-rel-edit-panel]')).toBeInTheDocument();
  });

  it('collapses the problem list', () => {
    const { container } = renderDiagram();
    fireEvent.click(screen.getByRole('button', { name: /Metamodel problems/ }));
    expect(container.querySelector('[data-uml-validation]')).not.toHaveTextContent('Class names must be unique');
  });
});
