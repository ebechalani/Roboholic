'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Blocks,
  Code2,
  Download,
  FilePlus,
  FolderOpen,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Play,
  Redo2,
  Square,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LabExample } from '@/lib/arduino-lab/examples';
import type { LabMode } from '@/lib/arduino-lab/project';
import ExamplesMenu from './ExamplesMenu';
import { formatRunTime } from './shell/format';
import { MAX_NAME_LENGTH } from './shell/model';
import { BUTTON, BUTTON_ICON, BUTTON_PLAIN, FOCUS, UPLOAD_GRADIENT } from './shell/styles';

export interface TopBarProps {
  /** Name of the project. */
  name: string;
  onRename(name: string): void;
  /** The project has work that was not saved to a file. */
  unsaved: boolean;
  onNew(): void;
  onOpen(): void;
  onSave(): void;
  examples: readonly LabExample[];
  onPickExample(example: LabExample): void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
  mode: LabMode;
  onMode(mode: LabMode): void;
  /** The code column is hidden. */
  codeHidden: boolean;
  onToggleCode(): void;
  /** The simulation is running. */
  running: boolean;
  /** Start was pressed and the sketch is being prepared. */
  starting: boolean;
  onStart(): void;
  onStop(): void;
  /** millis() of the running sketch, read a few times a second for the clock. */
  getMillis(): number;
  /** The buzzer is silenced. */
  muted: boolean;
  onToggleMute(): void;
  onUpload(): void;
}

/** The project's name; click it to change it. */
function ProjectName({ name, onRename }: { name: string; onRename(name: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  // Set once the field has been closed: some browsers still report a blur as the field goes away.
  const closed = useRef(false);

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => {
          closed.current = false;
          setDraft(name);
        }}
        title="Click to rename"
        aria-label={`Project name: ${name}. Click to rename.`}
        className={`group inline-flex h-10 min-w-0 max-w-[16rem] items-center gap-1.5 rounded-xl px-2 text-sm font-black text-gray-900 hover:bg-gray-100 ${FOCUS}`}
      >
        <span className="truncate">{name}</span>
        <Pencil size={13} className="shrink-0 text-gray-400 group-hover:text-gray-600" aria-hidden="true" />
      </button>
    );
  }

  const finish = (keep: boolean): void => {
    if (closed.current) return;
    closed.current = true;
    if (keep && draft.trim() && draft !== name) onRename(draft);
    setDraft(null);
  };
  return (
    <>
      <label htmlFor="arduino-lab-project-name" className="sr-only">
        Project name
      </label>
      <input
        id="arduino-lab-project-name"
        type="text"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_NAME_LENGTH}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(true);
          else if (event.key === 'Escape') {
            event.stopPropagation();
            finish(false);
          }
        }}
        className={`h-10 w-48 min-w-0 rounded-xl border border-blue-300 bg-white px-2 text-sm font-bold text-gray-900 ${FOCUS}`}
      />
    </>
  );
}

/** The running clock: how long the sketch has been running, refreshed four times a second. */
function RunClock({ getMillis }: { getMillis(): number }) {
  const [millis, setMillis] = useState(() => getMillis());
  useEffect(() => {
    setMillis(getMillis());
    const timer = window.setInterval(() => setMillis(getMillis()), 250);
    return () => window.clearInterval(timer);
  }, [getMillis]);
  return (
    <span className="min-w-[4.5rem] text-right text-sm font-bold tabular-nums text-gray-700" title="Time since the sketch started (what millis() returns)">
      <span className="sr-only">Running for </span>
      {formatRunTime(millis)}
    </span>
  );
}

/** Words that hide below the `xl` width, where only the icon is left. The button keeps its aria-label. */
function WideLabel({ children }: { children: string }) {
  return <span className="hidden xl:inline">{children}</span>;
}

/**
 * The bar across the top of the lab: back to the dashboard, the project and
 * its file actions, the examples, undo / redo, Code or Blocks, and the two
 * things to do with a sketch — run it in the simulator, or upload it to a board.
 */
