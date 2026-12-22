/**
 * Layout of a project's shared Yjs document (room `vsum:{id}` on the collaboration server).
 *
 * This is the frontend's copy of `src/document.ts` of vitruv-tools/Methodologist-CollaborationService,
 * which loads the document from the backend and writes it back. Keep the two in sync. This file only
 * names the parts and their values; it doesn't depend on Yjs.
 *
 * ```
 * models     metaModelId → { name, projectMetaModelId, ecoreFileId, genModelFileId, softDeleted, softDeletedVia, permanentlyDeleted? }
 * relations  key → { backendId, sourceId, targetId, reactionFileId, fineGranular, softDeleted, softDeletedVia }
 * views      key → { backendId, name, description, fileStorageId, metaModelIds, softDeleted, softDeletedVia }
 * layout     { metaModels: metaModelId → { x, y }, reactions: …, vsumCircle: { cx, cy, r }, metaModelGroups: […], other stored keys }
 * status     { writebackError, epoch, publish: { running, startedBy, latestVersion }, ruleSetsRevision }
 * ```
 *
 * - `models`, `relations` and `views` are `Y.Map`s whose values are `Y.Map`s with the fields below, so
 *   that concurrent changes of different fields are both kept. A field's value is replaced as a
 *   whole: one of two concurrent values wins.
 * - Metamodel IDs are library IDs (`sourceId` of the backend's metamodels), numbers in fields and
 *   decimal strings as keys of `models` and `layout.metaModels`.
 * - Relations and views loaded from the backend are keyed by their backend ID as a string, new ones
 *   by a new UUID. The server fills in `backendId` once it wrote a new element back.
 * - Deleting an element only sets `softDeleted`. `softDeletedVia` is the key of the metamodel whose
 *   deletion also deleted the element. The server leaves soft-deleted elements out of the writeback.
 * - Soft-deleted elements stay in the document. The backend keeps a soft-deleted metamodel as
 *   removed, with the project's copy, and so a relation deleted together with a metamodel
 *   (`softDeletedVia`); both are loaded again as soft-deleted, and restoring them brings back the
 *   backend's elements with the same IDs and copies. Other soft-deleted elements (a relation or view
 *   deleted itself) are deleted in the backend.
 * - A client deletes a soft-deleted metamodel for good by setting `permanentlyDeleted`. The next
 *   writeback deletes it in the backend, with its copy and relations, and then the server removes it
 *   and its relations from the document.
 * - Only the server writes `status`, `backendId` and the IDs of the project's copy of a metamodel
 *   (`projectMetaModelId`, `ecoreFileId`, `genModelFileId`).
 * - A change that adds a metamodel, or restores a deleted one, is written back right away, so that
 *   the backend creates the project's copy and the server can fill in its IDs for the other users.
 */

/** Top-level map of the metamodels, keyed by library metamodel ID. Values: {@link ModelFields}. */
export const MODELS = 'models';
/** Top-level map of the relations. Values: {@link RelationFields}. */
export const RELATIONS = 'relations';
/** Top-level map of the views. Values: {@link ViewFields}. */
export const VIEWS = 'views';
/** Top-level map of the canvas positions. */
export const LAYOUT = 'layout';
/** Top-level map the server reports in. Never written back. */
export const STATUS = 'status';

/** Map in {@link LAYOUT} with the positions of the metamodels, keyed by library metamodel ID. */
export const LAYOUT_META_MODELS = 'metaModels';
/** Map in {@link LAYOUT} with the reaction layouts. */
export const LAYOUT_REACTIONS = 'reactions';
/**
 * Plain value in {@link LAYOUT} with the VSUM circle ({@link VsumCircle}) in canvas coordinates. A
 * client writes it; the server keeps it like any other stored layout key.
 */
export const LAYOUT_VSUM_CIRCLE = 'vsumCircle';
/**
 * Plain value in {@link LAYOUT} with the meta model groups of the canvas (#794), a JSON array of
 * `{ id, primaryKey, memberKeys, collapsed }`. A client writes it; the server keeps it like any other
 * stored layout key, so it is saved in the project's V-SUM layout.
 */
export const LAYOUT_META_MODEL_GROUPS = 'metaModelGroups';
/** Field of {@link STATUS} with the reason of the last failed writeback, `null` if it succeeded. */
export const WRITEBACK_ERROR = 'writebackError';
/** Field of {@link STATUS} that identifies the room the document belongs to. */
export const EPOCH = 'epoch';
/**
 * Field of {@link STATUS} with the project's {@link PublishStatus}, as the backend reported it last.
 * The server loads it when the room opens and whenever a publish starts or ends; missing until then.
 */
export const PUBLISH = 'publish';
/**
 * Field of {@link STATUS} that changes whenever the backend reports that the project's constraint
 * rule sets changed: a count (1, 2, …), missing until the first change. The rule sets themselves
 * aren't in the document; a client loads them again (`GET /api/v1/vsums/{id}/rule-sets`) when the
 * value changes. Compare it for equality only: a new room (e.g. after a server restart) starts again
 * at 1. A client also loads them again when it syncs after the connection was lost, as it may have
 * missed changes meanwhile.
 */
