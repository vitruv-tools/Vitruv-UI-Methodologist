import { useEffect, useRef, useState } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import type { CursorPoint } from './cursorPresence';
import {
  readRemoteUmlCursors,
  readRemoteUmlEditing,
  UmlPresence,
  type RemoteUmlCursor,
  type RemoteUmlEditing,
  type UmlEditing,
} from './umlPresence';

export interface RemoteUmlPresence {
  cursors: RemoteUmlCursor[];
  editing: RemoteUmlEditing[];
}

const EMPTY: RemoteUmlPresence = { cursors: [], editing: [] };

/** Other users in this metamodel's UML panel, kept up to date while awareness changes. */
export function useRemoteUmlPresence(
  awareness: Awareness | null | undefined,
  metaModelId: number | undefined,
): RemoteUmlPresence {
  const [presence, setPresence] = useState<RemoteUmlPresence>(EMPTY);
  useEffect(() => {
    if (!awareness || metaModelId === undefined) {
      setPresence(EMPTY);
      return undefined;
    }
    const update = () => setPresence({
      cursors: readRemoteUmlCursors(awareness, metaModelId),
      editing: readRemoteUmlEditing(awareness, metaModelId),
    });
    update();
    awareness.on('change', update);
    return () => {
      awareness.off('change', update);
    };
  }, [awareness, metaModelId]);
  return presence;
}

export interface LocalUmlPresence {
  move(point: CursorPoint): void;
  leave(): void;
  setEditing(editing: Omit<UmlEditing, 'metaModelId'> | null): void;
}

/**
 * Publishes this user's UML cursor and editing mark for as long as the panel is open.
 * Does nothing without awareness. Both are taken away when the panel unmounts.
 */
export function useLocalUmlPresence(
  awareness: Awareness | null | undefined,
  name: string,
  metaModelId: number | undefined,
): LocalUmlPresence {
  const presence = useRef<UmlPresence | null>(null);
  useEffect(() => {
    if (!awareness || metaModelId === undefined) {
      return undefined;
    }
    const created = new UmlPresence(awareness, { name, metaModelId });
    presence.current = created;
    return () => {
      created.destroy();
      if (presence.current === created) {
        presence.current = null;
      }
    };
  }, [awareness, name, metaModelId]);
  const [local] = useState<LocalUmlPresence>(() => ({
    move: (point) => presence.current?.move(point),
    leave: () => presence.current?.leave(),
    setEditing: (editing) => presence.current?.setEditing(editing),
  }));
  return local;
}
