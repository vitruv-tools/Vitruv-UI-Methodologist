import { renderHook } from '@testing-library/react';
import type { Node } from 'reactflow';
import { REVEAL_MIN_ZOOM, revealNodeInViewport } from '../../../components/flow/flowCanvasReveal';
import { useWorkspaceLayoutEvents } from '../../../components/flow/useFlowCanvasEvents';

function fakeInstance(nodes: Partial<Node>[], zoom: number) {
  return {
    getNodes: vi.fn(() => nodes as Node[]),
    getViewport: vi.fn(() => ({ x: 0, y: 0, zoom })),
    setCenter: vi.fn(),
  };
}

describe('revealNodeInViewport', () => {
  it('centers the node and keeps a readable zoom', () => {
    const instance = fakeInstance([{ id: 'ecore-1', position: { x: 100, y: 200 }, width: 180, height: 80 }], 1.1);
    expect(revealNodeInViewport(instance, 'ecore-1')).toBe(true);
    expect(instance.setCenter).toHaveBeenCalledWith(190, 240, expect.objectContaining({ zoom: 1.1 }));
  });

  it('zooms in when the canvas is zoomed out too far', () => {
    const instance = fakeInstance([{ id: 'ecore-1', position: { x: 0, y: 0 } }], 0.2);
    revealNodeInViewport(instance, 'ecore-1');
    expect(instance.setCenter).toHaveBeenCalledWith(0, 0, expect.objectContaining({ zoom: REVEAL_MIN_ZOOM }));
  });

  it('uses the absolute position of nodes inside a group', () => {
    const instance = fakeInstance(
      [{ id: 'child', position: { x: 10, y: 10 }, positionAbsolute: { x: 500, y: 600 }, width: 0, height: 0 }],
      1,
    );
    revealNodeInViewport(instance, 'child');
    expect(instance.setCenter).toHaveBeenCalledWith(500, 600, expect.anything());
  });

  it('does nothing for an unknown node or without a canvas', () => {
    const instance = fakeInstance([], 1);
    expect(revealNodeInViewport(instance, 'missing')).toBe(false);
    expect(revealNodeInViewport(null, 'missing')).toBe(false);
    expect(instance.setCenter).not.toHaveBeenCalled();
  });
});

describe('useWorkspaceLayoutEvents', () => {
  it('pans to the node named in a vitruv.revealEcoreNode event', () => {
    const revealEcoreNode = vi.fn();
    const { unmount } = renderHook(() => useWorkspaceLayoutEvents({
      autoLayoutEcoreBoxes: vi.fn(),
      fitEcoreWorkspace: vi.fn(),
      revealEcoreNode,
    }));

    globalThis.dispatchEvent(new CustomEvent('vitruv.revealEcoreNode', { detail: { nodeId: 'ecore-7' } }));
    globalThis.dispatchEvent(new CustomEvent('vitruv.revealEcoreNode', { detail: {} }));
    expect(revealEcoreNode).toHaveBeenCalledTimes(1);
    expect(revealEcoreNode).toHaveBeenCalledWith('ecore-7');

    unmount();
    globalThis.dispatchEvent(new CustomEvent('vitruv.revealEcoreNode', { detail: { nodeId: 'ecore-7' } }));
    expect(revealEcoreNode).toHaveBeenCalledTimes(1);
  });
});
