'use client';

/**
 * Block programming for beginners: snap blocks together, get a real Arduino
 * sketch (docs/ARDUINO_LAB.md §10, "BlocksEditor").
 *
 * Blockly and the lab's blocks (`@/lib/arduino-lab/blocks`) are loaded with a
 * dynamic `import()` inside an effect, so nothing Blockly-related runs on the
 * server or before the student opens Blocks mode. Blockly is injected once
 * into a div and disposed on unmount; it follows the div's size.
 *
 * The parent owns the saved workspace (`workspace`) and the sketch. Every
 * change is reported, 300 ms after the last one, as
 * `onChange(Blockly.serialization.workspaces.save(ws), sketch)`. A workspace
 * object the editor reported itself is not loaded back; any other one (an
 * example, a file, undo of a project load) replaces what is on screen.
 * When the circuit changes the part drop-downs are brought up to date and,
 * if the sketch comes out different (a part moved to another pin), it is
 * reported again.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import type * as BlocklyNs from 'blockly';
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

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in tests/arduino-lab/blocks.test.ts)
// ---------------------------------------------------------------------------

/** Delay between the last change in the workspace and the report to the parent. */
export const CHANGE_DEBOUNCE_MS = 300;

/**
 * Whether a `workspace` prop must be loaded into the editor: not when it is
 * one the editor reported itself (the parent only handed it back), and not
 * when it is the one loaded last.
 */
export function workspaceToLoad(incoming: unknown, wasReported: (value: unknown) => boolean, lastLoaded: unknown): boolean {
  return !wasReported(incoming) && incoming !== lastLoaded;
}

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

type BlocklyModule = typeof import('blockly');
type BlocksModule = typeof import('@/lib/arduino-lab/blocks');

/** Everything that exists once Blockly is injected. */
interface Live {
  Blockly: BlocklyModule;
  lib: BlocksModule;
  ws: BlocklyNs.WorkspaceSvg;
}

/** `lastLoaded` before anything was loaded (different from an `undefined` workspace). */
const NOTHING_LOADED = Symbol('nothing loaded');

const DAMAGED_NOTICE = 'Some saved blocks could not be opened, so you have a fresh start with the two starting blocks.';

