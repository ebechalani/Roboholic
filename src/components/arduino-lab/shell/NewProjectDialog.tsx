'use client';

import { CircuitBoard, Cpu } from 'lucide-react';
import type { ReactNode } from 'react';
import Modal from './Modal';
import { BUTTON_PLAIN, FOCUS } from './styles';

/** The two ways a new project can start. */
export type NewProjectKind = 'blank' | 'zero1';

interface NewProjectDialogProps {
  /** The project on screen has work that was not saved to a file. */
  unsaved: boolean;
  onPick(kind: NewProjectKind): void;
  onCancel(): void;
}

function Choice({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl border-2 border-gray-200 bg-white p-4 text-left hover:border-blue-400 hover:bg-blue-50 ${FOCUS}`}
    >
      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-black text-gray-900">{title}</span>
        <span className="block text-sm text-gray-500">{text}</span>
      </span>
    </button>
  );
}

/** "New": asks which circuit to start from, a bare UNO or the ZERO1 Smart Board. */
export default function NewProjectDialog({ unsaved, onPick, onCancel }: NewProjectDialogProps) {
  return (
    <Modal title="Start a new circuit" onClose={onCancel}>
      <p className="mb-4 text-sm text-gray-600">What do you want to start with?</p>
      <div className="mb-4 flex flex-col gap-3">
        <Choice
          icon={<Cpu size={20} aria-hidden="true" />}
          title="Blank Arduino UNO"
          text="Just the board. Add the parts you need from the list on the left."
          onClick={() => onPick('blank')}
        />
        <Choice
          icon={<CircuitBoard size={20} aria-hidden="true" />}
          title="ZERO1 Smart Board"
          text="The training board, with its lights, buttons, sensors and display already wired."
          onClick={() => onPick('zero1')}
        />
      </div>
      {unsaved && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This replaces the circuit and the code you have now. Save them first if you want to keep them.
        </p>
      )}
      <div className="flex justify-end">
        <button type="button" autoFocus onClick={onCancel} className={BUTTON_PLAIN}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
