import React from 'react';
import type { ConnectionFailure, ConnectionStatus } from '../../collaboration/projectConnection';
import type { CollaborationState } from '../../collaboration/useCanvasCollaboration';

export interface CollaborationStatusProps {
  status: ConnectionStatus;
  /** Whether the project is loaded into the shared document. */
  synced: boolean;
  /** Why the server couldn't write the last changes back; `null` if it could. */
  writebackError: string | null;
  /** Why the connection stopped for good, if it did. */
  failure: ConnectionFailure | null;
  /** The project could not be joined: it can be looked at, but not changed. */
  unavailable?: boolean;
}

type Tone = 'warning' | 'error';

/** What the user is told when the open project was moved to the trash or deleted. */
export const PROJECT_REMOVED_MESSAGE =
  'This project was moved to the trash or deleted. Changes that were not saved yet are lost.';

/** What the user is told when they have no access to the open project anymore (close code `4403`). */
export const ACCESS_REVOKED_MESSAGE =
  'You no longer have access to this project. Changes that were not saved yet are lost.';

/**
 * What the user is told when the collaboration server doesn't accept their sign-in, also after it
 * was renewed (close code `4401`). Signing in again reloads the project, without the changes the
 * server didn't get.
 */
export const SIGNED_OUT_MESSAGE =
  'Your sign-in has expired, so your changes can no longer be saved. Sign in again to go on; changes '
  + 'made since the connection was lost are not saved.';

/**
 * What the user is told when the connection came back, but the server no longer had the project
 * open, so the changes made meanwhile could not be applied (close code `4409`).
 */
export const OFFLINE_CHANGES_LOST_MESSAGE =
  'The changes you made while the connection was lost could not be applied: the server no longer had '
  + 'the project open, so it was opened again as it was last saved. Please make those changes again.';

/**
 * What the user is told while the connection is lost. The changes stay in this tab only, and the
 * server keeps the project open for a while after everyone left it, but not across a restart.
 */
export const CONNECTION_LOST_MESSAGE =
  'Connection lost. Changes you make now stay in this tab and are sent when it is back, if the server '
  + 'still has the project open then. It keeps a project open for up to a day after everyone left it, '
  + 'but not across a restart.';

const TONES: Record<Tone, { background: string; color: string; border: string }> = {
  warning: { background: '#fff8e1', color: '#7a5200', border: '#f0c24b' },
  error: { background: '#fdecea', color: '#8a1f17', border: '#e57373' },
};

/**
 * Tells the user what live collaboration is doing when it isn't working as it should: the
 * connection is lost, the server couldn't save the changes, or the project can't be kept in sync.
 * There is no Save button, so this is where the user sees that changes might not be safe. It shows
 * nothing while all is well.
 */
export const CollaborationStatus: React.FC<CollaborationStatusProps> = ({
  status,
  synced,
  writebackError,
  failure,
  unavailable = false,
}) => {
  // A project that was removed, or that the user may no longer open, can't be joined either; why
  // is what the user needs to know.
  if (failure === 'removed') {
    return banner('error', 'alert', PROJECT_REMOVED_MESSAGE);
  }
  if (failure === 'revoked') {
    return banner('error', 'alert', ACCESS_REVOKED_MESSAGE);
  }
  if (failure === 'unauthorized') {
    return banner('error', 'alert', SIGNED_OUT_MESSAGE);
  }
  if (unavailable) {
    return banner(
      'error',
      'alert',
      'The collaboration server can not be reached. You can look at the project, but it can not be changed.',
    );
  }
  if (failure !== null) {
    return banner(
      'error',
      'alert',
      'This project can no longer be kept in sync with the others. Reload the page to continue.',
    );
  }
  if (status !== 'connected' || !synced) {
    return banner('warning', 'status', CONNECTION_LOST_MESSAGE);
  }
  if (writebackError !== null) {
    return banner('warning', 'status', writebackError);
  }
  return null;
};

/**
 * What the banner shows for the state of the page's collaboration, or `null` if there is no
 * banner: there is no collaboration, no connection yet, or the project is still being joined.
 */
export function collaborationStatusProps(collaboration: CollaborationState): CollaborationStatusProps | null {
  const { enabled, connection, sync, unavailable } = collaboration;
  if (!enabled || connection === null || (sync === null && !unavailable)) {
    return null;
  }
  return {
    status: connection.status,
    synced: connection.synced,
    writebackError: connection.writebackError,
    failure: connection.failure,
    unavailable,
  };
}

function banner(tone: Tone, role: 'status' | 'alert', message: string): React.ReactElement {
  const { background, color, border } = TONES[tone];
  return (
    <div
      role={role}
      style={{
        position: 'fixed',
        top: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2000,
        maxWidth: 'min(640px, 90vw)',
        padding: '8px 14px',
        borderRadius: 'var(--v-radius-control)',
        border: `1px solid ${border}`,
        background,
        color,
        fontSize: 13,
        lineHeight: 1.4,
        boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
      }}
    >
      {message}
    </div>
  );
}
