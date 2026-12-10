import type React from 'react';
import { memo, useMemo } from 'react';
import { UMLClassBox } from './UMLClassBox';
import type { UmlClassDetail, UmlZoomTier } from './umlClassDetail';
import type { UmlDiagramClass, UmlDiagramEditState } from './umlDiagramTypes';
import type { useUmlDiagramPrimaryEditing } from '../../hooks/useUmlDiagramPrimaryEditing';

type UmlDiagramEditing = ReturnType<typeof useUmlDiagramPrimaryEditing>;

export interface UMLDiagramClassBoxesProps {
  classes: readonly UmlDiagramClass[];
  editing: UmlDiagramEditing;
  offsetX: number;
  offsetY: number;
  scale: number;
  zoomTier: UmlZoomTier;
  interactive: boolean;
  selectedClassIds: readonly string[];
  connectSourceId: string | null;
  onClassSelect: (classId: string, additive?: boolean) => void;
  selectClass: (next: React.SetStateAction<string | null>) => void;
  detailOf: (classId: string) => UmlClassDetail;
  heightOf: (classItem: UmlDiagramClass) => number;
  onToggleCollapsed: (classId: string) => void;
  /** Classes that stay highlighted; all others are dimmed. Undefined when nothing is highlighted. */
  highlightedClassIds?: ReadonlySet<string>;
  onHoverChange: (classId: string | null) => void;
}

/** Callbacks shared by all boxes; kept in one stable object so unchanged boxes skip rendering. */
interface ClassBoxActions extends Pick<UmlDiagramEditing,
  | 'beginClassDrag' | 'moveClass' | 'finishClassDrag' | 'startNameEdit' | 'saveName'
  | 'startAttributeEdit' | 'saveAttribute' | 'cancelEdit' | 'addAttribute' | 'deleteAttribute'
  | 'startOperationEdit' | 'saveOperation' | 'addOperation' | 'deleteOperation' | 'deleteClass'
  | 'changeEdit'> {
  interactive: boolean;
  onClassSelect: UMLDiagramClassBoxesProps['onClassSelect'];
  selectClass: UMLDiagramClassBoxesProps['selectClass'];
  onToggleCollapsed: UMLDiagramClassBoxesProps['onToggleCollapsed'];
  onHoverChange: UMLDiagramClassBoxesProps['onHoverChange'];
}

interface ClassBoxItemProps {
  cls: UmlDiagramClass;
  actions: ClassBoxActions;
  offsetX: number;
  offsetY: number;
  scale: number;
  zoomTier: UmlZoomTier;
  selected: boolean;
  multiSelected: boolean;
  connectSource: boolean;
  edit: UmlDiagramEditState | null;
  detail: UmlClassDetail;
  boxHeight: number;
  dimmed: boolean;
}

/**
 * One class box. Memoized: hovering, selecting or dragging one class re-renders only the boxes
 * whose props changed, which keeps large diagrams responsive.
 */
const UMLDiagramClassBoxItem = memo(({ cls, actions, ...boxProps }: ClassBoxItemProps) => {
  const { interactive } = actions;
  return (
    <UMLClassBox
      cls={cls}
      {...boxProps}
      interactive={interactive}
      onSelect={additive => actions.onClassSelect(cls.id, additive)}
      onDragStart={actions.beginClassDrag}
      onMove={actions.moveClass}
      onDragEnd={actions.finishClassDrag}
      onStartEditName={() => {
        if (interactive) actions.startNameEdit(cls.id);
      }}
      onSaveName={name => actions.saveName(cls.id, name)}
      onStartEditAttr={attrId => {
        if (interactive) actions.startAttributeEdit(cls.id, attrId);
      }}
      onSaveAttr={(attrId, n, t, v, documentation) => actions.saveAttribute(cls.id, attrId, n, t, v, documentation)}
      onCancelEdit={actions.cancelEdit}
      onAddAttr={() => {
        if (!interactive) return;
        actions.selectClass(cls.id);
        actions.addAttribute(cls.id);
      }}
      onDeleteAttr={attrId => actions.deleteAttribute(cls.id, attrId)}
      onStartEditOp={opId => {
        if (interactive) actions.startOperationEdit(cls.id, opId);
      }}
      onSaveOp={(opId, n, rt, v, documentation) => actions.saveOperation(cls.id, opId, n, rt, v, documentation)}
      onAddOp={() => {
        if (!interactive) return;
        actions.selectClass(cls.id);
        actions.addOperation(cls.id);
      }}
      onDeleteOp={opId => actions.deleteOperation(cls.id, opId)}
      onDelete={() => actions.deleteClass(cls.id)}
      onEditChange={actions.changeEdit}
      onToggleCollapsed={() => actions.onToggleCollapsed(cls.id)}
      onHoverChange={hovered => actions.onHoverChange(hovered ? cls.id : null)}
    />
  );
});
UMLDiagramClassBoxItem.displayName = 'UMLDiagramClassBoxItem';

/** The class boxes of the UML diagram, wired to the editing callbacks. */
export const UMLDiagramClassBoxes = ({
  classes,
  editing,
  offsetX,
  offsetY,
  scale,
  zoomTier,
  interactive,
  selectedClassIds,
  connectSourceId,
  onClassSelect,
  selectClass,
  detailOf,
  heightOf,
  onToggleCollapsed,
  highlightedClassIds,
  onHoverChange,
}: UMLDiagramClassBoxesProps) => {
  const {
    edit, beginClassDrag, moveClass, finishClassDrag, startNameEdit, saveName, startAttributeEdit,
    saveAttribute, cancelEdit, addAttribute, deleteAttribute, startOperationEdit, saveOperation,
    addOperation, deleteOperation, deleteClass, changeEdit,
  } = editing;
  const actions = useMemo<ClassBoxActions>(() => ({
    beginClassDrag, moveClass, finishClassDrag, startNameEdit, saveName, startAttributeEdit,
    saveAttribute, cancelEdit, addAttribute, deleteAttribute, startOperationEdit, saveOperation,
    addOperation, deleteOperation, deleteClass, changeEdit,
    interactive, onClassSelect, selectClass, onToggleCollapsed, onHoverChange,
  }), [
    beginClassDrag, moveClass, finishClassDrag, startNameEdit, saveName, startAttributeEdit,
    saveAttribute, cancelEdit, addAttribute, deleteAttribute, startOperationEdit, saveOperation,
    addOperation, deleteOperation, deleteClass, changeEdit,
    interactive, onClassSelect, selectClass, onToggleCollapsed, onHoverChange,
  ]);
  const selected = useMemo(() => new Set(selectedClassIds), [selectedClassIds]);
  const multipleClassesSelected = selectedClassIds.length > 1;
  return (
    <>
      {classes.map(cls => (
        <UMLDiagramClassBoxItem
          key={cls.id}
          cls={cls}
          actions={actions}
          offsetX={offsetX}
          offsetY={offsetY}
          scale={scale}
          zoomTier={zoomTier}
          selected={selected.has(cls.id)}
          multiSelected={multipleClassesSelected && selected.has(cls.id)}
          connectSource={connectSourceId === cls.id}
          edit={edit?.classId === cls.id ? edit : null}
          detail={detailOf(cls.id)}
          boxHeight={heightOf(cls)}
          dimmed={Boolean(highlightedClassIds) && !highlightedClassIds?.has(cls.id)}
        />
      ))}
    </>
  );
};
