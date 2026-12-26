import React, { useState } from 'react';
import { mappingKey, type ClassCorrespondence } from '../../utils/correspondences';
import {
  CORRESPONDENCE_ARROW_LENGTH,
  CORRESPONDENCE_BOX_HEIGHT,
  CORRESPONDENCE_LABEL_LINE_HEIGHT,
  CORRESPONDENCE_LABEL_PADDING,
  CORRESPONDENCE_TITLE_Y,
  type CorrespondenceColumn,
  type CorrespondenceLayout,
  type CorrespondenceLink,
} from '../../utils/correspondenceLayout';
import { NOT_EXPORTED } from '../../utils/svgExport';

/*
 * Colours are written as `var(--name, #light)`, since an exported file gets the light ones,
 * see svgFileContent. The fallbacks are the values of the light theme in styles/theme.css.
 */
const BACKGROUND = 'var(--v-surface, #ffffff)';
const TITLE = 'var(--v-text, #0f172a)';
const BOX_BACKGROUND = 'var(--v-uml-box-bg, #ffffff)';
const BOX_BORDER = 'var(--v-uml-edge, #0c436e)';
const BOX_TEXT = 'var(--v-uml-box-text, #0f172a)';
const UNCONNECTED_BORDER = 'var(--v-uml-box-border, #cbd5e1)';
const UNCONNECTED_TEXT = 'var(--v-uml-box-text-muted, #64748b)';
const LINE = 'var(--v-uml-edge, #0c436e)';
const ACTIVE = '#049484';
const DIAGRAM_FONT = "ui-sans-serif, system-ui, 'Segoe UI', Roboto, Arial, sans-serif";
/** Wide enough to click a line without aiming. */
const HIT_WIDTH = 18;
const ARROW_HALF_WIDTH = 5;

interface CorrespondenceDiagramProps {
  layout: CorrespondenceLayout;
  /** The line whose reactions are being chosen from. */
  selectedId?: string;
  onSelect: (correspondence: ClassCorrespondence) => void;
  svgRef?: React.Ref<SVGSVGElement>;
}

const Column: React.FC<{ column: CorrespondenceColumn }> = ({ column }) => (
  <g>
    <text
      x={column.x + column.width / 2}
      y={CORRESPONDENCE_TITLE_Y}
      textAnchor="middle"
      fontSize={15}
      fontWeight={700}
      fill={TITLE}
    >
      {column.title}
    </text>
    {column.boxes.map(box => (
      <g key={box.className}>
        <title>{box.className}</title>
        <rect
          x={column.x}
          y={box.y}
          width={column.width}
          height={CORRESPONDENCE_BOX_HEIGHT}
          rx={3}
          fill={BOX_BACKGROUND}
          stroke={box.connected ? BOX_BORDER : UNCONNECTED_BORDER}
          strokeWidth={box.connected ? 1.5 : 1}
        />
        <text
          x={column.x + column.width / 2}
          y={box.y + CORRESPONDENCE_BOX_HEIGHT / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={13}
          fontWeight={box.connected ? 600 : 400}
          fontStyle={box.isAbstract ? 'italic' : 'normal'}
          fill={box.connected ? BOX_TEXT : UNCONNECTED_TEXT}
        >
          {box.text}
        </text>
      </g>
    ))}
  </g>
);

/** An arrowhead whose tip touches a box; lines always reach the boxes horizontally. */
function arrowHead(tip: { x: number; y: number }, pointsRight: boolean): string {
  const back = tip.x + (pointsRight ? -CORRESPONDENCE_ARROW_LENGTH : CORRESPONDENCE_ARROW_LENGTH);
  return `M ${tip.x},${tip.y} L ${back},${tip.y - ARROW_HALF_WIDTH} L ${back},${tip.y + ARROW_HALF_WIDTH} Z`;
}

function linkDescription({ correspondence }: CorrespondenceLink): string {
  const reactions = correspondence.mappings
    .map(mapping => `${mapping.label} (${mapping.description})`)
    .join('\n');
  return `${correspondence.leftClass} ↔ ${correspondence.rightClass}\n${reactions}`;
}

const Link: React.FC<{ link: CorrespondenceLink; selected: boolean; onSelect: () => void }> = ({
  link,
  selected,
  onSelect,
}) => {
  const [pointed, setPointed] = useState(false);
  const { correspondence, label } = link;
  const active = pointed || selected;
  const textX = label.x + label.width / 2;

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${correspondence.leftClass} and ${correspondence.rightClass}: ${
        correspondence.mappings.map(mapping => mapping.label).join(', ')}`}
      style={{ cursor: 'pointer', outline: 'none' }}
      onClick={onSelect}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onSelect();
      }}
      onMouseEnter={() => setPointed(true)}
      onMouseLeave={() => setPointed(false)}
      onFocus={() => setPointed(true)}
      onBlur={() => setPointed(false)}
    >
      <title>{linkDescription(link)}</title>
      <path {...NOT_EXPORTED} d={link.path} fill="none" stroke="transparent" strokeWidth={HIT_WIDTH} />
      {active && (
        <path {...NOT_EXPORTED} d={link.path} fill="none" stroke={ACTIVE} strokeOpacity={0.35} strokeWidth={7} />
      )}
      <path d={link.path} fill="none" stroke={LINE} strokeWidth={1.5} />
      {link.arrowAtStart && <path d={arrowHead(link.start, false)} fill={LINE} />}
      {link.arrowAtEnd && <path d={arrowHead(link.end, true)} fill={LINE} />}
      <rect
        x={label.x}
        y={label.y}
        width={label.width}
        height={label.height}
        rx={6}
        fill={BACKGROUND}
        stroke={LINE}
        strokeWidth={1}
      />
      {active && (
        <rect
          {...NOT_EXPORTED}
          x={label.x}
          y={label.y}
          width={label.width}
          height={label.height}
          rx={6}
          fill="none"
          stroke={ACTIVE}
          strokeWidth={2.5}
        />
      )}
      {correspondence.mappings.map((mapping, index) => (
        <text
          key={mappingKey(mapping)}
          x={textX}
          y={label.y + CORRESPONDENCE_LABEL_PADDING + (index + 0.5) * CORRESPONDENCE_LABEL_LINE_HEIGHT}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          fill={BOX_TEXT}
        >
          {label.lines[index]}
        </text>
      ))}
    </g>
  );
};

/**
 * The classes of two meta models side by side, with a line for each two that reactions connect
 * (#813). It is one SVG, so that exactly what is shown can be exported.
 */
export const CorrespondenceDiagram: React.FC<CorrespondenceDiagramProps> = ({
  layout,
  selectedId,
  onSelect,
  svgRef,
}) => (
  <svg
    ref={svgRef}
    width={layout.width}
    height={layout.height}
    viewBox={`0 0 ${layout.width} ${layout.height}`}
    fontFamily={DIAGRAM_FONT}
    style={{ display: 'block', margin: '0 auto', flexShrink: 0 }}
    aria-label={`Corresponding classes of ${layout.left.title} and ${layout.right.title}`}
    data-testid="correspondence-diagram"
  >
    <rect width={layout.width} height={layout.height} fill={BACKGROUND} />
    {layout.links.map(link => (
      <Link
        key={link.correspondence.id}
        link={link}
        selected={link.correspondence.id === selectedId}
        onSelect={() => onSelect(link.correspondence)}
      />
    ))}
    <Column column={layout.left} />
    <Column column={layout.right} />
  </svg>
);
