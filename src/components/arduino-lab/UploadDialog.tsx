'use client';

import type { ConsoleMessage } from '@/lib/arduino-lab/engine/types';

export interface UploadDialogProps {
  open: boolean;
  /** The sketch to compile and send. */
  code: string;
  projectName: string;
  onClose(): void;
  /** Compiler messages and upload notices for the console. */
  onConsole(msg: ConsoleMessage): void;
  /** A compiler error with a line was clicked. */
  onJump(line: number): void;
}

/**
 * Sends the sketch to a real board: compile, pick the USB port, flash.
 * Placeholder until the upload flow lands (docs/ARDUINO_LAB.md §8).
 */
export default function UploadDialog({ open, onClose }: UploadDialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-black text-gray-900 mb-2">Upload to a board</h2>
        <p className="text-sm text-gray-500 mb-4">Uploading to a real Arduino is being set up.</p>
        <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold text-gray-700 bg-gray-100 hover:bg-gray-200">
          Close
        </button>
      </div>
    </div>
  );
}
