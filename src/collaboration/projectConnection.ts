import { WebsocketProvider } from 'y-websocket';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  ACCESS_REVOKED_CLOSE_CODE,
  EPOCH,
  EPOCH_PARAM,
  OUTDATED_DOCUMENT_CLOSE_CODE,
  PROJECT_REMOVED_CLOSE_CODE,
  STATUS,
  UNAUTHORIZED_CLOSE_CODE,
  WRITEBACK_ERROR,
  PUBLISH,
  RULE_SETS_REVISION,
  type PublishStatus,
} from './document';
import { ProjectDocument } from './projectDocument';

/** How long the client waits at most before it tries to connect again. */
export const DEFAULT_MAX_BACKOFF_MS = 10_000;

/**
 * Starting again with a new document is the answer to `4409`. If that happens more often than this
 * within {@link RESTART_WINDOW_MS}, something is wrong and the client gives up instead of looping.
 */
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 30_000;

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/** Why the connection stopped for good. */
export type ConnectionFailure =
  /** The server kept saying that the document is outdated. */
  | 'outdated'
  /**
   * The project was moved to the trash or deleted (`4410`). The server dropped its room without
   * writing it back, so changes that weren't saved yet are lost.
   */
  | 'removed'
  /**
   * The user has no access to the project anymore (`4403`): removed from it, or refused when
   * connecting. Changes that weren't sent yet are lost.
   */
  | 'revoked'
  /**
   * The server didn't accept the access token, also after it was renewed (`4401`): the user has to
   * sign in again. Changes that weren't sent yet are lost.
   */
  | 'unauthorized'
  /** The server refused the connection in a way that connecting again can't change. */
  | 'rejected';

export interface ProjectConnectionOptions {
  /** WebSocket address of the collaboration server, e.g. `wss://host/collaboration`. */
  serverUrl: string;
  projectId: number;
  /**
   * The user's current access token. Called every time the client connects, so that a token that
   * was renewed meanwhile is used.
   */
  getToken: () => string | null;
  /**
   * Renews the token if it is about to expire. Awaited before the first connection and called when
   * a connection closes, so the next attempt has a valid token. A failure is ignored.
   */
  refreshToken?: () => Promise<unknown>;
  /**
   * Gets a new token although the current one may not have expired yet. Called after the server
   * didn't accept the token (`4401`): the backend may reject a token the client still takes for
   * valid, e.g. if the clock is off. Defaults to {@link refreshToken}. A failure is ignored.
   */
  replaceToken?: () => Promise<unknown>;
  /** Defaults to the browser's `WebSocket`. */
  WebSocketPolyfill?: typeof WebSocket;
  /** Defaults to {@link DEFAULT_MAX_BACKOFF_MS}. */
  maxBackoffMs?: number;
}

/** What a view needs to know about the connection. A new object whenever something changes. */
export interface ConnectionSnapshot {
  status: ConnectionStatus;
  /** Whether the document has what the server has: the project is loaded into it. */
  synced: boolean;
  /** Why the server couldn't write the last changes back, `null` if it could. */
  writebackError: string | null;
  /**
   * Whether someone is publishing the project and its latest published version, as the server
   * reports it; `null` until it did. The same object while the status doesn't change.
   */
  publish: PublishStatus | null;
  /**
   * Changes whenever the project's constraint rule sets changed, as the server reports it; `null`
   * until the first change. Compare it for equality only (see {@link RULE_SETS_REVISION}).
   */
  ruleSetsRevision: number | null;
  /**
   * The shared document. It is replaced when the connection starts again with a new document, which
   * is when {@link generation} changes. Everything built from the old one has to be built again.
   */
  project: ProjectDocument;
  generation: number;
  /**
   * Whether changes of the user were thrown away when the connection started again with this
   * document: they were made in the previous one while the connection was lost, and the server never
   * got them. It no longer had the room they belonged to, so they could not be applied. `false` for
   * the first document, and when nothing was lost.
   */
  lostChanges: boolean;
  failure: ConnectionFailure | null;
  /**
   * Live state of the users who are connected, such as their cursors. Nothing in it is saved. It
   * belongs to the document, so it is replaced together with it.
   */
  awareness: Awareness;
}

export interface ProjectConnection {
  getSnapshot(): ConnectionSnapshot;
  /** Calls the listener whenever the snapshot changes; returns a function that stops that. */
  subscribe(listener: () => void): () => void;
  /** Closes the connection for good. */
  destroy(): void;
}

