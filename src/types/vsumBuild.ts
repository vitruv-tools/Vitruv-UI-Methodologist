import type { VsumDetails } from './vsum';

/** Part of the VSUM a build problem was found in. */
export type BuildProblemSource =
  | 'METAMODEL'
  | 'REACTIONS'
  | 'CONSTRAINTS'
  | 'VIEWS'
  | 'INFRASTRUCTURE'
  | 'INTERNAL';

/** One problem the backend reports for a failed VSUM build or export. */
export interface BuildProblem {
  source: BuildProblemSource;
  /** File name as uploaded. */
  file?: string;
  /** Platform file id (metamodel or reaction file) when the backend could resolve it. */
  fileId?: number;
  /** 1-based line in the uploaded file. */
  line?: number;
  /** 1-based column in the uploaded file. */
  column?: number;
  message: string;
  /** Source line plus a caret line, meant to be shown in a monospace font. */
  excerpt?: string;
  /** What to change to fix the problem. */
  hint?: string;
  /** Number of further errors the backend left out because they follow from this one. */
  hiddenFollowUpErrors?: number;
}

/**
 * Error codes of failed VSUM builds and exports known to this UI. Response fields stay typed as
 * `string` so codes the backend adds later still pass through.
 */
export type VsumBuildErrorCode =
  | 'VSUM_INPUT_ERROR'
  | 'VSUM_METAMODEL_ERROR'
  | 'VSUM_REACTIONS_ERROR'
  | 'VSUM_BUILD_FAILED'
  | 'VSUM_BUILD_UNAVAILABLE'
  | 'VSUM_INTERNAL_ERROR'
  | 'VSUM_BUILD_TIMEOUT';

/** Error body of the synchronous VSUM endpoints (exports, build requests). */
export interface VsumBuildErrorResponse {
  timestamp?: string;
  error?: string;
  message?: string;
  path?: string;
  errorCode?: string;
  problems?: BuildProblem[];
}

export type VsumBuildStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

/** State of one asynchronous VSUM build (`/api/v1/vsums/{id}/builds`). */
export interface VsumBuildResponse {
  id: number;
  vsumId: number;
  status: VsumBuildStatus;
  fingerprint?: string;
  forced?: boolean;
  /** Whether the JAR of this build can still be downloaded. */
  artifactAvailable?: boolean;
  errorMessage?: string | null;
  errorCode?: string;
  problems?: BuildProblem[];
  /**
   * Names of the constraint rule sets the build was made with; absent if they are not known, e.g.
   * for builds of a published version.
   */
  constraintRuleSets?: string[] | null;
  requestedBy?: string;
  createdAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
}

/** A published version of a VSUM (`GET /api/v1/vsums/{id}/versions/latest`). */
export interface VsumVersionResponse {
  /** Version number, counted per VSUM: 1, 2, 3, … */
  number: number;
  /** The successful build this version was published from; the downloads read its artifact. */
  buildId: number;
  /** Email of the user who published it. */
  createdBy?: string;
  createdAt?: string;
}

/**
 * What a published version looks like on the canvas
 * (`GET /api/v1/vsums/{id}/versions/latest/content`). The file ids in `project` refer to the
 * version's own copies, which members can read like any other file of the project.
 */
export interface VsumVersionContentResponse {
  number: number;
  /** Email of the user who published it. */
  createdBy?: string;
  createdAt?: string;
  /** The project as `GET /api/v1/vsums/{id}/details` returned it when it was published. */
  project: VsumDetails & { layout?: unknown };
  /** The project's rule sets at publish time, as `GET /api/v1/vsums/{id}/rule-sets` returns them. */
  ruleSets: unknown[];
}

/** Result of the background validation (`GET /api/v1/vsums/{id}/validation`). */
export interface VsumValidationResponse {
  valid?: boolean;
  problems?: BuildProblem[];
  validatedAt?: string;
}

/** A failed build or export, reduced to what the UI shows. */
export interface BuildFailure {
  errorCode?: string;
  /** Plain-text message; shown when there are no structured problems. */
  message: string;
  problems: BuildProblem[];
}
