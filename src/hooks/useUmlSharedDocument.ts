import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ProjectDocument } from '../collaboration/projectDocument';
import { UmlSync, type UmlView } from '../collaboration/umlSync';
import type { UMLRelationship } from '../utils/ecoreToUml';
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
  classes: UmlDiagramClass[];
  relationships: UMLRelationship[];
  classesRef: React.MutableRefObject<UmlDiagramClass[]>;
  relationshipsRef: React.MutableRefObject<UMLRelationship[]>;
  setClasses: React.Dispatch<React.SetStateAction<UmlDiagramClass[]>>;
  setRelationships: React.Dispatch<React.SetStateAction<UMLRelationship[]>>;
  /** Lays out the classes of a diagram whose classes have no positions yet. */
  layOut: (classes: UmlDiagramClass[], relationships: UMLRelationship[]) => void;
}

/**
 * Shows a metamodel's entries in the shared document in the UML diagram, and writes every change of
 * the diagram into them right away (see {@link UmlSync}). Returns what the diagram shows: whether it
 * is loading, editable, and why not; `undefined` outside projects.
 */
export function useUmlSharedDocument({
  shared,
  classes,
  relationships,
  classesRef,
  relationshipsRef,
  setClasses,
  setRelationships,
  layOut,
}: UseUmlSharedDocumentOptions): UmlView | undefined {
  const [view, setView] = useState<UmlView | undefined>(undefined);
  const syncRef = useRef<UmlSync | null>(null);
  const layOutRef = useRef(layOut);
  layOutRef.current = layOut;
  const writableRef = useRef(shared?.writable ?? false);
  writableRef.current = shared?.writable ?? false;

  const project = shared?.project;
  const sourceId = shared?.sourceId;
  useEffect(() => {
    if (project === undefined || sourceId === undefined) {
      setView(undefined);
      return undefined;
    }
    let laidOut = false;
    const umlSync = new UmlSync(project, sourceId, {
      read: () => ({ classes: classesRef.current, relationships: relationshipsRef.current }),
      show: (next) => {
        setView(next);
        if (next.model === undefined) return;
        const nextClasses = next.model.classes.map(cls => ({ ...cls, operations: cls.operations ?? [] }));
        // The refs are what the sync reads: they must show this right away, before React renders,
        // or a change arriving meanwhile would be compared with what the diagram showed before.
        classesRef.current = nextClasses;
        relationshipsRef.current = next.model.relationships;
        setClasses(nextClasses);
        setRelationships(next.model.relationships);
        if (!laidOut && next.unplaced.length > 0) {
          // Classes without positions are laid out once; the positions are then written, unless
          // the diagram is read-only.
          laidOut = true;
          layOutRef.current(nextClasses, next.model.relationships);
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
