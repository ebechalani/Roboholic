'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';

interface ModalProps {
  /** Heading of the dialog. */
  title: string;
  /** Escape was pressed or the backdrop was clicked. */
  onClose(): void;
  children: ReactNode;
  /** Tailwind max-width class of the card. */
  width?: string;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A dialog over the whole screen: dims the page, keeps the keyboard inside
 * itself, closes on Escape, and gives the focus back to where it was.
 * Mount it only while it is open. Put `autoFocus` on the safest button.
 */
export default function Modal({ title, onClose, children, width = 'max-w-md' }: ModalProps) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  // What had the focus before the dialog opened. Read while rendering: by the
  // time effects run, an `autoFocus` button inside has already taken it.
  const [before] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  useEffect(() => {
    const card = cardRef.current;
    // Nothing inside asked for the focus: take it, so that Escape and Tab work straight away.
    if (card && !card.contains(document.activeElement)) card.focus();
    return () => {
      if (before && document.contains(before)) before.focus();
    };
  }, [before]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    // Keys pressed in a dialog are for the dialog: the canvas behind it must not delete or deselect anything.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const card = cardRef.current;
    if (!card) return;
    const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === card)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`max-h-full w-full overflow-y-auto rounded-2xl bg-white p-6 shadow-xl outline-none ${width}`}
      >
        <h2 id={titleId} className="mb-2 text-lg font-black text-gray-900">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