export default function BlocksEditor({ circuit, workspace, onChange, readOnly, className }: BlocksEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<Live | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [notice, setNotice] = useState<string | null>(null);

  // The latest props, for callbacks that live as long as the workspace.
  const latest = useRef({ circuit, workspace, onChange, readOnly });
  latest.current = { circuit, workspace, onChange, readOnly };

  const reported = useRef(new WeakSet<object>());
  const lastLoaded = useRef<unknown>(NOTHING_LOADED);
  const lastCode = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What the later effects need from the workspace's own effect. */
  const actions = useRef<{
    load(live: Live, state: unknown): void;
    report(live: Live): void;
    showProblems(live: Live): void;
    generate(live: Live): string;
    wasReported(value: unknown): boolean;
  } | null>(null);

  // Inject Blockly once; dispose it on unmount.
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;

    const wasReported = (value: unknown) => typeof value === 'object' && value !== null && reported.current.has(value);

    /** The sketch of the blocks on screen; a fault in the generator gives a sketch of comments. */
    const generate = (live: Live): string => {
      try {
        return live.lib.workspaceToArduino(live.ws, latest.current.circuit);
      } catch (err) {
        return live.lib.blocksErrorSketch(err instanceof Error ? err.message : String(err));
      }
    };

    /** Show on each block what is wrong with it (without making a change event of it). */
    const showProblems = (live: Live) => {
      const problems = live.lib.blockProblems(live.ws, latest.current.circuit);
      live.Blockly.Events.disable();
      try {
        for (const block of live.ws.getAllBlocks(false)) block.setWarningText(problems.get(block.id) ?? null);
      } finally {
        live.Blockly.Events.enable();
      }
    };

    const report = (live: Live) => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const code = generate(live);
      const saved = live.Blockly.serialization.workspaces.save(live.ws);
      reported.current.add(saved);
      lastCode.current = code;
      latest.current.onChange(saved, code);
    };

    const load = (live: Live, state: unknown) => {
      let ok = true;
      live.Blockly.Events.disable();
      try {
        ok = live.lib.loadWorkspaceState(live.ws, state);
        live.lib.syncPartFields(live.ws, latest.current.circuit);
      } finally {
        live.Blockly.Events.enable();
      }
      live.ws.clearUndo();
      lastLoaded.current = state;
      setNotice(ok ? null : DAMAGED_NOTICE);
      showProblems(live);
      report(live);
    };

    Promise.all([import('blockly'), import('@/lib/arduino-lab/blocks')])
      .then(([Blockly, lib]) => {
        const host = hostRef.current;
        if (cancelled || !host) return;
        lib.registerLabBlocks();
        lib.setBlocksCircuit(latest.current.circuit);
        const ws = Blockly.inject(host, {
          renderer: 'zelos',
          theme: lib.labTheme(),
          toolbox: lib.LAB_TOOLBOX,
          grid: { spacing: 24, length: 2, colour: lib.GRID_COLOUR, snap: true },
          zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4 },
          move: { scrollbars: true, drag: true, wheel: false },
          trashcan: true,
          sounds: false,
          // Blockly's icons, served by this site (copied from node_modules/blockly/media)
          // instead of Blockly's demo server, so students' browsers talk to no one else.
          media: '/blockly-media/',
        });
        const live: Live = { Blockly, lib, ws };
        liveRef.current = live;

        ws.addChangeListener((e) => {
          if (e.isUiEvent) return;
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            timer.current = null;
            if (liveRef.current !== live) return;
            showProblems(live);
            report(live);
          }, CHANGE_DEBOUNCE_MS);
        });

        observer =
          typeof ResizeObserver === 'function'
            ? new ResizeObserver(() => {
                if (host.offsetWidth > 0 && host.offsetHeight > 0) Blockly.svgResize(ws);
              })
            : null;
        observer?.observe(host);

        ws.setIsReadOnly(Boolean(latest.current.readOnly));
        load(live, latest.current.workspace);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });

    // The two later effects need `load` and `report`; keep them where they can reach them.
    actions.current = {
      load,
      report,
      showProblems,
      generate,
      wasReported,
    };

    return () => {
      cancelled = true;
      observer?.disconnect();
      const live = liveRef.current;
      liveRef.current = null;
      if (live) {
        // A change still waiting for its report is not lost.
        if (timer.current !== null) report(live);
        live.ws.dispose();
      }
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      lastLoaded.current = NOTHING_LOADED;
    };
  }, []);

  // A different workspace arrived: an example, a file, a new project.
  useEffect(() => {
    const live = liveRef.current;
    const act = actions.current;
    if (!live || !act || status !== 'ready') return;
    if (workspaceToLoad(workspace, act.wasReported, lastLoaded.current)) act.load(live, workspace);
  }, [workspace, status]);

  // The circuit changed: rebuild the part drop-downs, and report the sketch if it came out different.
  useEffect(() => {
    const live = liveRef.current;
    const act = actions.current;
    if (!live || !act || status !== 'ready') return;
    live.Blockly.Events.disable();
    let changed = false;
    try {
      changed = live.lib.syncPartFields(live.ws, circuit);
    } finally {
      live.Blockly.Events.enable();
    }
    act.showProblems(live);
    if (changed || act.generate(live) !== lastCode.current) act.report(live);
  }, [circuit, status]);

  useEffect(() => {
    const live = liveRef.current;
    if (live && status === 'ready') live.ws.setIsReadOnly(Boolean(readOnly));
  }, [readOnly, status]);

  return (
    <div className={`relative min-h-[240px] overflow-hidden bg-[#F8FAFF] ${className ?? ''}`}>
      <div ref={hostRef} className="absolute inset-0" aria-label="Blocks workspace" />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-gray-500">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Loading blocks…
        </div>
      )}
      {status === 'failed' && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <p role="alert" className="max-w-sm rounded-xl border border-red-200 bg-white p-4 text-center text-sm text-gray-700">
            The blocks could not be loaded. Check your internet connection, then reload the page. You can still use Code.
          </p>
        </div>
      )}
      {notice && status === 'ready' && (
        <div
          role="status"
          className="absolute left-1/2 top-3 z-10 flex max-w-[90%] -translate-x-1/2 items-start gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-gray-700 shadow-sm"
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" />
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Close this message"
            className="shrink-0 rounded text-gray-400 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
