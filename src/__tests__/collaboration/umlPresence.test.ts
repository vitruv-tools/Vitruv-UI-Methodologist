import { describe, expect, it } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  readRemoteUmlCursors,
  readRemoteUmlEditing,
  UmlPresence,
  UML_SELECTION_FIELD,
} from '../../collaboration/umlPresence';

const awarenessPair = () => {
  const mine = new Awareness(new Y.Doc());
  return mine;
};

describe('UmlPresence', () => {
  it('publishes the metamodel cursor and takes it away on leave', () => {
    const awareness = awarenessPair();
    const presence = new UmlPresence(awareness, { name: 'Ahmed Ibrahim', metaModelId: 12 });

    presence.move({ x: 40, y: 50 });
    expect(awareness.getLocalState()).toMatchObject({
      umlCursor: { metaModelId: 12, x: 40, y: 50 },
    });

    presence.leave();
    expect((awareness.getLocalState() as { umlCursor: unknown }).umlCursor).toBeNull();
    presence.destroy();
  });

  it('publishes the selected class and the field being edited', () => {
    const awareness = awarenessPair();
    const presence = new UmlPresence(awareness, { name: 'Ahmed', metaModelId: 12 });

    presence.setEditing({ classifierId: 'car', field: UML_SELECTION_FIELD });
    expect((awareness.getLocalState() as { umlEditing: unknown }).umlEditing).toEqual({
      metaModelId: 12,
      classifierId: 'car',
      field: UML_SELECTION_FIELD,
    });

    presence.setEditing({ classifierId: 'car', memberId: 'doors', field: 'attribute' });
    expect((awareness.getLocalState() as { umlEditing: unknown }).umlEditing).toEqual({
      metaModelId: 12,
      classifierId: 'car',
      memberId: 'doors',
      field: 'attribute',
    });

    presence.setEditing(null);
    expect((awareness.getLocalState() as { umlEditing: unknown }).umlEditing).toBeNull();
    presence.destroy();
  });

  it('does not move the canvas cursor', () => {
    const awareness = awarenessPair();
    awareness.setLocalStateField('cursor', { x: 1, y: 2 });
    const presence = new UmlPresence(awareness, { name: 'Ahmed', metaModelId: 12 });

    presence.move({ x: 9, y: 8 });

    expect((awareness.getLocalState() as { cursor: unknown }).cursor).toEqual({ x: 1, y: 2 });
    presence.destroy();
  });
});

describe('reading UML presence', () => {
  it('shows only users in the same metamodel', () => {
    const awareness = awarenessPair();
    awareness.states.set(7, {
      user: { name: 'Ahmed Ibrahim', color: '#3cb44b' },
      umlCursor: { metaModelId: 12, x: 10, y: 20 },
      umlEditing: { metaModelId: 12, classifierId: 'car', field: 'class' },
    });
    awareness.states.set(8, {
      user: { name: 'Other Model', color: '#4363d8' },
      umlCursor: { metaModelId: 99, x: 1, y: 2 },
      umlEditing: { metaModelId: 99, classifierId: 'wheel', field: 'name' },
    });
    awareness.states.set(9, {
      user: { name: 'On Canvas', color: '#e6194b' },
      cursor: { x: 3, y: 4 },
      umlCursor: null,
      umlEditing: null,
    });

    expect(readRemoteUmlCursors(awareness, 12)).toEqual([
      { clientId: 7, name: 'Ahmed Ibrahim', initials: 'AI', color: '#3cb44b', x: 10, y: 20 },
    ]);
    expect(readRemoteUmlEditing(awareness, 12)).toEqual([
      {
        clientId: 7,
        name: 'Ahmed Ibrahim',
        initials: 'AI',
        color: '#3cb44b',
        metaModelId: 12,
        classifierId: 'car',
        field: 'class',
      },
    ]);
  });

  it('skips a cursor that is not in this panel', () => {
    const awareness = awarenessPair();
    awareness.states.set(7, {
      user: { name: 'A', color: '#3cb44b' },
      umlCursor: null,
    });
    expect(readRemoteUmlCursors(awareness, 12)).toEqual([]);
  });
});
