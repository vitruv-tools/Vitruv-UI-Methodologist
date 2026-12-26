import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Edge, Node } from 'reactflow';
import { getActiveVsumDetailsStore, hasActiveVsumDetailsStore } from '../../store/ActiveVsumDetails';
import type { EditableVsumMetaModelRelation } from '../../types/EditableVsumDetails';
import {
  buildCorrespondenceOverview,
  findRelatedMetaModels,
  mappingKey,
  metaModelLabel,
  readCorrespondenceMetaModel,
  type ClassCorrespondence,
  type CorrespondenceMapping,
  type CorrespondenceMetaModel,
  type CorrespondenceOverview,
  type RelatedMetaModels,
} from '../../utils/correspondences';
import { layoutCorrespondences } from '../../utils/correspondenceLayout';
import { downloadBlobAsFile, downloadTextAsFile } from '../../utils/downloadFile';
import { svgFileContent, svgToPng } from '../../utils/svgExport';
import { ActionButton } from '../ui/ActionButton';
import {
  APP_FONT,
  largeModalPanelStyle,
  modalCloseButtonStyle,
  modalPanelFooterStyle,
  modalPanelHeaderStyle,
  modalPanelToolbarStyle,
} from '../ui/sharedStyles';
import { modalBackdropStyle, modalDialogShellStyle, useModalBodyLock } from '../ui/modalUtils';
import { CorrespondenceDiagram } from './CorrespondenceDiagram';

/** A low-code reaction to open, with the meta models it goes from and to. */
export interface OpenedMapping {
  mapping: CorrespondenceMapping;
  from: CorrespondenceMetaModel;
  to: CorrespondenceMetaModel;
}

interface CorrespondenceModalProps {
  /** The canvas's nodes and edges; the overview offers all meta models that are related there. */
  nodes: Node[];
  edges: Edge[];
  /** The related meta models to start with, see {@link findRelatedMetaModels}. */
  initialRelationId?: string;
  onOpenMapping: (opened: OpenedMapping) => void;
  /** Opens the reactions file of a relation, given the id of its edge on the canvas. */
  onOpenReactionsFile: (edgeId: string) => void;
  onClose: () => void;
}

const NO_RELATIONS: EditableVsumMetaModelRelation[] = [];
const neverChanges = () => () => undefined;

/** The relations of the open project, with those other users add while the overview is open. */
function useStoredRelations(): EditableVsumMetaModelRelation[] {
  const store = useMemo(() => (hasActiveVsumDetailsStore() ? getActiveVsumDetailsStore() : null), []);
  return useSyncExternalStore(
    store?.subscribe ?? neverChanges,
    () => store?.getState().metaModelsRelation ?? NO_RELATIONS,
  );
}

/** Reads a box's classes again only when its Ecore file or name changes, not when it is moved. */
function useMetaModel(node: Node | undefined): CorrespondenceMetaModel | undefined {
  const { fileContent, nsUri } = node?.data ?? {};
  const name = node && metaModelLabel(node);
  return useMemo(
    () => node && readCorrespondenceMetaModel(node),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node?.id, fileContent, nsUri, name],
  );
}

const relationTitle = ({ left, right }: RelatedMetaModels) => `${metaModelLabel(left)} ↔ ${metaModelLabel(right)}`;

function fileNameFor({ left, right }: CorrespondenceOverview, extension: string): string {
  const safe = (name: string) => name.replaceAll(/[^\p{L}\p{N}._-]+/gu, '-');
  return `correspondences-${safe(left.name)}-${safe(right.name)}.${extension}`;
}

const noticeStyle: React.CSSProperties = {
  ...modalPanelToolbarStyle,
  fontSize: 13,
  color: 'var(--v-text-secondary)',
};

/** What the diagram can't show, so that nobody takes a missing line for a missing reaction. */
const Notices: React.FC<{
  overview: CorrespondenceOverview;
  fileEdges: Array<{ id: string; title: string }>;
  onOpenReactionsFile: (edgeId: string) => void;
}> = ({ overview, fileEdges, onOpenReactionsFile }) => {
  const { correspondences, unresolved } = overview;
  const missing = unresolved.map(mapping => `${mapping.label} (${mapping.description})`).join(', ');
  return (
    <>
      {correspondences.length === 0 && (
        <div style={noticeStyle} role="status">No low-code reaction connects classes of these meta-models yet.</div>
      )}
      {unresolved.length > 0 && (
        <div style={{ ...noticeStyle, color: 'var(--v-warning-text)', background: 'var(--v-warning-bg)' }} role="status">
          {`Not shown, because a class is no longer in its meta-model: ${missing}`}
        </div>
      )}
      {fileEdges.length > 0 && (
        <div style={noticeStyle}>
          <span>Reactions written in the reactions file are not shown here yet.</span>
          {fileEdges.map(edge => (
            <ActionButton key={edge.id} size="sm" variant="ghost" onClick={() => onOpenReactionsFile(edge.id)}>
              {`Open ${edge.title}`}
            </ActionButton>
          ))}
        </div>
      )}
    </>
  );
};