export const RULE_SETS_REVISION = 'ruleSetsRevision';

/** Whether a publish of the project is running, and the latest published version. */
export interface PublishStatus {
  running: boolean;
  /** First and last name of the user who started the running publish; `null` if none runs. */
  startedBy: string | null;
  /** Number of the latest published version; `null` if the project has none yet. */
  latestVersion: number | null;
}

/** URL parameter in which a client sends the {@link EPOCH} of its document when it connects. */
export const EPOCH_PARAM = 'epoch';
/**
 * WebSocket close code with which the server closes the connection of a client whose document
 * belongs to an earlier room of the project that is no longer kept. The client must start again with
 * a new, empty document. Changes made in that document and not sent yet are lost.
 */
export const OUTDATED_DOCUMENT_CLOSE_CODE = 4409;
/**
 * WebSocket close code with which the server closes the connections of a project that was moved to
 * the trash or deleted. Changes that weren't written back are lost. A connection to a project the
 * backend doesn't have is refused with it too, until the project is restored from the trash, so
 * clients shouldn't reconnect on their own.
 */
export const PROJECT_REMOVED_CLOSE_CODE = 4410;
/**
 * WebSocket close code with which the server closes the connections of a user who is no longer a
 * member of the project, and refuses a connection of a user without access. Changes not sent yet
 * are lost. Clients must not reconnect on their own.
 */
export const ACCESS_REVOKED_CLOSE_CODE = 4403;
/**
 * WebSocket close code with which the server refuses a connection without an access token, or with
 * one the backend doesn't accept (e.g. an expired one). Clients renew the token and connect again;
 * if it is still refused, the user has to sign in again.
 *
 * The server refuses a connection by accepting it and closing it right away: browsers can read
 * close codes, but not the status of a rejected handshake. Codes from `4400` to `4499` make the
 * provider stop reconnecting. After `4500` (unexpected error) and `4503` (the backend failed or the
 * project could not be loaded), it reconnects with a growing delay.
 */
export const UNAUTHORIZED_CLOSE_CODE = 4401;

/** Fields every element has. */
export interface SoftDeletable {
  softDeleted: boolean;
  /** Key of the metamodel whose deletion also deleted this element; `null` if deleted itself. */
  softDeletedVia: string | null;
}

/** Fields of a metamodel (a `Y.Map` in {@link MODELS}). */
export interface ModelFields extends SoftDeletable, CopyFields {
  /** Name of the metamodel in this project. */
  name: string;
  /**
   * Set by a client on a soft-deleted metamodel to delete it for good. The server deletes it in the
   * backend and then removes it from the document. Absent otherwise.
   */
  permanentlyDeleted?: boolean;
}

/**
 * IDs of the project's own copy of a metamodel, which the backend makes when the metamodel is
 * written back. Every member of the project may read the copy's files, unlike those of the library
 * metamodel, which only its owner may read. Set by the server when it loads the project and after
 * each writeback, always as the backend has them: `null` until a new metamodel is written back. A
 * removed metamodel keeps them, since the backend keeps its copy. A client adds a metamodel without
 * them.
 */
export interface CopyFields {
  /** ID of the copy (`id` in `/details`). */
  projectMetaModelId: number | null;
  /** ID of the copy's ecore file. */
  ecoreFileId: number | null;
  /** ID of the copy's genmodel file, `null` if it has none. */
  genModelFileId: number | null;
}

/** Fields of a relation between two metamodels (a `Y.Map` in {@link RELATIONS}). */
export interface RelationFields extends SoftDeletable {
  /** ID of the relation in the backend; `null` until the server wrote a new relation back. */
  backendId: number | null;
  /** Library ID of the source metamodel. */
  sourceId: number;
  /** Library ID of the target metamodel. */
  targetId: number;
  /** ID of the relation's reaction file, if it has one. */
  reactionFileId: number | null;
  /**
   * Element-level mappings as plain JSON objects with the fields of the backend's
   * `FineGranularMetaModelRelationRequest`. The array is replaced as a whole.
   */
  fineGranular: Record<string, unknown>[];
}

/** Fields of a view (a `Y.Map` in {@link VIEWS}). */
export interface ViewFields extends SoftDeletable {
  /** ID of the view in the backend; `null` until the server wrote a new view back. */
  backendId: number | null;
  /** Name of the view, unique within the project. */
  name: string;
  /**
   * Description of the view. Stored as a Y.Text so concurrent edits of different characters are
   * both kept. Read back as a string.
   */
  description: string;
  /** ID of the NeoJoin file that defines the view; `null` until that file exists. */
  fileStorageId: number | null;
  /** Library IDs of the metamodels the view uses. The array is replaced as a whole. */
  metaModelIds: number[];
}

/** A position on the canvas. */
export interface Position {
  x: number;
  y: number;
}

/** The VSUM circle the metamodels are kept in, in canvas coordinates; the same for all users. */
export interface VsumCircle {
  cx: number;
  cy: number;
  r: number;
}

/** The values `softDeleted` and `softDeletedVia` of an element that isn't deleted. */
export const NOT_DELETED: SoftDeletable = { softDeleted: false, softDeletedVia: null };
