import { renderHook } from '@testing-library/react';
import { useFlowCanvasKeyboardShortcuts } from '../../../components/flow/useFlowCanvasKeyboard';

describe('useFlowCanvasKeyboardShortcuts', () => {
  const renderShortcuts = (umlModalOpen: boolean) => {
    const setPendingDelete = vi.fn();
    renderHook(() => useFlowCanvasKeyboardShortcuts({
      nodes: [],
      edges: [],
      selectedFileIds: ['metamodel-box'],
      umlModalOpen,
      canUndo: false,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
      setPendingDelete,
    }));
    return setPendingDelete;
  };

  it.each(['Backspace', 'Delete'])('asks to remove the selected metamodel on %s', key => {
    const setPendingDelete = renderShortcuts(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

    expect(setPendingDelete).toHaveBeenCalledWith({ nodeIds: [], edgeIds: [], fileIds: ['metamodel-box'] });
  });

  // #776: the key deletes a class in the UML editor; it must not also remove the whole metamodel.
  it.each(['Backspace', 'Delete'])('leaves the metamodel alone on %s while the UML editor is open', key => {
    const setPendingDelete = renderShortcuts(true);

    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    document.dispatchEvent(event);

    expect(setPendingDelete).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
