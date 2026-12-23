import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  buildAttributeTypeOptions,
  buildOperationReturnTypeOptions,
  normalizeAttributeTypeDisplay,
  normalizeOperationReturnType,
  UML_VISIBILITY_OPTIONS,
  type UMLAttribute,
  type UMLOperation,
  type UMLVisibility,
} from '../../utils/ecoreToUml';
import {
  UML_CLASS_ADD_MEMBER_ROW_HEIGHT,
  UML_CLASS_MEMBER_EDIT_ROW_HEIGHT,
  UML_CLASS_MEMBER_ROW_HEIGHT,
} from './umlDiagramClassMetrics';
import {
  UmlRemoteEditingLabel,
  umlRemoteEditingStyle,
} from './UmlRemotePresenceMarks';
import type { RemoteUmlEditing } from '../../collaboration/umlPresence';
import { handleUmlInlineEditKeyDown } from './umlDiagramKeyboardUtils';
import { UML } from './umlDiagramTheme';
import type {
  UmlAttributeEditState,
  UmlDiagramEditState,
  UmlOperationEditState,
} from './umlDiagramTypes';

const umlMemberEditFieldStyle: CSSProperties = {
  fontSize: 11,
  border: `1px solid ${UML.primaryBorder}`,
  borderRadius: 4,
  padding: '1px 4px',
  background: UML.boxBg,
  color: UML.boxText,
  fontFamily: UML.fontSans,
};

function getUmlEditFieldStyle(expanded: boolean): CSSProperties {
  if (!expanded) return umlMemberEditFieldStyle;
  return {
    ...umlMemberEditFieldStyle,
    fontSize: 13,
    padding: '4px 6px',
    borderRadius: 5,
    border: `2px solid ${UML.primaryBorder}`,
  };
}

function getUmlEditRowStyle(expanded: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: expanded ? 6 : 2,
    padding: expanded ? '6px 12px' : '1px 6px',
    minHeight: expanded
      ? UML_CLASS_MEMBER_EDIT_ROW_HEIGHT
      : UML_CLASS_MEMBER_ROW_HEIGHT,
    flexWrap: expanded ? 'wrap' : 'nowrap',
  };
}

function getEditSelectValue(options: string[], current: string, fallback: string): string {
  if (options.includes(current)) return current;
  return options[0] ?? fallback;
}

function getEditRowInputName(element: HTMLElement, fallback: string): string {
  const input = element.closest('div')?.querySelector('input') as HTMLInputElement | null;
  return input?.value ?? fallback;
}

function shouldCommitInlineEditOnBlur(event: FocusEvent<HTMLElement>): boolean {
  return !event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null);
}

function handleDocumentationKeyDown(
  event: KeyboardEvent<HTMLTextAreaElement>,
  onSave: () => void,
  onCancel: () => void,
): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    onCancel();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    onSave();
  }
}

function UmlMemberDocumentationField({
  memberKind,
  memberName,
  documentation,
  style,
  onChange,
  onCommit,
  onCancel,
}: Readonly<{
  memberKind: 'attribute' | 'operation';
  memberName: string;
  documentation?: string;
  style: CSSProperties;
  onChange: (documentation: string) => void;
  onCommit: (documentation?: string) => void;
  onCancel: () => void;
}>) {
  return (
    <textarea
      aria-label={`Documentation for ${memberKind} ${memberName}`}
      value={documentation ?? ''}
      placeholder="Documentation"
      rows={2}
      onChange={event => onChange(event.target.value)}
      onBlur={event => shouldCommitInlineEditOnBlur(event) && onCommit(event.currentTarget.value)}
      onKeyDown={event => handleDocumentationKeyDown(event, () => onCommit(documentation), onCancel)}
      style={{ ...style, width: '100%', flexBasis: '100%', resize: 'vertical' }}
    />
  );
}