/**
 * The provider of one project's document. It builds the URL anew every time it connects:
 *
 * - with the current token, since a connection that is made again later may need a renewed one, and
 * - with the epoch of the document, if it has one. The server takes the changes made offline from
 *   the document if it still has its room, or still keeps the document of that room after everyone
 *   left. Otherwise it closes the connection with `4409`, instead of taking the outdated document
 *   into a room that was created again since.
 */
class ProjectProvider extends WebsocketProvider {
  constructor(
    serverUrl: string,
    room: string,
    doc: Y.Doc,
    private readonly getToken: () => string | null,
    options: { WebSocketPolyfill?: typeof WebSocket; maxBackoffMs: number },
  ) {
    super(serverUrl, room, doc, {
      // Connecting only works once this class is set up, which is after this constructor.
      connect: false,
      // Other tabs would hand each other documents without asking the server about the epoch.
      disableBc: true,
      maxBackoffTime: options.maxBackoffMs,
      ...(options.WebSocketPolyfill ? { WebSocketPolyfill: options.WebSocketPolyfill } : {}),
    });
  }

  override get url(): string {
    const params = new URLSearchParams();
    const token = this.getToken();
    if (token) {
      params.set('token', token);
    }
    const epoch = this.doc.getMap(STATUS).get(EPOCH);
    if (typeof epoch === 'string' && epoch !== '') {
      params.set(EPOCH_PARAM, epoch);
    }
    const query = params.toString();
    const suffix = query === '' ? '' : '?' + query;
    return `${this.serverUrl}/${this.roomname}${suffix}`;
  }
}

/** One document and the provider that syncs it. */
interface Session {
  project: ProjectDocument;
  provider: ProjectProvider;
  /**
   * Whether the document has changes of the user that the server may not have: they were made while
   * the connection was not synced, and it has not synced since. Syncing sends the server all it is
   * missing; after that, a change is sent as it is made.
   */
  hasUnsentChanges: () => boolean;
  stop: () => void;
}

/**
 * Connects to the room of a project on the collaboration server and keeps the connection: the
 * client reconnects by itself, and starts again with a new document if the server says the old one
 * belongs to an earlier room, and once more with a renewed token if the server didn't accept the
 * token. It stops for good if the project was moved to the trash or deleted, if the user has no
 * access to it, and if the server doesn't accept the renewed token either.
 */
/** The publish status in `value`, or `null` if it isn't one (e.g. not loaded yet). */
function toPublishStatus(value: unknown): PublishStatus | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { running, startedBy, latestVersion } = value as Record<string, unknown>;
  if (
    typeof running !== 'boolean' ||
    (startedBy !== null && typeof startedBy !== 'string') ||
    (latestVersion !== null && typeof latestVersion !== 'number')
  ) {
    return null;
  }
  return { running, startedBy, latestVersion };
}

function samePublishStatus(a: PublishStatus, b: PublishStatus): boolean {
  return a.running === b.running && a.startedBy === b.startedBy && a.latestVersion === b.latestVersion;
}

