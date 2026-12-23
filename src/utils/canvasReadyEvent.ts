/**
 * Fired on `window` each time a project has loaded and its metamodels and relations are on the canvas. Hosts
 * that embed the canvas and end-to-end tests can wait for it instead of polling the DOM for nodes.
 */
export const CANVAS_READY_EVENT = 'vitruv:canvas-ready';

export interface CanvasReadyDetail {
  vsumId: number;
  /** Number of nodes on the canvas. */
  nodeCount: number;
}

export function dispatchCanvasReady(detail: CanvasReadyDetail): void {
  globalThis.dispatchEvent(new CustomEvent<CanvasReadyDetail>(CANVAS_READY_EVENT, { detail }));
}