function getUmlRowContainerStyle(hovered: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    padding: '0 6px',
    height: UML_CLASS_MEMBER_ROW_HEIGHT,
    background: hovered ? UML.boxHover : 'transparent',
    gap: 3,
  };
}

function getUmlRowEditButtonStyle(): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    flex: 1,
    gap: 3,
    minWidth: 0,
    border: 'none',
    margin: 0,
    padding: 0,
    background: 'transparent',
    cursor: 'default',
    font: 'inherit',
    textAlign: 'left',
  };
}

function getUmlRowDeleteButtonStyle(hovered: boolean): CSSProperties {
  return {
    flexShrink: 0,
    width: 18,
    height: 18,
    border: 'none',
    borderRadius: 4,
    background: hovered ? '#fee2e2' : '#fef2f2',
    cursor: 'pointer',
    color: '#dc2626',
    fontSize: 11,
    padding: 0,
    lineHeight: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  };
}

function shouldIgnoreUmlMemberRowKeyboardEvent(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement;
  return target !== event.currentTarget
    && Boolean(target.closest('input, button, select, textarea'));
}

function handleUmlMemberRowEditKeyDown(
  event: KeyboardEvent,
  onEdit: () => void,
): void {
  if (event.key !== 'Enter' && event.key !== 'F2') return;
  if (shouldIgnoreUmlMemberRowKeyboardEvent(event)) return;
  event.preventDefault();
  onEdit();
}

interface UmlMemberRowDisplayProps {
  ariaLabel: string;
  hovered: boolean;
  showDelete: boolean;
  deleteTitle: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onDoubleClick: () => void;
  onDelete: () => void;
  children: ReactNode;
}

const UmlMemberRowDisplay = ({
  ariaLabel,
  hovered,
  showDelete,
  deleteTitle,
  onMouseEnter,
  onMouseLeave,
  onDoubleClick,
  onDelete,
  children,
}: UmlMemberRowDisplayProps) => (
  <div style={getUmlRowContainerStyle(hovered)}>
    <button
      type="button"
      aria-label={ariaLabel}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDoubleClick();
      }}
      onKeyDown={(event) => handleUmlMemberRowEditKeyDown(event, onDoubleClick)}
      style={getUmlRowEditButtonStyle()}
    >
      {children}
    </button>
    {showDelete && (
      <button
        type="button"
        data-no-drag
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
        title={deleteTitle}
        aria-label={deleteTitle}
        style={getUmlRowDeleteButtonStyle(hovered)}
      >
        ✕
      </button>
    )}
  </div>
);

function deletedMemberInteraction(
  onDeletedClick: ((point: { clientX: number; clientY: number }) => void) | undefined,
) {
  if (!onDeletedClick) return {};
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: (event: React.MouseEvent) => onDeletedClick(event),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      onDeletedClick({ clientX: rect.left, clientY: rect.bottom });
    },
  };
}

function getUmlAttributeEditState(
  editing: UmlDiagramEditState | null,
  attrId: string,
): UmlAttributeEditState | null {
  if (editing?.kind !== 'attr' || editing.attrId !== attrId) return null;
  return editing;
}

interface UmlAttributeRowEditorProps {
  editing: UmlAttributeEditState;
  typeOptions: string[];
  expanded: boolean;
  onSave: (name: string, type: string, visibility: UMLVisibility, documentation?: string) => void;
  onCancel: () => void;
  onEditChange: (name: string, type: string, visibility: UMLVisibility, documentation?: string) => void;
}

