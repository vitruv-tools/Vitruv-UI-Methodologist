import type { CSSProperties, ReactNode } from 'react';
import type { RemoteUmlEditing } from '../../collaboration/umlPresence';
import { UML_SELECTION_FIELD } from '../../collaboration/umlPresence';

export interface UmlClassRemotePresence {
  selections: RemoteUmlEditing[];
  editing: RemoteUmlEditing[];
}

/** Groups other users' selection and editing marks by the class they belong to. */
export function groupRemoteUmlEditing(
  editing: readonly RemoteUmlEditing[],
): Map<string, UmlClassRemotePresence> {
  const grouped = new Map<string, UmlClassRemotePresence>();
  for (const item of editing) {
    const current = grouped.get(item.classifierId) ?? { selections: [], editing: [] };
    if (item.field === UML_SELECTION_FIELD && item.memberId === undefined) {
      current.selections.push(item);
    } else {
      current.editing.push(item);
    }
    grouped.set(item.classifierId, current);
  }
  return grouped;
}

export function remoteEditingOf(
  presence: UmlClassRemotePresence | undefined,
  field: string,
  memberId?: string,
): RemoteUmlEditing | undefined {
  return presence?.editing.find(item => (
    item.field === field && (memberId === undefined ? item.memberId === undefined : item.memberId === memberId)
  ));
}

/** Initials of users who have this class selected, in their colors. */
export function UmlRemoteSelectionBadges({
  selections,
}: Readonly<{ selections: readonly RemoteUmlEditing[] }>) {
  if (selections.length === 0) return null;
  return (
    <div
      data-testid="uml-remote-selection"
      style={{
        position: 'absolute',
        top: -10,
        left: -10,
        display: 'flex',
        gap: 2,
        zIndex: 3,
        pointerEvents: 'none',
      }}
    >
      {selections.map(user => (
        <span
          key={user.clientId}
          title={`${user.name} selected this class`}
          data-testid="uml-remote-selection-initials"
          style={{
            minWidth: 18,
            height: 18,
            padding: '0 3px',
            boxSizing: 'border-box',
            borderRadius: 9,
            background: user.color,
            color: '#fff',
            border: '1.5px solid #fff',
            fontSize: 9,
            fontWeight: 700,
            lineHeight: '15px',
            textAlign: 'center',
            boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
          }}
        >
          {user.initials}
        </span>
      ))}
    </div>
  );
}

/** Outline and name of the user who is editing this field. */
export function umlRemoteEditingStyle(editor: RemoteUmlEditing | undefined): {
  outline?: string;
  outlineOffset?: number;
} {
  if (editor === undefined) return {};
  return { outline: `2px solid ${editor.color}`, outlineOffset: 1 };
}

/** Marks a field another user is editing, and keeps the data attributes used to publish local edits. */
export function UmlRemoteEditingField({
  editor,
  classId,
  memberId,
  field,
  children,
  style,
}: Readonly<{
  editor: RemoteUmlEditing | undefined;
  classId: string;
  memberId?: string;
  field: string;
  children: ReactNode;
  style?: CSSProperties;
}>) {
  return (
    <div
      data-uml-class={classId}
      data-uml-member={memberId}
      data-uml-field={field}
      style={{ position: 'relative', ...style, ...umlRemoteEditingStyle(editor) }}
    >
      <UmlRemoteEditingLabel editor={editor} />
      {children}
    </div>
  );
}

export function UmlRemoteEditingLabel({
  editor,
}: Readonly<{ editor: RemoteUmlEditing | undefined }>) {
  if (editor === undefined) return null;
  return (
    <span
      data-testid="uml-remote-editing"
      title={`${editor.name} is editing this`}
      style={{
        position: 'absolute',
        top: -16,
        right: 0,
        padding: '0 5px',
        borderRadius: 6,
        background: editor.color,
        color: '#fff',
        fontSize: 9,
        fontWeight: 700,
        lineHeight: '14px',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        zIndex: 4,
      }}
    >
      {editor.name}
    </span>
  );
}
