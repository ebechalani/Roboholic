'use client';

import Modal from './Modal';
import { BUTTON_PLAIN, BUTTON_PRIMARY } from './styles';

interface ConfirmDialogProps {
  title: string;
  /** What will happen, in a sentence or two. */
  message: string;
  /** Words on the button that goes ahead: "Replace my work". */
  confirmLabel: string;
  /** Words on the button that backs out. */
  cancelLabel?: string;
  onConfirm(): void;
  onCancel(): void;
}

/** Asks before something replaces the student's work. The safe answer has the focus. */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="mb-5 text-sm leading-relaxed text-gray-600">{message}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus onClick={onCancel} className={BUTTON_PLAIN}>
          {cancelLabel}
        </button>
        <button type="button" onClick={onConfirm} className={BUTTON_PRIMARY}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