const UmlAttributeRowEditor = ({
  editing,
  typeOptions,
  expanded,
  onSave,
  onCancel,
  onEditChange,
}: UmlAttributeRowEditorProps) => {
  const editFieldStyle = getUmlEditFieldStyle(expanded);
  const rowStyle = getUmlEditRowStyle(expanded);
  const selectValue = getEditSelectValue(typeOptions, editing.type, 'String');
  const visibilitySelectWidth = expanded ? 42 : 34;
  const nameInputMinWidth = expanded ? 72 : 40;
  const typeSelectWidth = expanded ? 96 : 76;
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  // Choosing a value only updates the edit, so several fields can be changed.
  // The row is saved when the user leaves it (Enter, Tab out or a click elsewhere).
  const updateEdit = (name: string, type: string, visibility: UMLVisibility) => {
    onEditChange(name, type, visibility, editing.documentation);
  };
  const saveEdit = () => onSave(editing.name, editing.type, editing.visibility, editing.documentation);
  const saveOnBlur = (event: FocusEvent<HTMLElement>) => {
    if (shouldCommitInlineEditOnBlur(event)) saveEdit();
  };

  const handleVisibilityChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const visibility = event.target.value as UMLVisibility;
    const name = getEditRowInputName(event.currentTarget, editing.name);
    updateEdit(name, editing.type, visibility);
  };

  const handleTypeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const type = event.target.value;
    const name = getEditRowInputName(event.currentTarget, editing.name);
    updateEdit(name, type, editing.visibility);
  };

  return (
    <div style={rowStyle}>
      <select
        value={editing.visibility}
        onChange={handleVisibilityChange}
        onBlur={saveOnBlur}
        onKeyDown={event => handleUmlInlineEditKeyDown(event, saveEdit, onCancel)}
        style={{
          ...editFieldStyle,
          width: visibilitySelectWidth,
          flexShrink: 0,
          padding: '2px 2px',
        }}
        title="Visibility"
      >
        {UML_VISIBILITY_OPTIONS.map(visibility => (
          <option key={visibility} value={visibility}>{visibility}</option>
        ))}
      </select>
      <input
        ref={nameInputRef}
        value={editing.name}
        onChange={event => onEditChange(
          event.target.value,
          editing.type,
          editing.visibility,
          editing.documentation,
        )}
        onBlur={event => shouldCommitInlineEditOnBlur(event) && onSave(event.currentTarget.value, editing.type, editing.visibility, editing.documentation)}
        onKeyDown={event => handleUmlInlineEditKeyDown(
          event,
          () => onSave(editing.name, editing.type, editing.visibility, editing.documentation),
          onCancel,
        )}
        style={{ ...editFieldStyle, flex: 1, minWidth: nameInputMinWidth }}
      />
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>:</span>
      <select
        value={selectValue}
        onChange={handleTypeChange}
        onBlur={saveOnBlur}
        onKeyDown={event => handleUmlInlineEditKeyDown(
          event,
          () => onSave(
            editing.name,
            event.currentTarget.value,
            editing.visibility,
            editing.documentation,
          ),
          onCancel,
        )}
        title="Attribute type (primitive only)"
        style={{
          ...editFieldStyle,
          width: typeSelectWidth,
          color: UML.primary,
          fontWeight: 600,
        }}
      >
        {typeOptions.map(type => (
          <option key={type} value={type}>{type}</option>
        ))}
      </select>
      <UmlMemberDocumentationField
        memberKind="attribute"
        memberName={editing.name}
        documentation={editing.documentation}
        style={editFieldStyle}
        onChange={documentation => onEditChange(editing.name, editing.type, editing.visibility, documentation)}
        onCommit={documentation => onSave(editing.name, editing.type, editing.visibility, documentation)}
        onCancel={onCancel}
      />
    </div>
  );
};

export interface UmlAttributeRowProps {
  attr: UMLAttribute;
  classId?: string;
  expanded?: boolean;
  editing: UmlDiagramEditState | null;
  hovered: boolean;
  showDelete?: boolean;
  remoteEditor?: RemoteUmlEditing;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onDoubleClick: () => void;
  onSave: (name: string, type: string, visibility: UMLVisibility, documentation?: string) => void;
  onCancel: () => void;
  onDelete: () => void;
  onEditChange: (name: string, type: string, visibility: UMLVisibility, documentation?: string) => void;
  onDeletedClick?: (point: { clientX: number; clientY: number }) => void;
}

