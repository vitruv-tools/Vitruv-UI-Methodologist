import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ProjectDocument } from '../collaboration/projectDocument';
import { UmlSync, type UmlView } from '../collaboration/umlSync';
import type { UMLRelationship } from '../utils/ecoreToUml';
import { applyUmlDiagramLayout } from '../utils/umlClassLayout';
import { applyLayoutToUmlClasses, hasSavedUmlLayout } from '../utils/umlLayoutStorage';
import type { UmlDiagramClass } from '../components/canvas/umlDiagramTypes';

/** A metamodel of a project whose UML diagram is the project's shared document. */
export interface UmlSharedDocument {
  project: ProjectDocument;
  /** Library ID of the metamodel (`sourceId`). */
  sourceId: number;
  /** Whether this user may change it now: not a viewer, and the project is available. */
  writable: boolean;
}

export interface UseUmlSharedDocumentOptions {
  /** `undefined` outside projects: the diagram then shows its ecore file, as before. */
  shared: UmlSharedDocument | undefined;
  /** Where this browser keeps the class positions, as for a diagram opened from its file. */
  layoutScopeId: string;
  fileName: string | undefined;
  classes: UmlDiagramClass[];
  relationships: UMLRelationship[];
  classesRef: React.RefObject<UmlDiagramClass[]>;
  relationshipsRef: React.RefObject<UMLRelationship[]>;
  setClasses: React.Dispatch<React.SetStateAction<UmlDiagramClass[]>>;
  setRelationships: React.Dispatch<React.SetStateAction<UMLRelationship[]>>;
  /** Called when the diagram is shown the first time, and this browser has positions for it. */
  onLoadedWithSavedLayout: () => void;
  /** Called when the diagram is shown the first time without positions: it should be laid out. */
  onLoadedWithoutLayout: (classes: UmlDiagramClass[], relationships: UMLRelationship[]) => void;
}

/**
 * Shows a metamodel's entries in the shared document in the UML diagram, and writes every change of
 * the diagram into them right away (see {@link UmlSync}). Class positions stay this browser's own:
 * a class keeps where it is shown, and one that arrives gets its saved position, or the one opening
 * the metamodel's file would give it. Returns what the diagram shows: whether it is loading,
 * editable, and why not; `undefined` outside projects.
 */
export function useUmlSharedDocument({
  shared,
  layoutScopeId,
  fileName,
  classes,
  relationships,
  classesRef,
  relationshipsRef,
  setClasses,
  setRelationships,
  onLoadedWithSavedLayout,
  onLoadedWithoutLayout,
}: UseUmlSharedDocumentOptions): UmlView | undefined {
  const [view, setView] = useState<UmlView | undefined>(undefined);
  const syncRef = useRef<UmlSync | null>(null);
  const onLoadedRef = useRef({ onLoadedWithSavedLayout, onLoadedWithoutLayout });
  onLoadedRef.current = { onLoadedWithSavedLayout, onLoadedWithoutLayout };
  const writableRef = useRef(shared?.writable ?? false);
  writableRef.current = shared?.writable ?? false;
  const layoutRef = useRef({ layoutScopeId, fileName });
  layoutRef.current = { layoutScopeId, fileName };

  const project = shared?.project;
  const sourceId = shared?.sourceId;
  useEffect(() => {
    if (project === undefined || sourceId === undefined) {
      setView(undefined);
      return undefined;
    }
    let loaded = false;
    const umlSync = new UmlSync(project, sourceId, {
      read: () => ({ classes: classesRef.current, relationships: relationshipsRef.current }),
      show: (next) => {
        setView(next);
        if (next.model === undefined) return;
        const { layoutScopeId: scope, fileName: file } = layoutRef.current;
        const nextClasses = placed(next.model.classes, next.model.relationships, classesRef.current, scope, file);
        // The refs are what the sync reads: they must show this right away, before React renders,
        // or a change arriving meanwhile would be compared with what the diagram showed before.
        classesRef.current = nextClasses;
        relationshipsRef.current = next.model.relationships;
        setClasses(nextClasses);
        setRelationships(next.model.relationships);
        if (!loaded) {
          loaded = true;
          if (file !== undefined && hasSavedUmlLayout(scope, file)) {
            onLoadedRef.current.onLoadedWithSavedLayout();
          } else {
            onLoadedRef.current.onLoadedWithoutLayout(nextClasses, next.model.relationships);
          }
        }
      },
    }, writableRef.current);
    syncRef.current = umlSync;
    umlSync.start();
    return () => {
      umlSync.stop();
      syncRef.current = null;
    };
  }, [project, sourceId, classesRef, relationshipsRef, setClasses, setRelationships]);

  const writable = shared?.writable ?? false;
  useEffect(() => {
    syncRef.current?.setWritable(writable);
  }, [writable]);

  // Every change of the diagram is written right away; the sync writes only what differs.
  useEffect(() => {
    syncRef.current?.pushLocalChanges();
  }, [classes, relationships]);

  return view;
}

/**
 * The classes of the document with this browser's positions: where a class is shown now, else its
 * saved position, else where opening the metamodel's file would put it.
 */
function placed(
  classes: UmlDiagramClass[],
  relationships: UMLRelationship[],
  shown: UmlDiagramClass[],
  layoutScopeId: string,
  fileName: string | undefined,
): UmlDiagramClass[] {
  const initial = classes.map(cls => ({ ...cls, operations: cls.operations ?? [] }));
  applyUmlDiagramLayout(initial, relationships);
  const saved = fileName ? applyLayoutToUmlClasses(layoutScopeId, fileName, initial) : initial;
  const shownById = new Map(shown.map(cls => [cls.id, cls]));
  return saved.map(cls => {
    const current = shownById.get(cls.id);
    return current ? { ...cls, x: current.x, y: current.y } : cls;
  });
}
