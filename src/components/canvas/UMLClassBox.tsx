import React, {
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { UMLVisibility } from '../../utils/ecoreToUml';
import {
  UmlAddAttributeRow,
  UmlAddOperationRow,
  UmlAttributeRow,
  UmlOperationRow,
} from './UMLClassMemberRows';
import {
  remoteEditingOf,
  UmlRemoteEditingLabel,
  UmlRemoteSelectionBadges,
  umlRemoteEditingStyle,
  type UmlClassRemotePresence,
} from './UmlRemotePresenceMarks';
import {
  UML_CLASS_BOX_EDIT_WIDTH,
  UML_CLASS_BOX_WIDTH,
  UML_CLASS_EMPTY_OPERATION_SECTION_HEIGHT,
  UML_CLASS_NAME_EDIT_HEIGHT,
  UML_CLASS_NAME_SECTION_HEIGHT,
  UML_CLASS_STEREOTYPE_SECTION_HEIGHT,
} from './umlDiagramClassMetrics';
import { handleUmlInlineEditKeyDown } from './umlDiagramKeyboardUtils';
import { isAdditiveSelectionEvent } from './umlClassSelection';
import { UML } from './umlDiagramTheme';
import {
  showsUmlAttributes,
  showsUmlOperations,
  type UmlClassDetail,
  type UmlZoomTier,
} from './umlClassDetail';
import { UMLClassBoxOverview, UMLClassCollapseToggle } from './UMLClassBoxOverview';
import {
  UmlDeletedBadge,
  UmlDeletedMenu,
  umlDeletedBoxStyle,
  umlDeletedClassCursor,
} from './UmlDeletedActions';
import type {
  UmlDiagramClass,
  UmlDiagramEditState,
} from './umlDiagramTypes';

type ClassBoxDragPointRef = RefObject<{
  sx: number;
  sy: number;
  ox: number;
  oy: number;
} | null>;
type ClassBoxDidDragRef = RefObject<boolean>;
/** `additive` is true for Shift/Cmd+click, which adds to or removes from the selection. */
type ClassBoxSelectHandler = (additive?: boolean) => void;

function isClassBoxEditing(
  edit: UmlDiagramEditState | null,
  classId: string,
): boolean {
  return edit?.classId === classId
    && (edit.kind === 'name' || edit.kind === 'attr' || edit.kind === 'op');
}

function isClassEditingName(
  edit: UmlDiagramEditState | null,
  classId: string,
): boolean {
  return edit?.classId === classId && edit.kind === 'name';
}

function getClassBoxNameSectionHeight(
  cls: UmlDiagramClass,
  isEditingName: boolean,
): number {
  const isAbstractOrIface = cls.isAbstract || cls.isInterface;
  if (!isEditingName) {
    if (isAbstractOrIface) return UML_CLASS_STEREOTYPE_SECTION_HEIGHT;
    return UML_CLASS_NAME_SECTION_HEIGHT;
  }
  if (isAbstractOrIface) {
    return Math.max(
      UML_CLASS_STEREOTYPE_SECTION_HEIGHT,
      UML_CLASS_NAME_EDIT_HEIGHT + 8,
    );
  }
  return UML_CLASS_NAME_EDIT_HEIGHT;
}

function getClassBoxBorder(selected: boolean, connectSource: boolean): string {
  if (connectSource || selected) return `2.5px solid ${UML.primary}`;
  return `1.5px solid ${UML.boxBorder}`;
}

function isClassBoxHighlighted(
  selected: boolean,
  connectSource: boolean,
): boolean {
  return selected || connectSource;
}

function getClassBoxBoxShadow(
  isEditingBox: boolean,
  highlighted: boolean,
): string {
  if (isEditingBox) {
    return `0 0 0 4px ${UML.primaryRing}, 0 12px 28px color-mix(in srgb, var(--v-brand) 18%, transparent)`;
  }
  if (highlighted) {
    return `0 0 0 3px ${UML.primaryRing}, 0 4px 14px rgba(15,23,42,0.08)`;
  }
  return '0 2px 8px rgba(15,23,42,0.06)';
}

function getClassBoxZIndex(
  isEditingBox: boolean,
  selected: boolean,
): number {
  if (isEditingBox) return 25;
  if (selected) return 15;
  return 1;
}

function getClassBoxSectionPadding(isEditingBox: boolean): string {
  return isEditingBox ? '6px 0 4px' : '3px 0 2px';
}

function getClassBoxOuterStyle(params: {
  boxBorder: string;
  boxShadow: string;
  boxZIndex: number;
  height?: number;
}): React.CSSProperties {
  return {
    width: '100%',
    ...(params.height === undefined ? {} : { height: params.height, overflow: 'hidden' }),
    border: params.boxBorder,
    borderRadius: 'var(--v-radius-control)',
    background: UML.boxBg,
    boxShadow: params.boxShadow,
    userSelect: 'none',
    fontFamily: UML.fontMono,
    fontSize: 12,
    cursor: 'grab',
    zIndex: params.boxZIndex,
    transition: 'width 0.22s ease, box-shadow 0.22s ease',
  };
}

function getClassBoxWrapperStyle(params: {
  cls: UmlDiagramClass;
  offsetX: number;
  offsetY: number;
  displayW: number;
}): React.CSSProperties {
  return {
    position: 'absolute',
    left: params.cls.x + params.offsetX,
    top: params.cls.y + params.offsetY,
    width: params.displayW,
  };
}

function getClassBoxAriaLabel(
  cls: UmlDiagramClass,
  selected: boolean,
  connectSource: boolean,
): string {
  let kind = 'class';
  if (cls.isInterface) kind = 'interface';
  else if (cls.isAbstract) kind = 'abstract class';

  let state = '';
  if (connectSource) state = ', connection source';
  else if (selected) state = ', selected';

  return `UML ${kind} ${cls.name}${state}`;
}

function shouldIgnoreClassBoxKeyboardEvent(
  event: React.KeyboardEvent,
): boolean {
  const target = event.target as HTMLElement;
  return target !== event.currentTarget
    && Boolean(target.closest('input, button, select, textarea'));
}

function handleClassBoxKeyDown(
  event: React.KeyboardEvent,
  interactive: boolean,
  onSelect: () => void,
): void {
  if (!interactive) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (shouldIgnoreClassBoxKeyboardEvent(event)) return;
  event.preventDefault();
  onSelect();
}

/**
 * A click in a field of an open inline edit (name, type, documentation, …) must
 * not select the class: selecting commits and closes that edit.
 */
function isClassBoxFieldClick(event: React.MouseEvent): boolean {
  const target = event.target as HTMLElement;
  return target !== event.currentTarget
    && Boolean(target.closest('input, select, textarea'));
}

function handleClassBoxSelectClick(
  event: React.MouseEvent,
  didDragRef: ClassBoxDidDragRef,
  onSelect: ClassBoxSelectHandler,
): void {
  event.stopPropagation();
  if (isClassBoxFieldClick(event)) return;
  if (didDragRef.current) {
    didDragRef.current = false;
    return;
  }
  onSelect(isAdditiveSelectionEvent(event));
}

type DeletedMenuState = { x: number; y: number; memberId?: string; name: string };

function deletedClassMenuProps(
  cls: UmlDiagramClass,
  deletedActions: UMLClassBoxProps['deletedActions'],
  boxInteractionProps: ReturnType<typeof getClassBoxInteractionProps>,
  setDeletedMenu: (menu: DeletedMenuState) => void,
): Pick<React.HTMLAttributes<HTMLDivElement>, 'onClick' | 'onKeyDown' | 'role' | 'tabIndex'> {
  const openMenu = (x: number, y: number) => {
    if (!cls.deleted || !deletedActions) return;
    setDeletedMenu({ x, y, name: cls.name });
  };
  return {
    ...boxInteractionProps,
    ...(cls.deleted && deletedActions ? { role: 'button', tabIndex: 0 } : {}),
    onClick: event => {
      boxInteractionProps.onClick?.(event);
      openMenu(event.clientX, event.clientY);
    },
    onKeyDown: event => {
      boxInteractionProps.onKeyDown?.(event);
      if (!cls.deleted || !deletedActions) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(rect.right, rect.top);
    },
  };
}

function getClassBoxInteractionProps(params: {
  interactive: boolean;
  selected: boolean;
  boxAriaLabel: string;
  didDragRef: ClassBoxDidDragRef;
  onBoxMouseDown: (event: React.MouseEvent) => void;
  onSelect: ClassBoxSelectHandler;
}): Pick<
  React.HTMLAttributes<HTMLDivElement>,
  | 'role'
  | 'aria-label'
  | 'aria-selected'
  | 'tabIndex'
  | 'onMouseDown'
  | 'onClick'
  | 'onKeyDown'
> {
  return {
    role: 'group',
    'aria-label': params.boxAriaLabel,
    'aria-selected': params.selected,
    tabIndex: params.interactive ? 0 : -1,
    onMouseDown: params.onBoxMouseDown,
    onClick: event => handleClassBoxSelectClick(
      event,
      params.didDragRef,
      params.onSelect,
    ),
    onKeyDown: event => handleClassBoxKeyDown(
      event,
      params.interactive,
      params.onSelect,
    ),
  };
}

function getClassBoxNameSectionBackground(
  isEditingName: boolean,
  selected: boolean,
): string {
  if (isEditingName || selected) return UML.primarySoft;
  return UML.boxMuted;
}

function getClassBoxNameSectionPadding(isEditingName: boolean): string {
  if (isEditingName) return '8px 12px';
  return '4px 8px';
}

function getClassBoxNameSectionStyle(
  nameSectionH: number,
  nameSectionBackground: string,
  nameSectionPadding: string,
): React.CSSProperties {
  return {
    height: nameSectionH,
    background: nameSectionBackground,
    borderBottom: `1.5px solid ${UML.boxBorder}`,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: nameSectionPadding,
    gap: 1,
    transition: 'height 0.22s ease, padding 0.22s ease',
  };
}

function getClassBoxNameSectionAriaLabel(
  cls: UmlDiagramClass,
  selected: boolean,
): string {
  if (selected) return `Class name: ${cls.name}. Press Enter to edit.`;
  return `Class name: ${cls.name}. Press Enter to select.`;
}

function handleClassBoxNameSectionKeyDown(
  event: React.KeyboardEvent,
  interactive: boolean,
  selected: boolean,
  edit: UmlDiagramEditState | null,
  classId: string,
  onSelect: () => void,
  onStartEditName: () => void,
): void {
  if (!interactive) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (shouldIgnoreClassBoxKeyboardEvent(event)) return;
  event.preventDefault();
  event.stopPropagation();
  if (!selected) {
    onSelect();
    return;
  }
  if (edit?.classId !== classId) {
    onStartEditName();
  }
}

function handleClassBoxNameSectionClick(
  event: React.MouseEvent,
  params: {
    interactive: boolean;
    selected: boolean;
    edit: UmlDiagramEditState | null;
    classId: string;
    didDragRef: ClassBoxDidDragRef;
    onSelect: ClassBoxSelectHandler;
    onStartEditName: () => void;
  },
): void {
  event.stopPropagation();
  if (params.didDragRef.current) {
    params.didDragRef.current = false;
    return;
  }
  if (!params.interactive) return;
  if (isAdditiveSelectionEvent(event)) {
    params.onSelect(true);
    return;
  }
  if (!params.selected) {
    params.onSelect();
    return;
  }
  if (params.edit?.classId !== params.classId) {
    params.onStartEditName();
  }
}

function getClassBoxNameSectionInteractionProps(params: {
  interactive: boolean;
  selected: boolean;
  edit: UmlDiagramEditState | null;
  classId: string;
  didDragRef: ClassBoxDidDragRef;
  onSelect: ClassBoxSelectHandler;
  onStartEditName: () => void;
}): Pick<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onDoubleClick' | 'onClick' | 'onKeyDown'
> {
  return {
    onDoubleClick: event => {
      event.stopPropagation();
      params.onStartEditName();
    },
    onClick: event => handleClassBoxNameSectionClick(event, params),
    onKeyDown: event => handleClassBoxNameSectionKeyDown(
      event,
      params.interactive,
      params.selected,
      params.edit,
      params.classId,
      params.onSelect,
      params.onStartEditName,
    ),
  };
}

type ClassBoxDragCleanup = () => void;

function startClassBoxDrag({
  event,
  cls,
  scale,
  dragRef,
  didDragRef,
  onDragStart,
  onMove,
  onDragEnd,
}: {
  event: React.MouseEvent;
  cls: UmlDiagramClass;
  scale: number;
  dragRef: ClassBoxDragPointRef;
  didDragRef: ClassBoxDidDragRef;
  onDragStart: () => void;
  onMove: (id: string, x: number, y: number) => void;
  onDragEnd: () => void;
}): ClassBoxDragCleanup | null {
  const target = event.target as HTMLElement;
  if (
    target.closest(
      'input, select, textarea, [data-no-drag]',
    )
  ) {
    return null;
  }
  event.stopPropagation();
  didDragRef.current = false;
  onDragStart();
  dragRef.current = {
    sx: event.clientX,
    sy: event.clientY,
    ox: cls.x,
    oy: cls.y,
  };

  const handleMouseMove = (mouseEvent: MouseEvent) => {
    if (!dragRef.current) return;
    if (
      Math.abs(mouseEvent.clientX - dragRef.current.sx) > 3
      || Math.abs(mouseEvent.clientY - dragRef.current.sy) > 3
    ) {
      didDragRef.current = true;
    }
    onMove(
      cls.id,
      dragRef.current.ox
        + (mouseEvent.clientX - dragRef.current.sx) / scale,
      dragRef.current.oy
        + (mouseEvent.clientY - dragRef.current.sy) / scale,
    );
  };

  const cleanup = () => {
    globalThis.removeEventListener('mousemove', handleMouseMove);
    globalThis.removeEventListener('mouseup', handleMouseUp);
  };

  const handleMouseUp = () => {
    dragRef.current = null;
    onDragEnd();
    cleanup();
  };

  globalThis.addEventListener('mousemove', handleMouseMove);
  globalThis.addEventListener('mouseup', handleMouseUp);
  return cleanup;
}

interface ClassBoxNameSectionProps {
  cls: UmlDiagramClass;
  edit: UmlDiagramEditState | null;
  interactive: boolean;
  selected: boolean;
  multiSelected: boolean;
  isEditingName: boolean;
  nameSectionH: number;
  didDragRef: ClassBoxDidDragRef;
  onSelect: ClassBoxSelectHandler;
  onStartEditName: () => void;
  onSaveName: (name: string) => void;
  onCancelEdit: () => void;
  onEditChange: (edit: UmlDiagramEditState) => void;
}

const ClassBoxNameSection = ({
  cls,
  edit,
  interactive,
  selected,
  multiSelected,
  isEditingName,
  nameSectionH,
  didDragRef,
  onSelect,
  onStartEditName,
  onSaveName,
  onCancelEdit,
  onEditChange,
}: ClassBoxNameSectionProps) => {
  // Clicking the name of the only selected class edits it; when several
  // classes are selected, a click first narrows the selection to this class.
  const nameEditable = selected && !multiSelected;
  const isAbstractOrIface = cls.isAbstract || cls.isInterface;
  const isEditingThisName = edit?.kind === 'name' && edit.classId === cls.id;
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditingThisName) nameInputRef.current?.focus();
  }, [isEditingThisName]);

  const stereotypeLabel = cls.isInterface ? 'interface' : 'abstract';
  const nameFontStyle = cls.isAbstract ? 'italic' : 'normal';
  const nameSectionBackground = getClassBoxNameSectionBackground(
    isEditingName,
    selected,
  );
  const nameSectionPadding = getClassBoxNameSectionPadding(isEditingName);
  const nameSectionStyle = getClassBoxNameSectionStyle(
    nameSectionH,
    nameSectionBackground,
    nameSectionPadding,
  );
  const nameSectionAriaLabel = getClassBoxNameSectionAriaLabel(cls, nameEditable);
  const nameSectionInteractionProps = getClassBoxNameSectionInteractionProps({
    interactive,
    selected: nameEditable,
    edit,
    classId: cls.id,
    didDragRef,
    onSelect,
    onStartEditName,
  });

  const stereotype = isAbstractOrIface ? (
    <span
      style={{
        fontSize: 10,
        color: UML.boxTextMuted,
        fontStyle: 'italic',
        fontFamily: 'var(--v-font-sans)',
      }}
    >
      «{stereotypeLabel}»
    </span>
  ) : null;

  if (isEditingThisName && edit?.kind === 'name') {
    return (
      <fieldset
        aria-label={`Editing class name: ${cls.name}`}
        style={{
          ...nameSectionStyle,
          border: 'none',
          margin: 0,
          minWidth: 0,
        }}
      >
        {stereotype}
        <input
          ref={nameInputRef}
          value={edit.val}
          onChange={event => onEditChange({
            ...edit,
            val: event.target.value,
          })}
          onKeyDown={event => handleUmlInlineEditKeyDown(
            event,
            () => onSaveName(edit.val),
            onCancelEdit,
          )}
          onBlur={() => onSaveName(edit.val)}
          onClick={event => event.stopPropagation()}
          aria-label={`Class name for ${cls.name}`}
          style={{
            width: '94%',
            textAlign: 'center',
            border: `2px solid ${UML.primary}`,
            borderRadius: 6,
            padding: '7px 10px',
            fontSize: 14,
            fontWeight: 700,
            fontFamily: UML.fontSans,
            color: UML.boxText,
            background: UML.boxBg,
            outline: 'none',
            boxShadow: `0 0 0 3px ${UML.primaryRing}`,
          }}
        />
      </fieldset>
    );
  }

  return (
    <button
      type="button"
      disabled={!interactive}
      aria-label={nameSectionAriaLabel}
      {...nameSectionInteractionProps}
      style={{
        ...nameSectionStyle,
        border: 'none',
        margin: 0,
        width: '100%',
        boxSizing: 'border-box',
        cursor: interactive ? 'grab' : 'default',
        font: 'inherit',
        textAlign: 'center',
      }}
    >
      {stereotype}
      <span
        style={{
          fontWeight: 700,
          fontSize: 13,
          color: UML.boxText,
          fontFamily: 'var(--v-font-sans)',
          fontStyle: nameFontStyle,
          textAlign: 'center',
          wordBreak: 'break-all',
        }}
      >
        {cls.name}
      </span>
    </button>
  );
};