export const UmlAttributeRow = ({
  attr,
  classId,
  expanded = false,
  editing,
  hovered,
  showDelete = false,
  remoteEditor,
  onMouseEnter,
  onMouseLeave,
  onDoubleClick,
  onSave,
  onCancel,
  onDelete,
  onEditChange,
  onDeletedClick,
}: UmlAttributeRowProps) => {
  const attributeEditState = getUmlAttributeEditState(editing, attr.id);
  const mark = { position: 'relative' as const, ...umlRemoteEditingStyle(remoteEditor) };

  if (attributeEditState) {
    return (
      <div style={mark} data-uml-class={classId} data-uml-member={attr.id} data-uml-field="attribute">
        <UmlRemoteEditingLabel editor={remoteEditor} />
        <UmlAttributeRowEditor
          editing={attributeEditState}
          typeOptions={buildAttributeTypeOptions(attributeEditState.type)}
          expanded={expanded}
          onSave={onSave}
          onCancel={onCancel}
          onEditChange={onEditChange}
        />
      </div>
    );
  }

  return (
    <div
      style={{ ...mark, ...(attr.deleted ? { opacity: 0.7 } : {}) }}
      data-uml-class={classId}
      data-uml-member={attr.id}
      data-uml-field="attribute"
      data-uml-deleted={attr.deleted || undefined}
      {...deletedMemberInteraction(onDeletedClick)}
    >
    <UmlRemoteEditingLabel editor={remoteEditor} />
    <UmlMemberRowDisplay
      ariaLabel={`Attribute ${attr.name}: ${normalizeAttributeTypeDisplay(attr.type)}. Press Enter to edit.`}
      hovered={hovered}
      showDelete={!!showDelete}
      deleteTitle="Delete attribute"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onDoubleClick={onDoubleClick}
      onDelete={onDelete}
    >
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>{attr.visibility ?? '+'}</span>
      <span style={{
        color: UML.boxText,
        flex: 1,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        textDecoration: attr.deleted ? 'line-through' : undefined,
      }}>
        {attr.name}
      </span>
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>:</span>
      <span style={{ color: UML.primary, flexShrink: 0, fontWeight: 600 }}>
        {normalizeAttributeTypeDisplay(attr.type)}
      </span>
    </UmlMemberRowDisplay>
    </div>
  );
};

function getUmlAddMemberRowStyle(hovered: boolean): CSSProperties {
  return {
    height: UML_CLASS_ADD_MEMBER_ROW_HEIGHT,
    display: 'flex',
    alignItems: 'center',
    padding: '0 8px',
    gap: 4,
    cursor: 'pointer',
    color: hovered ? UML.primary : UML.boxTextMuted,
    transition: 'color 0.1s',
    fontFamily: UML.fontSans,
    border: 'none',
    margin: 0,
    width: '100%',
    background: 'transparent',
    font: 'inherit',
    textAlign: 'left',
  };
}

interface UmlAddMemberRowProps {
  label: string;
  onClick: () => void;
}

