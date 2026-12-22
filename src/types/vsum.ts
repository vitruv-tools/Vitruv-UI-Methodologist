export interface Vsum {
  id: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  removedAt?: string | null;
  /** Current user's access role when returned from list APIs */
  role?: string;
  roleEn?: string;
  /** Project owner (may be returned on shared-project list items) */
  ownerFirstName?: string;
  ownerLastName?: string;
  ownerEmail?: string;
}

export interface VsumMetaModelRef {
  id: number;
  name: string;
  /** Free-form version string. Each version is its own library row. Defaults to `"1.0"` when omitted on create. */
  version?: string;
  description: string;
  domain: string;
  sourceId: number;
  keyword: string[];
  createdAt: string;
  updatedAt: string;
  removedAt?: string | null;
  ecoreFileId: number;
  genModelFileId: number;
}

export interface VsumMetaModelRelation {
  id: number;
  sourceId: number;
  targetId: number;
  reactionFileId?: number | null;
  reactionFileStorageId?: number | null;
  /** Fine-granular (EObject-level) relations returned by VSUM details GET. */
  fineGranularMetaModelRelationSet?: import('./FineGranularMetaModelRelation').EditableFineGranularMetaModelRelation[];
  /** Alias some backend responses use instead of `fineGranularMetaModelRelationSet`. */
  fineGranularMetaModelRelations?: import('./FineGranularMetaModelRelation').EditableFineGranularMetaModelRelation[];
}

export interface VsumViewModelRef {
  id?: number;
  sourceId?: number | null;
  name?: string;
}

/** A NeoJoin view returned by VSUM `/details`. */
export interface VsumView {
  id: number;
  name?: string | null;
  description?: string | null;
  fileStorageId: number;
  createdAt?: string;
  assignedModels?: VsumViewModelRef[];
}

export interface VsumDetails extends Vsum {
  metaModels: VsumMetaModelRef[];
  metaModelsRelation?: VsumMetaModelRelation[];
  /** NeoJoin views stored for the VSUM; the build turns each one into a view type. */
  views?: VsumView[];
  /** Free-form diagram layout the backend keeps for the project; holds the meta model groups. */
  layout?: Record<string, unknown> | null;
}

export interface ApiResponse<T> {
  data: T;
  message: string;
}


