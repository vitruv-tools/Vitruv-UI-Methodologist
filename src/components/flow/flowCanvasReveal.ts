import type { ReactFlowInstance } from 'reactflow';

/** Panning to a node zooms in to at least this much, so the node can be read. */
export const REVEAL_MIN_ZOOM = 0.75;
const REVEAL_DURATION_MS = 450;

type RevealInstance = Pick<ReactFlowInstance, 'getNodes' | 'getViewport' | 'setCenter'>;

/**
 * Pans the canvas so that a node sits in the middle of the screen, e.g. a metamodel box that
 * was just added outside the visible area. Keeps the zoom, unless it is too small to read.
 * Returns whether the node was found.
 */
export function revealNodeInViewport(instance: RevealInstance | null, nodeId: string): boolean {
  const node = instance?.getNodes().find(candidate => candidate.id === nodeId);
  if (!instance || !node) return false;
  const position = node.positionAbsolute ?? node.position;
  const zoom = Math.max(instance.getViewport().zoom, REVEAL_MIN_ZOOM);
  instance.setCenter(
    position.x + (node.width ?? 0) / 2,
    position.y + (node.height ?? 0) / 2,
    { zoom, duration: REVEAL_DURATION_MS },
  );
  return true;
}