const UmlAddMemberRow = ({ label, onClick }: UmlAddMemberRowProps) => {
  const [hovered, setHovered] = useState(false);

  return (
    <button
      type="button"
      data-no-drag
      data-uml-add-member
      aria-label={label}
      // Keep the focus in an open edit row: if it lost the focus here, it would be
      // saved and closed on mouse-down and move this button away before the click.
      // The click saves the open row itself and then opens the new one.
      onMouseDown={event => event.preventDefault()}
      onClick={event => {
        // Selecting the class on the way up would save and close the new row again.
        event.stopPropagation();
        onClick();
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={getUmlAddMemberRowStyle(hovered)}
    >
      <span style={{ fontSize: 14, lineHeight: 1 }}>+</span>
      <span style={{ fontSize: 10 }}>{label}</span>
    </button>
  );
};

export const UmlAddAttributeRow = ({ onClick }: Readonly<{ onClick: () => void }>) => (
  <UmlAddMemberRow label="Add attribute" onClick={onClick} />
);

function getUmlOperationEditState(
  editing: UmlDiagramEditState | null,
  opId: string,
): UmlOperationEditState | null {
  if (editing?.kind !== 'op' || editing.opId !== opId) return null;
  return editing;
}

interface UmlOperationRowEditorProps {
  editing: UmlOperationEditState;
  returnOptions: string[];
  expanded: boolean;
  onSave: (name: string, returnType: string, visibility: UMLVisibility, documentation?: string) => void;
  onCancel: () => void;
  onEditChange: (name: string, returnType: string, visibility: UMLVisibility, documentation?: string) => void;
}

const UmlOperationRowEditor = ({
  editing,
  returnOptions,
  expanded,
  onSave,
  onCancel,
  onEditChange,
}: UmlOperationRowEditorProps) => {
  const editFieldStyle = getUmlEditFieldStyle(expanded);
  const rowStyle = getUmlEditRowStyle(expanded);
  const selectValue = getEditSelectValue(returnOptions, editing.returnType, 'Void');
  const visibilitySelectWidth = expanded ? 42 : 34;
  const nameInputMinWidth = expanded ? 72 : 40;
  const returnTypeSelectWidth = expanded ? 86 : 68;
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  // Choosing a value only updates the edit, so several fields can be changed.
  // The row is saved when the user leaves it (Enter, Tab out or a click elsewhere).
  const updateEdit = (name: string, returnType: string, visibility: UMLVisibility) => {
    onEditChange(name, returnType, visibility, editing.documentation);
  };
  const saveEdit = () => onSave(editing.name, editing.returnType, editing.visibility, editing.documentation);
  const saveOnBlur = (event: FocusEvent<HTMLElement>) => {
    if (shouldCommitInlineEditOnBlur(event)) saveEdit();
  };

  const handleVisibilityChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const visibility = event.target.value as UMLVisibility;
    const name = getEditRowInputName(event.currentTarget, editing.name);
    updateEdit(name, editing.returnType, visibility);
  };

  const handleReturnTypeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const returnType = event.target.value;
    const name = getEditRowInputName(event.currentTarget, editing.name);
    updateEdit(name, returnType, editing.visibility);
  };

  return (
    <div style={rowStyle}>
      <select
        value={editing.visibility}
        onChange={handleVisibilityChange}
        onBlur={saveOnBlur}
        onKeyDown={event => handleUmlInlineEditKeyDown(event, saveEdit, onCancel)}
        style={{ ...editFieldStyle, width: visibilitySelectWidth, flexShrink: 0 }}
      >
        {UML_VISIBILITY_OPTIONS.map(visibility => (
          <option key={visibility} value={visibility}>{visibility}</option>
        ))}
      </select>
      <input
        ref={nameInputRef}
        value={editing.name}
        onChange={event => onEditChange(
          event.target.value,
          editing.returnType,
          editing.visibility,
          editing.documentation,
        )}
        onBlur={event => shouldCommitInlineEditOnBlur(event) && onSave(event.currentTarget.value, editing.returnType, editing.visibility, editing.documentation)}
        onKeyDown={event => handleUmlInlineEditKeyDown(
          event,
          () => onSave(
            editing.name,
            editing.returnType,
            editing.visibility,
            editing.documentation,
          ),
          onCancel,
        )}
        style={{ ...editFieldStyle, flex: 1, minWidth: nameInputMinWidth }}
      />
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>() :</span>
      <select
        value={selectValue}
        onChange={handleReturnTypeChange}
        onBlur={saveOnBlur}
        onKeyDown={event => handleUmlInlineEditKeyDown(
          event,
          () => onSave(
            editing.name,
            event.currentTarget.value,
            editing.visibility,
            editing.documentation,
          ),
          onCancel,
        )}
        style={{
          ...editFieldStyle,
          width: returnTypeSelectWidth,
          color: UML.primary,
          fontWeight: 600,
        }}
      >
        {returnOptions.map(returnType => (
          <option key={returnType} value={returnType}>{returnType}</option>
        ))}
      </select>
      <UmlMemberDocumentationField
        memberKind="operation"
        memberName={editing.name}
        documentation={editing.documentation}
        style={editFieldStyle}
        onChange={documentation => onEditChange(editing.name, editing.returnType, editing.visibility, documentation)}
        onCommit={documentation => onSave(editing.name, editing.returnType, editing.visibility, documentation)}
        onCancel={onCancel}
      />
    </div>
  );
};

