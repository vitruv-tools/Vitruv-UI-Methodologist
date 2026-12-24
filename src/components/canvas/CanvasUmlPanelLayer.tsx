import React from 'react';
import { FloatingUMLPanel } from './FloatingUMLPanel';
import type { UmlDiagramSaveContext } from './UMLDiagram';
import type { CanvasUmlPanelState } from '../../types/canvasTab';
import { canvasUmlLayoutFileName, canvasUmlLayoutScope } from '../../utils/metaModelPreview';
import type { ProjectDocument } from '../../collaboration/projectDocument';
import type { UmlSharedDocument } from '../../hooks/useUmlSharedDocument';
import type { Awareness } from 'y-protocols/awareness';

interface CanvasUmlPanelLayerProps {
  panels: CanvasUmlPanelState[];
  vsumName: string;
  activeProjectId?: number;
  topPanelId: string | null;
  panelZBase: number;
  viewOnly?: boolean;
  buildSaveContext: (panel: CanvasUmlPanelState) => UmlDiagramSaveContext | undefined;
  onClose: (panelId: string) => void;
  onFocus: (panelId: string) => void;
  onHome: () => void;
  onEcoreContentUpdated: (panelId: string, content: string) => void;
  fetchEcoreFile: (fileId: number) => Promise<string>;
  /**
   * With a collaboration server: the shared document the panels show and change (`null` while it
   * isn't available) and whether this user may change it. `undefined` without one.
   */
  collaboration?: { project: ProjectDocument | null; writable: boolean };
  awareness?: Awareness | null;
  cursorName?: string;
}

/** How a panel shows its metamodel: from the shared document, or from its file. */
function panelMode(
  panel: CanvasUmlPanelState,
  collaboration: CanvasUmlPanelLayerProps['collaboration'],
): { shared?: UmlSharedDocument; readOnly: boolean } {
  if (collaboration === undefined) return { readOnly: false };
  const sourceId = panel.metaModelSourceId ?? panel.metaModelId;
  if (collaboration.project === null || sourceId === undefined) {
    // In a project, edits are only saved through the shared document.
    return { readOnly: true };
  }
  return { shared: { project: collaboration.project, sourceId, writable: collaboration.writable }, readOnly: false };
}

export const CanvasUmlPanelLayer: React.FC<CanvasUmlPanelLayerProps> = ({
  panels,
  vsumName,
  activeProjectId,
  topPanelId,
  panelZBase,
  viewOnly = false,
  buildSaveContext,
  onClose,
  onFocus,
  onHome,
  onEcoreContentUpdated,
  fetchEcoreFile,
  collaboration,
  awareness = null,
  cursorName = 'User',
}) => (
  <>
    {panels.map((panel, idx) => {
      const { shared, readOnly } = panelMode(panel, collaboration);
      const inProject = collaboration !== undefined;
      return (
      <FloatingUMLPanel
        key={panel.id}
        id={panel.id}
        title={vsumName || panel.title}
        fileName={panel.layoutStorageKey ?? canvasUmlLayoutFileName(panel)}
        layoutScopeId={panel.layoutScopeId ?? canvasUmlLayoutScope(activeProjectId)}
        ecoreContent={panel.ecoreContent}
        saveContext={inProject ? undefined : buildSaveContext(panel)}
        shared={shared}
        viewOnly={viewOnly || readOnly}
        awareness={awareness}
        cursorName={cursorName}
        saveShortcutEnabled={!inProject}
        initialTop={panel.top}
        initialRight={panel.right}
        panelWidth={panel.width}
        panelHeight={panel.height}
        onClose={onClose}
        onFocus={onFocus}
        onHome={onHome}
        ecoreFileId={panel.ecoreFileId}
        fetchEcoreFile={fetchEcoreFile}
        onEcoreContentUpdated={content => onEcoreContentUpdated(panel.id, content)}
        zIndex={panelZBase + (topPanelId === panel.id ? panels.length : idx)}
      />
      );
    })}
  </>
);
