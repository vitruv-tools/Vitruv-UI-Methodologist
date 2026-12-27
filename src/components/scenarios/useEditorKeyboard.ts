import { useEffect, useRef, type RefObject } from 'react';

/**
 * Keyboard and focus handling of the change scenario editor while it is open:
 *
 * - Focus moves into the editor when it opens, back into it after its confirmation dialog closes,
 *   and back to where it was (the toolbar button) when the editor closes.
 * - A key whose target is outside the editor, e.g. because the focus fell back to `<body>`, is
 *   handled here and does not reach the canvas behind the editor: Escape calls `onEscape`, other
 *   keys are stopped, so Delete, Backspace or undo don't change the canvas. Keys inside the editor
 *   are left to the editor itself, so a key press is handled only once.
 */
export function useEditorKeyboard(options: {
  isOpen: boolean;
  /** The editor's dialog; keys inside it are handled by the editor. */
  dialogRef: RefObject<HTMLElement | null>;
  /** The element that gets the focus inside the editor. */
  focusRef: RefObject<HTMLElement | null>;
  /** Whether a confirmation dialog of the editor is open. */
  confirmOpen: boolean;
  onEscape: () => void;
}): void {
  const { isOpen, dialogRef, focusRef, confirmOpen, onEscape } = options;
  const onEscapeRef = useRef(onEscape);
  const confirmWasOpenRef = useRef(false);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusRef.current?.focus();
    return () => {
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [isOpen, focusRef]);

  useEffect(() => {
    if (confirmWasOpenRef.current && !confirmOpen && isOpen) focusRef.current?.focus();
    confirmWasOpenRef.current = confirmOpen;
  }, [confirmOpen, isOpen, focusRef]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Node && dialogRef.current?.contains(target)) return;
      // Capture phase on document: this runs before the canvas's own key listeners.
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        onEscapeRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, dialogRef]);
}
