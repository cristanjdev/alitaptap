import { useEffect, useRef, type ReactNode } from 'react';
import { usePresence } from '../lib/hooks.ts';

/** A native <dialog>: focus is trapped and Escape closes it smoothly, with no extra library. */
export function Dialog({
  open,
  onClose,
  labelledBy,
  bare = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  /** No box of its own: what is inside fills the screen. */
  bare?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { present, state } = usePresence(open, 190);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (present && !dialog.open) {
      dialog.showModal();
      // A title that asks for it is read first, rather than the first button.
      dialog.querySelector<HTMLElement>('[data-first-focus]')?.focus();
    }
    if (!present && dialog.open) dialog.close();
  }, [present]);

  return (
    <dialog
      ref={ref}
      className={bare ? 'dialog is-bare' : 'dialog'}
      data-state={present ? state : 'closed'}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        // A dialog opened on top of this one passes its own closing up to here.
        if (event.target !== ref.current) return;
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        if (open && event.target === ref.current) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      {present && children}
    </dialog>
  );
}