export interface UmlOperationRowProps {
  op: UMLOperation;
  classId?: string;
  expanded?: boolean;
  editing: UmlDiagramEditState | null;
  hovered: boolean;
  showDelete?: boolean;
  remoteEditor?: RemoteUmlEditing;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onDoubleClick: () => void;
  onSave: (name: string, returnType: string, visibility: UMLVisibility, documentation?: string) => void;
  onCancel: () => void;
  onDelete: () => void;
  onEditChange: (name: string, returnType: string, visibility: UMLVisibility, documentation?: string) => void;
  onDeletedClick?: (point: { clientX: number; clientY: number }) => void;
}

export const UmlOperationRow = ({
  op,
  classId,
  expanded = false,
  editing,
  hovered,
  showDelete = false,
  remoteEditor,
  onMouseEnter,
  onMouseLeave,
  onDoubleClick,
  onSave,
  onCancel,
  onDelete,
  onEditChange,
  onDeletedClick,
}: UmlOperationRowProps) => {
  const operationEditState = getUmlOperationEditState(editing, op.id);
  const mark = { position: 'relative' as const, ...umlRemoteEditingStyle(remoteEditor) };

  if (operationEditState) {
    return (
      <div style={mark} data-uml-class={classId} data-uml-member={op.id} data-uml-field="operation">
        <UmlRemoteEditingLabel editor={remoteEditor} />
        <UmlOperationRowEditor
          editing={operationEditState}
          returnOptions={buildOperationReturnTypeOptions(operationEditState.returnType)}
          expanded={expanded}
          onSave={onSave}
          onCancel={onCancel}
          onEditChange={onEditChange}
        />
      </div>
    );
  }

  return (
    <div
      style={{ ...mark, ...(op.deleted ? { opacity: 0.7 } : {}) }}
      data-uml-class={classId}
      data-uml-member={op.id}
      data-uml-field="operation"
      data-uml-deleted={op.deleted || undefined}
      {...deletedMemberInteraction(onDeletedClick)}
    >
    <UmlRemoteEditingLabel editor={remoteEditor} />
    <UmlMemberRowDisplay
      ariaLabel={`Operation ${op.name}: ${normalizeOperationReturnType(op.returnType)}. Press Enter to edit.`}
      hovered={hovered}
      showDelete={!!showDelete}
      deleteTitle="Delete operation"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onDoubleClick={onDoubleClick}
      onDelete={onDelete}
    >
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>{op.visibility ?? '+'}</span>
      <span style={{
        color: UML.boxText,
        flex: 1,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        textDecoration: op.deleted ? 'line-through' : undefined,
      }}>
        {op.name}()
      </span>
      <span style={{ color: UML.boxTextMuted, flexShrink: 0 }}>:</span>
      <span style={{ color: UML.primary, flexShrink: 0, fontWeight: 600 }}>
        {normalizeOperationReturnType(op.returnType)}
      </span>
    </UmlMemberRowDisplay>
    </div>
  );
};

export const UmlAddOperationRow = ({ onClick }: Readonly<{ onClick: () => void }>) => (
  <UmlAddMemberRow label="Add operation" onClick={onClick} />
);
