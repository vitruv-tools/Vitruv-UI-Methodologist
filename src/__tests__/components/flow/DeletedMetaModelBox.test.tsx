import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { NodeProps } from 'reactflow';

vi.mock('reactflow', async () => {
  const actual = await vi.importActual<any>('reactflow');
  return { ...actual, Handle: ({ type }: any) => <div data-testid={`rf-handle-${type}`} /> };
});

import { DeletedMetaModelBox } from '../../../components/flow/DeletedMetaModelBox';
import type { DeletedMetaModelNodeData } from '../../../components/flow/flowCanvasCollaboration';

function renderBox(data: DeletedMetaModelNodeData, extra: Partial<NodeProps<DeletedMetaModelNodeData>> = {}) {
  const props = { id: 'deleted-metamodel-4', data, ...extra } as NodeProps<DeletedMetaModelNodeData>;
  return render(<DeletedMetaModelBox {...props} />);
}

describe('DeletedMetaModelBox', () => {
  it('shows the deleted metamodel with its name, greyed out with a red border', () => {
    renderBox({ sourceId: 4, name: 'Seat' });

    const card = screen.getByRole('img', { name: 'Seat metamodel, deleted' });
    expect(card).toHaveTextContent('Seat');
    expect(card).toHaveTextContent('Deleted');
    expect(card.style.border).toContain('rgb(220, 38, 38)');
    expect(card.style.background).toBe('rgb(229, 231, 235)');
  });

  it('has no menu for a user who may only look', () => {
    renderBox({ sourceId: 4, name: 'Seat' });

    fireEvent.click(screen.getByRole('img', { name: 'Seat metamodel, deleted' }));
    fireEvent.contextMenu(screen.getByRole('img', { name: 'Seat metamodel, deleted' }));

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers Restore and Delete permanently to a user who may change the project, and no Open UML', () => {
    const actions = { onRestore: vi.fn(), onRequestDeletePermanently: vi.fn() };
    renderBox({ sourceId: 4, name: 'Seat', actions });

    const card = screen.getByRole('button', { name: /Seat metamodel, deleted/ });
    // Clickable even inside a React Flow node whose pointer events are off.
    expect(card.style.pointerEvents).toBe('auto');
    fireEvent.click(card);

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Restore', 'Delete permanently']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restore' }));
    expect(actions.onRestore).toHaveBeenCalledWith(4);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.contextMenu(screen.getByRole('button', { name: /Seat metamodel, deleted/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete permanently' }));
    expect(actions.onRequestDeletePermanently).toHaveBeenCalledWith(4, 'Seat');
  });

  it('opens no menu at the end of a drag', () => {
    const actions = { onRestore: vi.fn(), onRequestDeletePermanently: vi.fn() };
    renderBox({ sourceId: 4, name: 'Seat', actions });
    const card = screen.getByRole('button', { name: /Seat metamodel, deleted/ });

    // jsdom has no PointerEvent; React only looks at the type.
    const press = () => fireEvent(card, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    press();
    fireEvent.click(card, { clientX: 60, clientY: 40 });

    expect(screen.queryByRole('menu')).toBeNull();
    press();
    fireEvent.click(card, { clientX: 11, clientY: 11 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('opens no menu while it is dragged, and closes an open one', () => {
    const actions = { onRestore: vi.fn(), onRequestDeletePermanently: vi.fn() };
    const { rerender } = renderBox({ sourceId: 4, name: 'Seat', actions });
    fireEvent.click(screen.getByRole('button', { name: /Seat metamodel, deleted/ }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    rerender(<DeletedMetaModelBox {...({ id: 'deleted-metamodel-4', data: { sourceId: 4, name: 'Seat', actions }, dragging: true } as NodeProps<DeletedMetaModelNodeData>)} />);

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it.each(['Delete', 'Backspace'])('asks to delete it for good on %s, without deleting the boxes selected on the canvas', (key) => {
    const actions = { onRestore: vi.fn(), onRequestDeletePermanently: vi.fn() };
    const canvasKeys = vi.fn();
    document.addEventListener('keydown', canvasKeys);
    renderBox({ sourceId: 4, name: 'Seat', actions });
    const card = screen.getByRole('button', { name: /Seat metamodel, deleted/ });

    card.focus();
    fireEvent.keyDown(card, { key });
    expect(actions.onRequestDeletePermanently).toHaveBeenCalledWith(4, 'Seat');

    // Also while its menu is open.
    fireEvent.click(card);
    fireEvent.keyDown(screen.getByRole('menu'), { key });
    expect(actions.onRequestDeletePermanently).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(canvasKeys).not.toHaveBeenCalled();
    document.removeEventListener('keydown', canvasKeys);
  });

  it('cannot be focused or deleted by key by a user who may only look', () => {
    renderBox({ sourceId: 4, name: 'Seat' });

    expect(screen.getByRole('img', { name: 'Seat metamodel, deleted' })).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
