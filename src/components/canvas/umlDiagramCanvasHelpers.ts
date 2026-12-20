import type React from 'react';
import type { UMLRelationship } from '../../utils/ecoreToUml';
import type { MetaModelSaveMetadata } from '../../utils/saveMetaModelEcore';
import { umlClassLayoutKey, type UmlPositionMap } from '../../utils/umlLayoutStorage';
import type { UmlDiagramClass } from './umlDiagramTypes';

/** Helpers of the UML diagram canvas that do not depend on component state. */

/** Scrolling over an edit panel or banner scrolls it instead of moving the canvas. */
export function isCanvasWheelTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  return !target.closest(
    '[data-class-edit-panel], [data-rel-edit-panel], [data-uml-validation], [data-uml-toolbar]',
  );
}

export function isEmptyCanvasTarget(target: HTMLElement): boolean {
  return !target.closest('[data-classbox]')
    && !target.closest('[data-rel-hit-line]')
    && !target.closest('[data-rel-direction-marker]')
    && !target.closest('[data-uml-toolbar]')
    && !target.closest('[data-uml-minimap]')
    && !target.closest('[data-rel-edit-panel]')
    && !target.closest('[data-class-edit-panel]')
    && !target.closest('[data-uml-connect-banner]')
    && !target.closest('[data-uml-validation]')
    && !target.closest('[data-uml-package-frame-label]')
    && !target.closest('[data-uml-package-node]')
    && !target.closest('[data-uml-collapse-toggle]');
}

/**
 * A field of an open inline edit in a class box (name, type, visibility,
 * documentation), or an "Add attribute" / "Add operation" button. Pressing one
 * must not save and close the open edit: the button saves it itself on click.
 */
export function isClassBoxEditControl(target: EventTarget | null): boolean {
  return target instanceof Element
    && Boolean(target.closest('[data-classbox]'))
    && Boolean(target.closest('input, select, textarea, [data-uml-add-member]'));
}

/** Clicks on the diagram itself (canvas, classes, connections) set where Ctrl/Cmd+V pastes. */
export function isPastePositionTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !target.closest(
    '[data-uml-toolbar], [data-uml-minimap], [data-class-edit-panel], [data-rel-edit-panel], '
      + '[data-uml-connect-banner], [data-uml-validation]',
  );
}

/** `library` persists to the metamodel library API; `workspace` persists to the project's copy via `persistWorkspaceEcore`. */
export type UmlDiagramSaveTarget = 'library' | 'workspace';

export interface UmlDiagramSaveContext {
  metaModelId: string;
  ecoreFileId: number;
  modelName: string;
  /** Defaults to `library` (Model Library / drawer). Canvas UML uses `workspace`. */
  saveTarget?: UmlDiagramSaveTarget;
  /**
   * `workspace` only: stores the serialized ecore in the project's copy. Rejects to keep the changes
   * unsaved. May return the file id of the project's copy when saving gave it a new one.
   */
  persistWorkspaceEcore?: (ecoreContent: string) => Promise<{ ecoreFileId?: number } | undefined>;
  /** Passed to library save so relink works when GET /meta-models/{id} is unavailable. */
  metaModelMetadata?: MetaModelSaveMetadata;
  onSaved?: (result: { ecoreContent: string; ecoreFileId: number }) => void;
  onError?: (message: string) => void;
}

export function getDiagramCursor(panning: boolean, connectMode: boolean): React.CSSProperties['cursor'] {
  if (panning) return 'grabbing';
  if (connectMode) return 'crosshair';
  return 'default';
}

export const SAVE_MESSAGE_DURATION_MS = 4000;

/** True when a class was moved (or added) since the positions were last saved. */
export function hasMovedClasses(classes: UmlDiagramClass[], savedPositions: UmlPositionMap): boolean {
  return classes.some(classItem => {
    // Positions are stored by class name, because a class id is new every time the file is read.
    const saved = savedPositions[umlClassLayoutKey(classItem)] ?? savedPositions[classItem.id];
    return saved?.x !== classItem.x || saved?.y !== classItem.y;
  });
}

export function getSaveButtonTitle(
  hasUnsavedChanges: boolean,
  hasSemanticChanges: boolean,
  saveContext: UmlDiagramSaveContext,
): string {
  if (!hasUnsavedChanges) return 'No unsaved changes';
  if (!hasSemanticChanges) return 'Save class positions';
  if (saveContext.saveTarget === 'workspace') return 'Save changes to project';
  return 'Save metamodel changes';
}

export async function saveWorkspaceEcore(
  saveContext: UmlDiagramSaveContext,
  ecoreContent: string,
): Promise<{ ecoreContent: string; ecoreFileId: number }> {
  // Never report "saved" when nothing was written, or the edit is lost when the project closes.
  if (!saveContext.persistWorkspaceEcore) {
    throw new Error('This model cannot be saved to the project.');
  }
  const persisted = await saveContext.persistWorkspaceEcore(ecoreContent);
  return { ecoreContent, ecoreFileId: persisted?.ecoreFileId ?? saveContext.ecoreFileId };
}

/** The patch that swaps source and target of a relationship, with their multiplicities. */
export function swappedRelationshipEnds(rel: UMLRelationship): Partial<UMLRelationship> {
  return {
    sourceId: rel.targetId,
    targetId: rel.sourceId,
    sourceMultiplicity: rel.targetMultiplicity,
    targetMultiplicity: rel.sourceMultiplicity,
  };
}