export default function TopBar(props: TopBarProps) {
  const { running, starting, mode, muted, codeHidden, unsaved } = props;
  const segment = (active: boolean): string =>
    `inline-flex h-10 items-center gap-1.5 px-3 text-sm font-bold ${active ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'} ${FOCUS} focus-visible:ring-inset focus-visible:ring-offset-0`;

  return (
    <header className="z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-2">
      <Link
        href="/dashboard"
        aria-label="Back to the dashboard"
        title="Back to the dashboard"
        className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-2 text-sm font-bold text-blue-600 hover:bg-blue-50 ${FOCUS}`}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <WideLabel>Dashboard</WideLabel>
      </Link>

      <span className="hidden h-6 w-px bg-gray-200 sm:block" aria-hidden="true" />
      <ProjectName name={props.name} onRename={props.onRename} />

      <div role="group" aria-label="Project" className="flex items-center gap-1.5">
        <button type="button" onClick={props.onNew} aria-label="New project" title="New project" className={BUTTON_PLAIN}>
          <FilePlus size={16} aria-hidden="true" />
          <WideLabel>New</WideLabel>
        </button>
        <button type="button" onClick={props.onOpen} aria-label="Open a project file" title="Open a project file" className={BUTTON_PLAIN}>
          <FolderOpen size={16} aria-hidden="true" />
          <WideLabel>Open</WideLabel>
        </button>
        <button
          type="button"
          onClick={props.onSave}
          aria-label={unsaved ? 'Save the project to a file (there are changes that are not in a file yet)' : 'Save the project to a file'}
          title={unsaved ? 'Save to a file (Ctrl+S). There are changes that are not in a file yet.' : 'Save to a file (Ctrl+S)'}
          className={`${BUTTON_PLAIN} relative`}
        >
          <Download size={16} aria-hidden="true" />
          <WideLabel>Save</WideLabel>
          {unsaved && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-500" aria-hidden="true" />}
        </button>
      </div>

      <ExamplesMenu examples={props.examples} onPick={props.onPickExample} />

      <div role="group" aria-label="Undo and redo" className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={props.onUndo}
          disabled={!props.canUndo || running}
          aria-label="Undo the last change to the circuit"
          title="Undo (Ctrl+Z)"
          className={BUTTON_ICON}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={props.onRedo}
          disabled={!props.canRedo || running}
          aria-label="Redo the change to the circuit"
          title="Redo (Ctrl+Shift+Z)"
          className={BUTTON_ICON}
        >
          <Redo2 size={16} aria-hidden="true" />
        </button>
      </div>

      <span className="min-w-0 flex-1" aria-hidden="true" />

      <div role="group" aria-label="How to program" className="inline-flex shrink-0 overflow-hidden rounded-xl border border-gray-200">
        <button type="button" aria-pressed={mode === 'code'} onClick={() => props.onMode('code')} className={segment(mode === 'code')}>
          <Code2 size={15} aria-hidden="true" />
          Code
        </button>
        <button
          type="button"
          aria-pressed={mode === 'blocks'}
          onClick={() => props.onMode('blocks')}
          className={`${segment(mode === 'blocks')} border-l border-gray-200`}
        >
          <Blocks size={15} aria-hidden="true" />
          Blocks
        </button>
      </div>

      <button
        type="button"
        onClick={props.onToggleCode}
        aria-label={codeHidden ? 'Show the code panel' : 'Hide the code panel'}
        title={codeHidden ? 'Show the code panel' : 'Hide the code panel'}
        className={`${BUTTON_ICON} hidden lg:inline-flex`}
      >
        {codeHidden ? <PanelRightOpen size={16} aria-hidden="true" /> : <PanelRightClose size={16} aria-hidden="true" />}
      </button>

      {running ? (
        <>
          <button
            type="button"
            onClick={props.onStop}
            title="Stop the simulation (Ctrl+Enter)"
            className={`${BUTTON} bg-red-600 px-4 text-white hover:bg-red-700`}
          >
            <Square size={15} aria-hidden="true" fill="currentColor" />
            Stop
          </button>
          <RunClock getMillis={props.getMillis} />
        </>
      ) : (
        <button
          type="button"
          onClick={props.onStart}
          disabled={starting}
          title="Run your code on this circuit (Ctrl+Enter)"
          className={`${BUTTON} bg-green-600 px-4 text-white hover:bg-green-700`}
        >
          {starting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Play size={15} aria-hidden="true" fill="currentColor" />}
          Start simulation
        </button>
      )}

      <button
        type="button"
        onClick={props.onToggleMute}
        aria-pressed={muted}
        aria-label="Mute the buzzer"
        title={muted ? 'The buzzer is muted. Click to hear it.' : 'The buzzer makes sound. Click to mute it.'}
        className={BUTTON_ICON}
      >
        {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      </button>

      <button
        type="button"
        onClick={props.onUpload}
        title="Send your code to a real Arduino over USB"
        className={`${BUTTON} px-4 text-white hover:opacity-90`}
        style={{ background: UPLOAD_GRADIENT }}
      >
        <Upload size={15} aria-hidden="true" />
        Upload
      </button>
    </header>
  );
}
