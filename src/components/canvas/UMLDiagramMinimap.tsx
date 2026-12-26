import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UML_CLASS_BOX_WIDTH } from './umlDiagramClassMetrics';
import {
  fitMinimapContent,
  minimapToContent,
  type MinimapBox,
  type MinimapFit,
} from '../../utils/umlMinimapFit';

const NAME_H = 36;
const STEREO_H = 54;
const ATTR_ROW = 22;
const ATTR_PAD = 10;
const ADD_BTN_H = 22;
const METH_H = 26;

export const UML_MINIMAP_WIDTH = 220;
export const UML_MINIMAP_HEIGHT = 150;
/** Above this many relationships the lines only blur the overview, so they are left out. */
export const UML_MINIMAP_MAX_EDGES = 150;
const MIN_VIEWPORT_SIZE = 4;
/** Boxes of large diagrams are drawn at least this big, so the overview never looks empty. */
const MIN_BOX_WIDTH = 3;
const MIN_BOX_HEIGHT = 2.5;

export interface UMLDiagramMinimapClass {
  id: string;
  x: number;
  y: number;
  isAbstract: boolean;
  isInterface: boolean;
  attributes: ReadonlyArray<unknown>;
}

/** A relationship line as drawn in the diagram, in the same coordinates as the boxes. */
export interface UMLDiagramMinimapEdge {
  id: string;
  points: ReadonlyArray<{ x: number; y: number }>;
}

function minimapBoxH(c: UMLDiagramMinimapClass): number {
  const nh = c.isAbstract || c.isInterface ? STEREO_H : NAME_H;
  return nh + 1 + c.attributes.length * ATTR_ROW + ATTR_PAD + ADD_BTN_H + 1 + METH_H;
}

export interface UMLDiagramMinimapProps<C extends UMLDiagramMinimapClass> {
  classes: C[];
  /** Lines from box border to box border, with their bend points, as the diagram draws them. */
  edges?: UMLDiagramMinimapEdge[];
  offsetX: number;
  offsetY: number;
  vx: number;
  vy: number;
  vscale: number;
  containerRef: React.RefObject<HTMLElement | null>;
  onViewportChange: (vx: number, vy: number) => void;
  /** Height of a class box as shown in the diagram; defaults to the full box. */
  getBoxHeight?: (classItem: C) => number;
}

interface MinimapContentProps {
  boxes: MinimapBox[];
  edges: UMLDiagramMinimapEdge[];
  fit: MinimapFit;
}

/**
 * Class boxes and relationships of the overview. Memoized: panning only moves the viewport
 * rectangle, so large diagrams are not redrawn on every scroll step.
 */
