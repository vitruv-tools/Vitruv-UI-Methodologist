import { act, renderHook } from '@testing-library/react';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { useLocalUmlPresence, useRemoteUmlPresence } from '../../collaboration/useUmlPresence';

const newAwareness = () => new Awareness(new Y.Doc());

describe('useRemoteUmlPresence', () => {
  it('is empty without awareness', () => {
    const { result } = renderHook(() => useRemoteUmlPresence(null, 12));
    expect(result.current).toEqual({ cursors: [], editing: [] });
  });

  it('follows the other users in this metamodel', () => {
    const awareness = newAwareness();
    const { result } = renderHook(() => useRemoteUmlPresence(awareness, 12));

    act(() => {
      awareness.states.set(7, {
        user: { name: 'Ahmed Ibrahim', color: '#3cb44b' },
        umlCursor: { metaModelId: 12, x: 1, y: 2 },
        umlEditing: { metaModelId: 12, classifierId: 'car', field: 'class' },
      });
      awareness.emit('change', [{ added: [7], updated: [], removed: [] }, 'test']);
    });

    expect(result.current.cursors).toMatchObject([{ clientId: 7, initials: 'AI', x: 1, y: 2 }]);
    expect(result.current.editing).toMatchObject([{ clientId: 7, classifierId: 'car', field: 'class' }]);
  });
});

describe('useLocalUmlPresence', () => {
  it('publishes the cursor and takes it away when the panel unmounts', () => {
    const awareness = newAwareness();
    const { result, unmount } = renderHook(() => useLocalUmlPresence(awareness, 'Ahmed', 12));

    act(() => result.current.move({ x: 5, y: 6 }));
    expect((awareness.getLocalState() as { umlCursor: unknown }).umlCursor).toEqual({
      metaModelId: 12, x: 5, y: 6,
    });

    unmount();
    expect((awareness.getLocalState() as { umlCursor: unknown }).umlCursor).toBeNull();
    expect((awareness.getLocalState() as { umlEditing: unknown }).umlEditing).toBeNull();
  });
});
