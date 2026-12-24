import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { UML_LAYOUT } from '../../collaboration/document';
import { readUmlLayout, sameUmlLayout } from '../../collaboration/umlLayout';
import { addEntries } from './umlTestEntries';

describe('reading UML class positions', () => {
  it('has none while the document has no layout for the metamodel', () => {
    expect(readUmlLayout(new Y.Doc(), 12).size).toBe(0);
  });

  it('reads finite positions by classifier ID and leaves out anything else', () => {
    const doc = new Y.Doc();
    addEntries(doc, [{ id: 'car', name: 'Car' }], {
      positions: { car: { x: 10, y: 20 } },
    });
    const layout = doc.getMap(UML_LAYOUT).get('12') as Y.Map<unknown>;
    layout.set('bad', { x: 'left', y: 1 });
    layout.set('nan', { x: Number.NaN, y: 1 });

    expect([...readUmlLayout(doc, 12)]).toEqual([['car', { x: 10, y: 20 }]]);
  });

  it('compares two position maps', () => {
    const a = new Map([['car', { x: 1, y: 2 }]]);
    expect(sameUmlLayout(a, new Map([['car', { x: 1, y: 2 }]]))).toBe(true);
    expect(sameUmlLayout(a, new Map([['car', { x: 1, y: 3 }]]))).toBe(false);
    expect(sameUmlLayout(a, new Map())).toBe(false);
  });
});