const MinimapContent = memo(({ boxes, edges, fit }: MinimapContentProps) => {
  const mapX = (x: number) => (x - fit.minX) * fit.scale + fit.dx;
  const mapY = (y: number) => (y - fit.minY) * fit.scale + fit.dy;
  const shownEdges = edges.length <= UML_MINIMAP_MAX_EDGES ? edges : [];
  return (
    <g data-uml-minimap-content>
      {shownEdges.map(edge => (
        <polyline
          key={edge.id}
          data-uml-minimap-edge={edge.id}
          points={edge.points.map(point => `${mapX(point.x)},${mapY(point.y)}`).join(' ')}
          fill="none"
          stroke="var(--v-text-muted)"
          strokeOpacity={0.45}
          strokeWidth={0.6}
        />
      ))}
      {boxes.map(box => {
        const w = Math.max(MIN_BOX_WIDTH, box.w * fit.scale);
        const h = Math.max(MIN_BOX_HEIGHT, box.h * fit.scale);
        return (
          <rect
            key={box.id}
            data-uml-minimap-class={box.id}
            x={mapX(box.x)}
            y={mapY(box.y)}
            width={w}
            height={h}
            // The edge color is visible in both themes, also for boxes only 2px wide.
            fill="var(--v-uml-edge, #0c436e)"
            fillOpacity={w > 6 ? 0.22 : 0.85}
            stroke={w > 6 ? 'var(--v-uml-edge, #0c436e)' : 'none'}
            strokeWidth={0.6}
            rx={Math.min(1.5, w / 4)}
          />
        );
      })}
    </g>
  );
});
MinimapContent.displayName = 'MinimapContent';

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Overview of the whole diagram with the visible area marked; click or drag to pan. */
export function UMLDiagramMinimap<C extends UMLDiagramMinimapClass>({
  classes,
  edges = [],
  offsetX,
  offsetY,
  vx,
  vy,
  vscale,
  containerRef,
  onViewportChange,
  getBoxHeight = minimapBoxH,
}: Readonly<UMLDiagramMinimapProps<C>>) {
  const mapRef = useRef<HTMLButtonElement>(null);
  const containerSize = useElementSize(containerRef);

  const boxes = useMemo<MinimapBox[]>(() => classes.map(c => ({
    id: c.id,
    x: c.x + offsetX,
    y: c.y + offsetY,
    w: UML_CLASS_BOX_WIDTH,
    h: getBoxHeight(c),
  })), [classes, offsetX, offsetY, getBoxHeight]);

  const fit = useMemo(
    () => fitMinimapContent(boxes, UML_MINIMAP_WIDTH, UML_MINIMAP_HEIGHT),
    [boxes],
  );

  const panToMapPoint = useCallback((clientX: number, clientY: number) => {
    const mapEl = mapRef.current;
    if (!mapEl || containerSize.width <= 0) return;
    const rect = mapEl.getBoundingClientRect();
    const content = minimapToContent(fit, clientX - rect.left, clientY - rect.top);
    onViewportChange(
      containerSize.width / 2 - content.x * vscale,
      containerSize.height / 2 - content.y * vscale,
    );
  }, [containerSize, fit, onViewportChange, vscale]);

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    panToMapPoint(e.clientX, e.clientY);
    const onMove = (ev: MouseEvent) => panToMapPoint(ev.clientX, ev.clientY);
    const onUp = () => {
      globalThis.removeEventListener('mousemove', onMove);
      globalThis.removeEventListener('mouseup', onUp);
    };
    globalThis.addEventListener('mousemove', onMove);
    globalThis.addEventListener('mouseup', onUp);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const step = { ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32] }[e.key];
    if (!step) return;
    e.preventDefault();
    onViewportChange(vx + step[0], vy + step[1]);
  };

  if (classes.length === 0) return null;

  const viewportRect = containerSize.width > 0 && containerSize.height > 0
    ? {
        x: (-vx / vscale - fit.minX) * fit.scale + fit.dx,
        y: (-vy / vscale - fit.minY) * fit.scale + fit.dy,
        w: Math.max(MIN_VIEWPORT_SIZE, (containerSize.width / vscale) * fit.scale),
        h: Math.max(MIN_VIEWPORT_SIZE, (containerSize.height / vscale) * fit.scale),
      }
    : null;

  return (
    <button
      ref={mapRef}
      type="button"
      data-uml-minimap
      aria-label="Diagram overview — click or drag to pan"
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      style={{
        position: 'absolute',
        left: 10,
        bottom: 10,
        width: UML_MINIMAP_WIDTH,
        height: UML_MINIMAP_HEIGHT,
        display: 'block',
        margin: 0,
        padding: 0,
        background: 'var(--v-surface)',
        border: '1px solid var(--v-border)',
        borderRadius: 'var(--v-radius-control)',
        boxShadow: 'var(--v-card-shadow)',
        overflow: 'hidden',
        zIndex: 5,
        cursor: 'crosshair',
        pointerEvents: 'auto',
      }}
    >
      <svg width={UML_MINIMAP_WIDTH} height={UML_MINIMAP_HEIGHT} style={{ display: 'block' }} aria-hidden="true">
        <MinimapContent boxes={boxes} edges={edges} fit={fit} />
        {viewportRect && (
          <rect
            data-uml-minimap-viewport
            x={viewportRect.x}
            y={viewportRect.y}
            width={viewportRect.w}
            height={viewportRect.h}
            fill="color-mix(in srgb, var(--v-brand) 5%, transparent)"
            stroke="var(--v-brand)"
            strokeWidth={1.25}
            rx={2}
            pointerEvents="none"
          />
        )}
      </svg>
    </button>
  );
}
