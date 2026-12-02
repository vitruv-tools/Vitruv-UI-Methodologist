import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Handle, NodeProps, Position } from 'reactflow';
import { CMItem, TrashIcon } from './EcoreFileBox';
import { DELETED_META_MODEL_SIZE, type DeletedMetaModelNodeData } from './flowCanvasCollaboration';

/** Red border and grey fill of a deleted metamodel. */
const DELETED_BORDER = '#dc2626';
const DELETED_FILL = '#e5e7eb';

/** Handles the greyed relations end at; they can't be used to connect. */
const HIDDEN_HANDLE_STYLE: React.CSSProperties = {
  opacity: 0,
  width: 1,
  height: 1,
  minWidth: 0,
  minHeight: 0,
  border: 'none',
  pointerEvents: 'none',
};

/** How far the pointer may move between press and release for it to count as a click, not a drag. */
const CLICK_TOLERANCE_PX = 4;

/**
 * A metamodel that is deleted in the shared project: greyed out with a red border, and read-only.
 * Users who may change the project can move it, and get a menu to restore it or delete it for good
 * (also with Delete or Backspace while it has the focus); others only see it.
 */
export const DeletedMetaModelBox: React.FC<NodeProps<DeletedMetaModelNodeData>> = ({ data, dragging = false }) => {
  const { sourceId, name, actions } = data;
  const [showMenu, setShowMenu] = useState(false);
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 });
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Where the pointer was pressed on the card, to tell a click from a drag. */
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!showMenu) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (!menuRef.current?.contains(target) && !boxRef.current?.contains(target)) {
        setShowMenu(false);
      }
    };
    globalThis.addEventListener('mousedown', handler, true);
    return () => globalThis.removeEventListener('mousedown', handler, true);
  }, [showMenu]);

  useEffect(() => {
    if (showMenu) menuRef.current?.focus();
  }, [showMenu]);

  useEffect(() => {
    if (actions === undefined) setShowMenu(false);
  }, [actions]);

  useEffect(() => {
    if (dragging) setShowMenu(false);
  }, [dragging]);

  const requestDeletePermanently = () => {
    setShowMenu(false);
    actions?.onRequestDeletePermanently(sourceId, name);
  };
  /** Delete and Backspace delete it for good, after the confirmation, like other boxes are deleted. */
  const handleDeleteKey = (e: React.KeyboardEvent): boolean => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
    e.preventDefault();
    // Not also the boxes selected on the canvas.
    e.stopPropagation();
    requestDeletePermanently();
    return true;
  };

  const openMenu = () => {
    if (boxRef.current) {
      const rect = boxRef.current.getBoundingClientRect();
      setMenuPos({ x: rect.right + 8, y: rect.top + rect.height / 2 });
    }
    setShowMenu(v => !v);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    pressRef.current = { x: e.clientX, y: e.clientY };
  };
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const press = pressRef.current;
    pressRef.current = null;
    // The end of a drag is no click.
    if (dragging || (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_TOLERANCE_PX)) return;
    cardRef.current?.focus();
    openMenu();
  };
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu();
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (handleDeleteKey(e)) return;
    if (e.key === 'Enter' || e.key === ' ' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    }
  };

  const cardStyle: React.CSSProperties = {
    boxSizing: 'border-box',
    width: '100%',
    height: '100%',
    borderRadius: 16,
    background: DELETED_FILL,
    border: `2px solid ${DELETED_BORDER}`,
    boxShadow: focused || showMenu ? '0 0 0 3px rgba(220,38,38,0.25), 0 6px 18px rgba(0,0,0,0.12)' : '0 3px 10px rgba(0,0,0,0.06)',
    outline: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    userSelect: 'none',
    font: 'inherit',
    padding: 0,
    margin: 0,
    color: '#6b7280',
    cursor: actions ? 'grab' : 'default',
    // React Flow turns off the pointer events of a node that can neither be selected nor dragged,
    // and so those of everything in it; the card of an editor must take clicks anyway.
    pointerEvents: actions ? 'auto' : undefined,
  };
  const content = (
    <>
      <DeletedCardIcon />
      <span style={{
        fontSize: 12,
        fontWeight: 700,
        textAlign: 'center',
        padding: '0 10px',
        wordBreak: 'break-word',
        lineHeight: 1.3,
        maxWidth: '100%',
        textDecoration: 'line-through',
      }}>
        {name}
      </span>
      <span style={{ fontSize: 10, fontWeight: 700, color: DELETED_BORDER, textTransform: 'uppercase', letterSpacing: 0.4 }}>
        Deleted
      </span>
    </>
  );

  return (
    <>
      <div
        ref={boxRef}
        style={{ position: 'relative', width: DELETED_META_MODEL_SIZE.width, height: DELETED_META_MODEL_SIZE.height }}
        data-testid={`deleted-metamodel-${sourceId}`}
      >
        <Handle type="source" position={Position.Top} isConnectable={false} style={HIDDEN_HANDLE_STYLE} />
        <Handle type="target" position={Position.Top} isConnectable={false} style={HIDDEN_HANDLE_STYLE} />
        {actions ? (
          <button
            ref={cardRef}
            type="button"
            className="nopan"
            aria-label={`${name} metamodel, deleted. Enter for menu, Delete to delete permanently.`}
            aria-haspopup="menu"
            aria-expanded={showMenu}
            onPointerDown={handlePointerDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onClick={handleClick}
            onContextMenu={handleContextMenu}
            onKeyDown={handleKeyDown}
            style={cardStyle}
          >
            {content}
          </button>
        ) : (
          <div role="img" aria-label={`${name} metamodel, deleted`} style={cardStyle}>
            {content}
          </div>
        )}
      </div>

      {showMenu && actions && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for deleted ${name}`}
          tabIndex={0}
          style={{
            position: 'fixed',
            left: menuPos.x,
            top: menuPos.y,
            transform: 'translateY(-50%)',
            background: '#ffffff',
            borderRadius: 10,
            boxShadow: '0 4px 20px rgba(0,0,0,0.14), 0 0 0 1px rgba(0,0,0,0.07)',
            padding: 5,
            minWidth: 178,
            zIndex: 99999,
          }}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          onKeyDown={e => {
            e.stopPropagation();
            if (handleDeleteKey(e)) return;
            if (e.key === 'Escape') setShowMenu(false);
          }}
          onKeyUp={e => e.stopPropagation()}
        >
          <div style={{ padding: '5px 9px 7px', borderBottom: '1px solid #f1f5f9', marginBottom: 3 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>{name}</span>
          </div>
          <CMItem
            icon={<RestoreIcon />}
            label="Restore"
            onClick={() => { setShowMenu(false); actions.onRestore(sourceId); }}
          />
          <div style={{ height: 1, background: '#f1f5f9', margin: '4px 2px' }} />
          <CMItem
            icon={<TrashIcon />}
            label="Delete permanently"
            onClick={requestDeletePermanently}
            danger
          />
        </div>,
        document.body,
      )}
    </>
  );
};

const DeletedCardIcon = () => (
  <svg aria-hidden="true" width="40" height="40" viewBox="0 0 32 32" fill="none">
    <path d="M16 5L27 11V21L16 27L5 21V11L16 5Z"
      stroke="rgba(0,0,0,0.3)" strokeWidth="1.4" fill="rgba(255,255,255,0.45)" strokeLinejoin="round" strokeDasharray="3 2" />
    <path d="M16 5L5 11L16 17L27 11L16 5Z"
      stroke="rgba(0,0,0,0.25)" strokeWidth="1.2" fill="rgba(255,255,255,0.3)" strokeLinejoin="round" />
  </svg>
);

const RestoreIcon = () => (
  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="1 4 1 10 7 10" />
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
  </svg>
);
