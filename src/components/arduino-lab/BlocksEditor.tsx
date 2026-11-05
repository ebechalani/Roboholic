'use client';

import type { Circuit } from '@/lib/arduino-lab/circuit/types';

export interface BlocksEditorProps {
  /** The circuit, so blocks can offer the student's own parts ("turn LED 1 on"). */
  circuit: Circuit;
  /** Saved Blockly workspace (its JSON serialisation), or undefined for a new one. */
  workspace: unknown;
  /** The blocks changed: the new workspace and the Arduino sketch generated from it. */
  onChange(workspace: unknown, code: string): void;
  readOnly?: boolean;
  className?: string;
}

/**
 * Block programming for beginners: snap blocks together, get a real Arduino
 * sketch. Placeholder until Blocks mode lands.
 */
export default function BlocksEditor({ className }: BlocksEditorProps) {
  return (
    <div className={`flex items-center justify-center text-sm text-gray-400 ${className ?? ''}`}>
      Blocks are on their way. Use Code for now.
    </div>
  );
}