export interface UMLClassBoxProps {
  cls: UmlDiagramClass;
  offsetX: number;
  offsetY: number;
  /** Zoom factor; may be rounded, it only sizes the overview text. */
  scale: number;
  /** Exact zoom factor when a drag starts; defaults to `scale`. */
  getDragScale?: () => number;
  selected: boolean;
  /** True when this class is selected together with other classes. */
  multiSelected?: boolean;
  connectSource: boolean;
  interactive: boolean;
  edit: UmlDiagramEditState | null;
  /** `additive` is true for Shift/Cmd+click. */
  onSelect: (additive?: boolean) => void;
  onMove: (id: string, x: number, y: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onStartEditName: () => void;
  onSaveName: (name: string) => void;
  onStartEditAttr: (attrId: string) => void;
  onSaveAttr: (
    attrId: string,
    name: string,
    type: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => void;
  onCancelEdit: () => void;
  onAddAttr: () => void;
  onDeleteAttr: (attrId: string) => void;
  onStartEditOp: (opId: string) => void;
  onSaveOp: (
    opId: string,
    name: string,
    returnType: string,
    visibility: UMLVisibility,
    documentation?: string,
  ) => void;
  onAddOp: () => void;
  onDeleteOp: (opId: string) => void;
  onDelete: () => void;
  onEditChange: (edit: UmlDiagramEditState) => void;
  /** Which sections the box shows; defaults to all. */
  detail?: UmlClassDetail;
  /** When zoomed out, only the name or a plain rectangle is drawn in the same box. */
  zoomTier?: UmlZoomTier;
  /** Height of the box for the current detail level; required for zoomed-out drawing. */
  boxHeight?: number;
  /** Collapses the class to its name or expands it; no toggle when omitted. */
  onToggleCollapsed?: () => void;
  /** Fades the class out, e.g. when another class is in focus. */
  dimmed?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  /** Other users who have this class selected or are editing a field of it. */
  remotePresence?: UmlClassRemotePresence;
  /** Editors can restore a deleted class or member, or delete it permanently. */
  deletedActions?: {
    onRestoreClass: (classId: string) => void;
    onRequestDeleteClass: (classId: string, name: string) => void;
    onRestoreMember: (classId: string, memberId: string) => void;
    onRequestDeleteMember: (classId: string, memberId: string, name: string) => void;
  };
}

export const UMLClassBox = ({
  cls,
  offsetX,
  offsetY,
  scale,
  getDragScale,
  selected,
  multiSelected = false,
  connectSource,
  interactive,
  edit,
  onSelect,
  onDragStart,
  onMove,
  onDragEnd,
  onStartEditName,
  onSaveName,
  onStartEditAttr,
  onSaveAttr,
  onCancelEdit,
  onAddAttr,
  onDeleteAttr,
  onStartEditOp,
  onSaveOp,
  onAddOp,
  onDeleteOp,
  onDelete,
  onEditChange,
  detail = 'all',
  zoomTier = 'full',
  boxHeight,
  onToggleCollapsed,
  dimmed = false,
  onHoverChange,
  remotePresence,
  deletedActions,
}: UMLClassBoxProps) => {
  const dragRef: ClassBoxDragPointRef = useRef<{
    sx: number;
    sy: number;
    ox: number;
    oy: number;
  } | null>(null);
  const didDragRef: ClassBoxDidDragRef = useRef(false);
  const dragCleanupRef = useRef<ClassBoxDragCleanup | null>(null);
  const [hoveredAttr, setHoveredAttr] = useState<string | null>(null);
  const [hoveredOp, setHoveredOp] = useState<string | null>(null);
  const [deletedMenu, setDeletedMenu] = useState<{ x: number; y: number; memberId?: string; name: string } | null>(null);

  useEffect(() => () => {
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
    dragRef.current = null;
  }, []);

  const isEditingBox = isClassBoxEditing(edit, cls.id);
  const isEditingName = isClassEditingName(edit, cls.id);
  const displayW = isEditingBox
    ? UML_CLASS_BOX_EDIT_WIDTH
    : UML_CLASS_BOX_WIDTH;
  const nameSectionH = getClassBoxNameSectionHeight(cls, isEditingName);
  const sectionPadding = getClassBoxSectionPadding(isEditingBox);
  const wrapperStyle = getClassBoxWrapperStyle({
    cls,
    offsetX,
    offsetY,
    displayW,
  });
  const boxHighlighted = isClassBoxHighlighted(selected, connectSource);
  const remoteSelection = remotePresence?.selections[0];
  const boxBorder = remoteSelection
    ? `2.5px solid ${remoteSelection.color}`
    : getClassBoxBorder(selected, connectSource);
  const nameEditor = remoteEditingOf(remotePresence, 'name');
  const boxShadow = getClassBoxBoxShadow(isEditingBox, boxHighlighted);
  const boxZIndex = getClassBoxZIndex(isEditingBox, selected);
  const boxStyle = {
    ...getClassBoxOuterStyle({
      boxBorder: cls.deleted ? `2px solid #dc2626` : boxBorder,
      boxShadow,
      boxZIndex,
      // The layout and the edges use the computed height, so the box is drawn at exactly that
      // height; otherwise arrows end in front of or inside the box. Editing rows are taller.
      height: isEditingBox ? undefined : boxHeight,
    }),
    ...umlDeletedBoxStyle(cls.deleted),
    ...umlDeletedClassCursor(cls.deleted, Boolean(deletedActions)),
  };
  const boxAriaLabel = getClassBoxAriaLabel(
    cls,
    selected,
    connectSource,
  );

  const handleBoxMouseDown = (event: React.MouseEvent) => {
    if (!interactive || cls.deleted) return;
    const dragCleanup = startClassBoxDrag({
      event,
      cls,
      scale: getDragScale?.() ?? scale,
      dragRef,
      didDragRef,
      onDragStart,
      onMove,
      onDragEnd,
    });
    if (dragCleanup) {
      dragCleanupRef.current = dragCleanup;
    }
  };

  const boxInteractionProps = getClassBoxInteractionProps({
    interactive,
    selected,
    boxAriaLabel,
    didDragRef,
    onBoxMouseDown: handleBoxMouseDown,
    onSelect,
  });

  const overviewTier = zoomTier !== 'full' && !isEditingBox && boxHeight !== undefined
    ? zoomTier
    : null;
  const showAttributes = isEditingBox || showsUmlAttributes(detail);
  const showOperations = isEditingBox || showsUmlOperations(detail);

  return (
    <div
      data-uml-class-id={cls.id}
      data-uml-dimmed={dimmed || undefined}
      style={{
        ...wrapperStyle,
        opacity: dimmed ? 0.22 : 1,
        transition: 'opacity 0.15s ease',
      }}
      onMouseEnter={onHoverChange ? () => onHoverChange(true) : undefined}
      onMouseLeave={onHoverChange ? () => onHoverChange(false) : undefined}
    >
      {remotePresence && <UmlRemoteSelectionBadges selections={remotePresence.selections} />}
      <div
        data-classbox
        {...boxInteractionProps}
        style={boxStyle}
        {...deletedClassMenuProps(cls, deletedActions, boxInteractionProps, setDeletedMenu)}
      >
        {cls.deleted && <UmlDeletedBadge />}
        {overviewTier && boxHeight !== undefined ? (
          <UMLClassBoxOverview cls={cls} tier={overviewTier} height={boxHeight} scale={scale} />
        ) : (
        <>
        <div style={{ position: 'relative', ...umlRemoteEditingStyle(nameEditor) }} data-uml-class={cls.id} data-uml-field="name">
          <UmlRemoteEditingLabel editor={nameEditor} />
          <ClassBoxNameSection
            cls={cls}
            edit={edit}
            interactive={interactive}
            selected={selected}
            multiSelected={multiSelected}
            isEditingName={isEditingName}
            nameSectionH={nameSectionH}
            didDragRef={didDragRef}
            onSelect={onSelect}
            onStartEditName={onStartEditName}
            onSaveName={onSaveName}
            onCancelEdit={onCancelEdit}
            onEditChange={onEditChange}
          />
        </div>

        {showAttributes && (
        <div
          style={{
            borderBottom: showOperations ? `1px solid ${UML.boxBorder}` : 'none',
            padding: sectionPadding,
            background: UML.boxBg,
            transition: 'padding 0.22s ease',
          }}
        >
          {cls.attributes.map(attr => (
            <UmlAttributeRow
              key={attr.id}
              attr={attr}
              classId={cls.id}
              expanded={isEditingBox}
              editing={edit}
              hovered={hoveredAttr === attr.id}
              showDelete={interactive && selected && !attr.deleted}
              remoteEditor={remoteEditingOf(remotePresence, 'attribute', attr.id)}
              onMouseEnter={() => setHoveredAttr(attr.id)}
              onMouseLeave={() => setHoveredAttr(null)}
              onDoubleClick={() => {
                if (attr.deleted) return;
                onStartEditAttr(attr.id);
              }}
              onDeletedClick={deletedActions && attr.deleted && !cls.deleted
                ? point => setDeletedMenu({ x: point.clientX, y: point.clientY, memberId: attr.id, name: attr.name })
                : undefined}
              onSave={(name, type, visibility, documentation) => onSaveAttr(
                attr.id,
                name,
                type,
                visibility,
                documentation,
              )}
              onCancel={onCancelEdit}
              onDelete={() => onDeleteAttr(attr.id)}
              onEditChange={(name, type, visibility, documentation) => onEditChange({
                classId: cls.id,
                kind: 'attr',
                attrId: attr.id,
                name,
                type,
                visibility,
                documentation,
              })}
            />
          ))}
          {interactive && !cls.deleted && <UmlAddAttributeRow onClick={onAddAttr} />}
        </div>
        )}

        {showOperations && (
        <div
          style={{
            padding: sectionPadding,
            background: UML.boxBg,
            minHeight: UML_CLASS_EMPTY_OPERATION_SECTION_HEIGHT,
            transition: 'padding 0.22s ease',
          }}
        >
          {cls.operations.map(op => (
            <UmlOperationRow
              key={op.id}
              op={op}
              classId={cls.id}
              expanded={isEditingBox}
              editing={edit}
              hovered={hoveredOp === op.id}
              showDelete={interactive && selected && !op.deleted}
              remoteEditor={remoteEditingOf(remotePresence, 'operation', op.id)}
              onMouseEnter={() => setHoveredOp(op.id)}
              onMouseLeave={() => setHoveredOp(null)}
              onDoubleClick={() => {
                if (op.deleted) return;
                onStartEditOp(op.id);
              }}
              onDeletedClick={deletedActions && op.deleted && !cls.deleted
                ? point => setDeletedMenu({ x: point.clientX, y: point.clientY, memberId: op.id, name: op.name })
                : undefined}
              onSave={(name, returnType, visibility, documentation) => onSaveOp(
                op.id,
                name,
                returnType,
                visibility,
                documentation,
              )}
              onCancel={onCancelEdit}
              onDelete={() => onDeleteOp(op.id)}
              onEditChange={(name, returnType, visibility, documentation) => onEditChange({
                classId: cls.id,
                kind: 'op',
                opId: op.id,
                name,
                returnType,
                visibility,
                documentation,
              })}
            />
          ))}
          {interactive && !cls.deleted && <UmlAddOperationRow onClick={onAddOp} />}
        </div>
        )}
        </>
        )}
      </div>

      {onToggleCollapsed && !overviewTier && !isEditingBox && (
        <UMLClassCollapseToggle
          className={cls.name}
          collapsed={detail === 'names'}
          onToggle={onToggleCollapsed}
        />
      )}

      {interactive && selected && !cls.deleted && (
        <button
          type="button"
          data-no-drag
          title="Delete class"
          aria-label={`Delete class ${cls.name}`}
          onClick={event => {
            event.stopPropagation();
            onDelete();
          }}
          style={{
            position: 'absolute',
            top: -10,
            right: -10,
            width: 20,
            height: 20,
            borderRadius: '50%',
            border: '1px solid #fecaca',
            background: '#fef2f2',
            color: '#dc2626',
            fontSize: 11,
            lineHeight: 1,
            cursor: 'pointer',
            zIndex: 2,
          }}
        >
          ✕
        </button>
      )}

      {deletedMenu && deletedActions && (
        <UmlDeletedMenu
          name={deletedMenu.name}
          anchor={{ x: deletedMenu.x, y: deletedMenu.y }}
          actions={{
            onRestore: () => {
              if (deletedMenu.memberId) deletedActions.onRestoreMember(cls.id, deletedMenu.memberId);
              else deletedActions.onRestoreClass(cls.id);
            },
            onRequestDeletePermanently: () => {
              if (deletedMenu.memberId) {
                deletedActions.onRequestDeleteMember(cls.id, deletedMenu.memberId, deletedMenu.name);
              } else {
                deletedActions.onRequestDeleteClass(cls.id, cls.name);
              }
            },
          }}
          onClose={() => setDeletedMenu(null)}
        />
      )}

    </div>
  );
};
