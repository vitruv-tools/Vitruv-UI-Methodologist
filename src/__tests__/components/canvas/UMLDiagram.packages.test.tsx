vi.mock('../../../utils/ecoreToUml', async () => {
  const actual = await vi.importActual<typeof import('../../../utils/ecoreToUml')>('../../../utils/ecoreToUml');
  const cls = (id: string, x: number, y: number, packagePath?: string[]) => ({
    id, name: id, isAbstract: false, isInterface: false, attributes: [], operations: [], x, y,
    ...(packagePath ? { packagePath } : {}),
  });
  return {
    ...actual,
    ecoreToUml: () => ({
      classes: [
        cls('Block', 40, 40, ['blocks']),
        cls('Port', 320, 40, ['blocks', 'ports']),
        cls('System', 40, 400),
      ],
      relationships: [
        { id: 'rel-0', sourceId: 'System', targetId: 'Block', type: 'composition', label: 'blocks' },
        { id: 'rel-1', sourceId: 'System', targetId: 'Port', type: 'association', label: 'ports' },
      ],
    }),
  };
});
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import { fireEvent, screen } from '@testing-library/react';
import { fileName, scopeId } from '../../../testSupport/umlDiagram/fixtures';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

function renderedClassIds(): string[] {
  return Array.from(document.querySelectorAll('[data-uml-class-id]'))
    .map(element => element.getAttribute('data-uml-class-id')!);
}

function frames(): string[] {
  return Array.from(document.querySelectorAll('[data-uml-package-frame]'))
    .map(element => element.getAttribute('data-uml-package-frame')!);
}

describe('UMLDiagram package groups', () => {
  beforeEach(() => localStorage.clear());

  it('draws a frame for each package and sub-package', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    expect(screen.getByRole('combobox', { name: 'Grouping' })).toHaveValue('package');
    expect(frames()).toEqual(['blocks', 'blocks/ports']);
  });

  it('collapses a package into one node whose connections are bundled', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    expect(screen.getAllByTestId('uml-relation-line')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Collapse package blocks' }));

    expect(renderedClassIds()).toEqual(['System']);
    expect(frames()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Expand package blocks' })).toBeInTheDocument();
    expect(screen.getAllByTestId('uml-relation-line')).toHaveLength(1);
    expect(screen.getByText('2 relationships')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand package blocks' }));
    expect(renderedClassIds()).toEqual(['Block', 'Port', 'System']);
  });

  it('expands the package of a class found by search', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse package blocks' }));

    const search = screen.getByRole('combobox', { name: 'Find class' });
    fireEvent.change(search, { target: { value: 'Port' } });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(renderedClassIds()).toContain('Port');
  });

  it('turns grouping off and suggests arranging again after switching to clusters', () => {
    renderDiagram({ fileName, layoutScopeId: scopeId });
    const grouping = screen.getByRole('combobox', { name: 'Grouping' });

    fireEvent.change(grouping, { target: { value: 'none' } });
    expect(frames()).toEqual([]);

    fireEvent.change(grouping, { target: { value: 'cluster' } });
    expect(frames()).toHaveLength(1);
    expect(screen.getByRole('button', { name: /arrange/i }))
      .toHaveAttribute('title', 'Box sizes or groups changed: arrange all classes again');
  });
});
