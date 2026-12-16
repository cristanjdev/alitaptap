import { useEffect, useRef, type ReactNode } from 'react';
import { usePresence } from '../lib/hooks.ts';

/** A native <dialog>: focus is trapped and Escape closes it smoothly, with no extra library. */
export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { present, state } = usePresence(open, 190);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (present && !dialog.open) dialog.showModal();
    if (!present && dialog.open) dialog.close();
  }, [present]);

  return (
    <dialog
      ref={ref}
      className="dialog"
      data-state={present ? state : 'closed'}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      {present && children}
    </dialog>
  );
}