/** Several reactions connect the clicked classes: which one should be opened? */
const MappingChoice: React.FC<{
  correspondence: ClassCorrespondence;
  onOpen: (mapping: CorrespondenceMapping) => void;
}> = ({ correspondence, onOpen }) => (
  <div style={{ ...modalPanelFooterStyle, justifyContent: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
    <span style={{ fontSize: 13, color: 'var(--v-text-secondary)' }}>
      {`${correspondence.leftClass} ↔ ${correspondence.rightClass}, open:`}
    </span>
    {correspondence.mappings.map(mapping => (
      <ActionButton
        key={mappingKey(mapping)}
        size="sm"
        title={mapping.description}
        onClick={() => onOpen(mapping)}
      >
        {mapping.label}
      </ActionButton>
    ))}
  </div>
);

/**
 * Overview of which class corresponds to which class of a related meta model (#813). Clicking a line
 * opens the low-code configuration of its reaction.
 */
export const CorrespondenceModal: React.FC<CorrespondenceModalProps> = ({
  nodes,
  edges,
  initialRelationId,
  onOpenMapping,
  onOpenReactionsFile,
  onClose,
}) => {
  const [relationId, setRelationId] = useState(initialRelationId);
  const [chosenId, setChosenId] = useState<string>();
  const [showUnconnected, setShowUnconnected] = useState(true);
  const [exportError, setExportError] = useState<string>();
  const svgRef = useRef<SVGSVGElement>(null);
  const relations = useStoredRelations();

  const related = useMemo(() => findRelatedMetaModels(nodes, edges, relations), [nodes, edges, relations]);
  const current = related.find(entry => entry.id === relationId) ?? related[0];
  const left = useMetaModel(current?.left);
  const right = useMetaModel(current?.right);
  const overview = useMemo(
    () => (left && right ? buildCorrespondenceOverview(left, right, relations) : undefined),
    [left, right, relations],
  );
  const layout = useMemo(
    () => (overview ? layoutCorrespondences(overview, { showUnconnected }) : undefined),
    [overview, showUnconnected],
  );
  const chosen = overview?.correspondences.find(({ id, mappings }) => id === chosenId && mappings.length > 1);

  const fileEdges = edges
    .filter(edge => edge.type === 'reactions' && edge.data?.reactionFileId != null && current
      && [current.left.id, current.right.id].includes(edge.source)
      && [current.left.id, current.right.id].includes(edge.target))
    .map(edge => ({
      id: edge.id,
      title: edge.source === current?.left.id
        ? `${left?.name} → ${right?.name}`
        : `${right?.name} → ${left?.name}`,
    }));

  useModalBodyLock(true);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const openMapping = (mapping: CorrespondenceMapping) => {
    if (!left || !right) return;
    const [from, to] = mapping.direction === 'leftToRight' ? [left, right] : [right, left];
    onOpenMapping({ mapping, from, to });
  };

  const handleSelect = (correspondence: ClassCorrespondence) => {
    if (correspondence.mappings.length === 1) openMapping(correspondence.mappings[0]);
    else setChosenId(correspondence.id);
  };

  const exportAs = async (format: 'svg' | 'png') => {
    if (!svgRef.current || !overview || !layout) return;
    setExportError(undefined);
    const content = svgFileContent(svgRef.current);
    if (format === 'svg') {
      downloadTextAsFile(content, fileNameFor(overview, 'svg'), 'image/svg+xml;charset=utf-8');
      return;
    }
    try {
      downloadBlobAsFile(await svgToPng(content, layout), fileNameFor(overview, 'png'));
    } catch (error) {
      console.error('Failed to export the correspondences as PNG', error);
      setExportError('The PNG file could not be created. Try exporting as SVG.');
    }
  };

  return (
    <dialog open aria-label="Correspondences" style={modalDialogShellStyle} onClose={onClose} onCancel={onClose}>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        style={{ ...modalBackdropStyle, position: 'absolute' }}
      />
      <div style={{ ...largeModalPanelStyle, width: '92vw', maxWidth: 1400, height: '88vh', maxHeight: 'none' }}>
        <div style={modalPanelHeaderStyle}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', fontFamily: APP_FONT, color: 'var(--v-text)' }}>
            <span style={{ fontWeight: 700, fontSize: 16 }}>Correspondences</span>
            {related.length > 1 ? (
              <select
                aria-label="Related meta-models"
                value={current?.id}
                onChange={event => {
                  setRelationId(event.target.value);
                  setChosenId(undefined);
                }}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--v-border)',
                  background: 'var(--v-input-bg)',
                  color: 'var(--v-text)',
                  fontSize: 13,
                }}
              >
                {related.map(entry => <option key={entry.id} value={entry.id}>{relationTitle(entry)}</option>)}
              </select>
            ) : (
              current && <span style={{ fontSize: 14 }}>{relationTitle(current)}</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, color: 'var(--v-text-secondary)' }}>
              <input
                type="checkbox"
                checked={showUnconnected}
                onChange={event => setShowUnconnected(event.target.checked)}
              />
              Show classes without reactions
            </label>
            <ActionButton size="sm" disabled={!layout} onClick={() => { void exportAs('png'); }}>Export PNG</ActionButton>
            <ActionButton size="sm" disabled={!layout} onClick={() => { void exportAs('svg'); }}>Export SVG</ActionButton>
            <button type="button" onClick={onClose} style={modalCloseButtonStyle} title="Close" aria-label="Close correspondences">
              ✕
            </button>
          </div>
        </div>
        {exportError && (
          <div role="alert" style={{ ...noticeStyle, color: 'var(--v-danger-text)', background: 'var(--v-danger-bg)' }}>
            {exportError}
          </div>
        )}
        {overview && <Notices overview={overview} fileEdges={fileEdges} onOpenReactionsFile={onOpenReactionsFile} />}
        <div className="themed-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12 }}>
          {layout ? (
            <CorrespondenceDiagram layout={layout} selectedId={chosen?.id} onSelect={handleSelect} svgRef={svgRef} />
          ) : (
            <p style={{ color: 'var(--v-text-muted)', textAlign: 'center' }}>
              No meta-models on the canvas are related any more.
            </p>
          )}
        </div>
        {chosen && <MappingChoice correspondence={chosen} onOpen={openMapping} />}
      </div>
    </dialog>
  );
};