export function createProjectConnection(options: ProjectConnectionOptions): ProjectConnection {
  const { serverUrl, projectId, getToken, refreshToken, WebSocketPolyfill, maxBackoffMs = DEFAULT_MAX_BACKOFF_MS } = options;
  const replaceToken = options.replaceToken ?? refreshToken;
  const listeners = new Set<() => void>();
  const restarts: number[] = [];
  let destroyed = false;
  let session: Session;
  let snapshot: ConnectionSnapshot;

  /** Calls `renew`; connecting is tried anyway if it fails, the server decides about the token. */
  const ignoringFailure = (renew: (() => Promise<unknown>) | undefined): Promise<void> =>
    Promise.resolve()
      .then(() => renew?.())
      .then(
        () => undefined,
        () => undefined,
      );
  const renewToken = () => ignoringFailure(refreshToken);

  function update(changes: Partial<ConnectionSnapshot>): void {
    const next = { ...snapshot, ...changes };
    const isChanged = (Object.keys(next) as (keyof ConnectionSnapshot)[]).some((key) => next[key] !== snapshot[key]);
    if (!isChanged || destroyed) {
      return;
    }
    snapshot = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function startSession(): Session {
    const doc = new Y.Doc();
    const project = new ProjectDocument(doc);
    const provider = new ProjectProvider(serverUrl, `vsum:${projectId}`, doc, getToken, {
      WebSocketPolyfill,
      maxBackoffMs,
    });
    const status = doc.getMap(STATUS);
    const readWritebackError = () => {
      const error = status.get(WRITEBACK_ERROR);
      return typeof error === 'string' ? error : null;
    };
    const readPublish = (): PublishStatus | null => {
      const read = toPublishStatus(status.get(PUBLISH));
      const shown = snapshot?.publish ?? null;
      return read && shown && samePublishStatus(read, shown) ? shown : read;
    };
    const readRuleSetsRevision = () => {
      const revision = status.get(RULE_SETS_REVISION);
      return typeof revision === 'number' ? revision : null;
    };
    const onStatus = () =>
      update({ writebackError: readWritebackError(), publish: readPublish(), ruleSetsRevision: readRuleSetsRevision() });
    status.observe(onStatus);

    // The provider applies what comes from the server; every other change is the user's. It is sent
    // right away only over a connection that is open and synced (as the provider sends it). A change
    // sent just before the connection broke can't be told from one the server got, so it doesn't
    // count as unsent.
    let unsent = false;
    const isSending = () => {
      const { ws } = provider;
      return provider.wsconnected && provider.synced && ws !== null && ws.readyState === ws.OPEN;
    };
    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin !== provider && !isSending()) {
        unsent = true;
      }
    };
    doc.on('update', onUpdate);

    const current: Session = { project, provider, hasUnsentChanges: () => unsent, stop: () => {} };
    // An answer from a session that was replaced meanwhile is of no interest.
    const isCurrent = () => session === current && !destroyed;

    // Whether the token was renewed because the server didn't accept it (`4401`), and no connection
    // synced since. If the server doesn't accept the renewed one either, renewing can't help.
    let renewedAfterRefusal = false;

    provider.on('status', ({ status: next }) => isCurrent() && update({ status: next }));
    provider.on('sync', (synced) => {
      if (synced) {
        unsent = false;
        renewedAfterRefusal = false;
      }
      if (isCurrent()) {
        update({ synced });
      }
    });
    provider.on('connection-close', () => {
      if (isCurrent()) {
        void renewToken();
      }
    });
    provider.on('closed', ({ code }) => {
      if (!isCurrent()) {
        return;
      }
      if (code === OUTDATED_DOCUMENT_CLOSE_CODE) {
        startAgain();
      } else if (code === PROJECT_REMOVED_CLOSE_CODE) {
        // The server refuses every new connection until the project is restored from the trash.
        giveUp('removed');
      } else if (code === ACCESS_REVOKED_CLOSE_CODE) {
        giveUp('revoked');
      } else if (code === UNAUTHORIZED_CLOSE_CODE && !renewedAfterRefusal) {
        // Most likely an expired token. The provider stopped reconnecting; connect again with a new
        // one, also if the current one looks valid here.
        renewedAfterRefusal = true;
        void ignoringFailure(replaceToken).then(() => {
          if (isCurrent()) {
            provider.connect();
          }
        });
      } else if (code === UNAUTHORIZED_CLOSE_CODE) {
        giveUp('unauthorized');
      } else {
        giveUp('rejected');
      }
    });
    current.stop = () => {
      status.unobserve(onStatus);
      doc.off('update', onUpdate);
      provider.destroy();
    };
    session = current;

    void renewToken().then(() => {
      if (isCurrent()) {
        provider.connect();
      }
    });
    return current;
  }

  /**
   * Throws the outdated document away and connects with a new, empty one. Changes of the user that
   * the server never got are thrown away with it, which the snapshot tells.
   */
  function startAgain(): void {
    const now = Date.now();
    restarts.splice(0, restarts.length, ...restarts.filter((time) => now - time < RESTART_WINDOW_MS), now);
    if (restarts.length > MAX_RESTARTS) {
      giveUp('outdated');
      return;
    }
    const previous = session;
    const generation = snapshot.generation + 1;
    const lostChanges = previous.hasUnsentChanges();
    const next = startSession();
    previous.stop();
    update({
      project: next.project,
      awareness: next.provider.awareness,
      generation,
      lostChanges,
      status: 'connecting',
      synced: false,
      writebackError: null,
      publish: null,
      ruleSetsRevision: null,
      failure: null,
    });
  }

  function giveUp(failure: ConnectionFailure): void {
    session.stop();
    update({ status: 'disconnected', synced: false, failure });
  }

  session = undefined as unknown as Session;
  const first = startSession();
  snapshot = {
    status: 'connecting',
    synced: false,
    writebackError: null,
    publish: null,
    ruleSetsRevision: null,
    project: first.project,
    awareness: first.provider.awareness,
    generation: 0,
    lostChanges: false,
    failure: null,
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      listeners.clear();
      session.stop();
    },
  };
}
