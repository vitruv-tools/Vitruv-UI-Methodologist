vi.mock('../../../utils/ecoreToUml', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).ecoreToUmlMock());
vi.mock('../../../utils/saveMetaModelEcore', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).saveMetaModelEcoreMock());
vi.mock('../../../utils/umlValidation', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlValidationMock());
vi.mock('../../../components/canvas/UMLDiagramMinimap', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramMinimapMock());
vi.mock('../../../utils/umlDiagramGeometry', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlDiagramGeometryMock());
vi.mock('../../../utils/umlClassLayout', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlClassLayoutMock());
vi.mock('../../../utils/umlLayoutStorage', async () => (await import('../../../testSupport/umlDiagram/mockFactories')).umlLayoutStorageMock());

import { screen } from '@testing-library/react';
import { renderDiagram } from '../../../testSupport/umlDiagram/renderUtils';

// Mirrors the private BW/boxH constants in UMLDiagram.tsx for the fixed "Employee -> Person"
// inheritance relationship used by the default (SIMPLE_ECORE) mock model. See mockFactories.ts.
const BW = 190;
const NAME_H = 36;
const ATTR_ROW = 22;
const ATTR_PAD = 10;
const ADD_BTN_H = 22;
const METH_H = 26;

function boxH(attributeCount: number): number {
  const ah = attributeCount * ATTR_ROW + ATTR_PAD + ADD_BTN_H;
  const oh = ADD_BTN_H; // no operations
  const mh = Math.max(METH_H, oh);
  return NAME_H + 1 + ah + 1 + mh;
}

/** Same algorithm as UMLDiagram.tsx's private edgePt(): where a box's border intersects the line to a point. */
function edgePt(bx: number, by: number, h: number, tx: number, ty: number) {
  const cx = bx + BW / 2;
  const cy = by + h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const hw = BW / 2;
  const hh = h / 2;
  const t = Math.abs(dx) * hh > Math.abs(dy) * hw ? hw / Math.abs(dx) : hh / Math.abs(dy);
  return { x: cx + dx * t, y: cy + dy * t };
}

function parseLeftTop(style: CSSStyleDeclaration): { left: number; top: number } {
  return { left: parseFloat(style.left), top: parseFloat(style.top) };
}

function parseMarkerTranslate(style: string): { x: number; y: number } {
  // e.g. "translate(-50%, -50%) translate(123.45px, 67.8px) rotate(0deg)"
  const match = style.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*rotate/);
  if (!match) throw new Error(`Could not parse marker transform: ${style}`);
  return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
}

describe('UMLDiagram direction marker anchoring', () => {
  it('puts the tip of the inheritance triangle on the class-box edge, outside the box', () => {
    const { container } = renderDiagram();

    const personBox = screen.getByText('Person').closest('[data-classbox]');
    const employeeBox = screen.getByText('Employee').closest('[data-classbox]');
    expect(personBox).toBeTruthy();
    expect(employeeBox).toBeTruthy();

    const personWrapper = personBox!.parentElement as HTMLElement;
    const employeeWrapper = employeeBox!.parentElement as HTMLElement;
    const person = parseLeftTop(personWrapper.style);
    const employee = parseLeftTop(employeeWrapper.style);

    // Employee (source) --inheritance--> Person (target); the triangle anchors on the
    // 'end' side, i.e. at Person's edge facing Employee.
    const personH = boxH(1); // Person has 1 attribute ("name")
    const employeeH = boxH(0); // Employee has 0 attributes
    const expected = edgePt(
      person.left, person.top, personH,
      employee.left + BW / 2, employee.top + employeeH / 2,
    );

    const marker = container.querySelector('[data-rel-direction-marker]');
    expect(marker).toBeTruthy();
    const actual = parseMarkerTranslate((marker as HTMLElement).style.transform);

    // The triangle's center sits half a triangle (9px) in front of the box, so its tip
    // touches the border instead of reaching into the box.
    const fromX = employee.left + BW / 2;
    const fromY = employee.top + employeeH / 2;
    const length = Math.hypot(expected.x - fromX, expected.y - fromY);
    const tipX = actual.x + ((expected.x - fromX) / length) * 9;
    const tipY = actual.y + ((expected.y - fromY) / length) * 9;
    expect(tipX).toBeCloseTo(expected.x, 1);
    expect(tipY).toBeCloseTo(expected.y, 1);
  });
});
