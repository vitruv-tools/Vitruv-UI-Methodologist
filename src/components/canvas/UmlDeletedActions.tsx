import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CMItem, TrashIcon } from '../flow/EcoreFileBox';

/** Same grey fill and red border as a deleted metamodel on the canvas. */
export const UML_DELETED_BORDER = '#dc2626';
export const UML_DELETED_FILL = '#e5e7eb';

export interface UmlDeletedMenuActions {
  onRestore: () => void;
  onRequestDeletePermanently: () => void;
}

/** Restore / Delete permanently, the same menu as a deleted metamodel on the canvas. */
export function UmlDeletedMenu({
  name,
  anchor,
  actions,
  onClose,
}: Readonly<{
  name: string;
  anchor: { x: number; y: number };
  actions: UmlDeletedMenuActions;
  onClose: () => void;
}>) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    globalThis.addEventListener('mousedown', handler, true);
    return () => globalThis.removeEventListener('mousedown', handler, true);
  }, [onClose]);

  useEffect(() => {
    menuRef.current?.focus();
  }, []);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for deleted ${name}`}
      tabIndex={0}
      style={{
        position: 'fixed',
        left: anchor.x,
        top: anchor.y,
        background: '#ffffff',
        borderRadius: 10,
        boxShadow: '0 4px 20px rgba(0,0,0,0.14), 0 0 0 1px rgba(0,0,0,0.07)',
        padding: 5,
        minWidth: 178,
        zIndex: 99999,
      }}
      onMouseDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
      }}
    >
      <div style={{ padding: '5px 9px 7px', borderBottom: '1px solid #f1f5f9', marginBottom: 3 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>{name}</span>
      </div>
      <CMItem
        icon={<RestoreIcon />}
        label="Restore"
        onClick={() => { onClose(); actions.onRestore(); }}
      />
      <div style={{ height: 1, background: '#f1f5f9', margin: '4px 2px' }} />
      <CMItem
        icon={<TrashIcon />}
        label="Delete permanently"
        onClick={() => { onClose(); actions.onRequestDeletePermanently(); }}
        danger
      />
    </div>,
    document.body,
  );
}

export function umlDeletedBoxStyle(deleted: boolean | undefined): CSSProperties {
  if (!deleted) return {};
  return {
    background: UML_DELETED_FILL,
    border: `2px solid ${UML_DELETED_BORDER}`,
    color: '#6b7280',
  };
}

export function umlDeletedClassCursor(deleted: boolean | undefined, canAct: boolean): CSSProperties {
  if (!deleted) return {};
  return { background: UML_DELETED_FILL, cursor: canAct ? 'pointer' : 'default' };
}

export function UmlDeletedBadge() {
  return (
    <span
      data-testid="uml-deleted-badge"
      style={{
        fontSize: 9,
        fontWeight: 700,
        color: UML_DELETED_BORDER,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
      }}
    >
      Deleted
    </span>
  );
}

export function umlDeletedTextStyle(deleted: boolean | undefined): CSSProperties {
  return deleted ? { textDecoration: 'line-through', color: '#6b7280', opacity: 0.85 } : {};
}

const RestoreIcon = () => (
  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="1 4 1 10 7 10" />
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
  </svg>
);

export function deletedMemberLabel(name: string, deleted: boolean | undefined, children: ReactNode) {
  if (!deleted) return children;
  return (
    <span style={umlDeletedTextStyle(true)} title={`${name} is deleted`}>
      {children}
    </span>
  );
}
