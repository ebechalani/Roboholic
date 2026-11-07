'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { CSSProperties, ChangeEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { AlertCircle, CheckCircle, ChevronDown, ChevronUp, Cpu, RefreshCw, Usb, X } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthProvider';
import { blankPreset, zero1Preset } from '@/lib/arduino-lab/circuit/presets';
import type { BuiltCircuit } from '@/lib/arduino-lab/circuit/types';
import type { ConsoleMessage, Diagnostic } from '@/lib/arduino-lab/engine/types';
import { transpile } from '@/lib/arduino-lab/engine/transpiler';
import { EXAMPLES, type LabExample } from '@/lib/arduino-lab/examples';
import { blankProject, type LabMode, type LabProject } from '@/lib/arduino-lab/project';
import { createSimSession, detectBaud } from '@/lib/arduino-lab/sim/session';
import type { SimSession, SimStatus } from '@/lib/arduino-lab/sim/types';
import { describeUploadFailure, openBoardMonitor, portLabel, type BoardMonitor, type SerialPortLike } from '@/lib/arduino-lab/upload';
import BlocksEditor from './BlocksEditor';
import CircuitCanvas from './CircuitCanvas';
import CodeEditor from './CodeEditor';
import ConsolePanel from './ConsolePanel';
import Inspector from './Inspector';
import IssuesPanel from './IssuesPanel';
import Palette from './Palette';
import SerialMonitor from './SerialMonitor';
import TopBar from './TopBar';
import UploadDialog from './UploadDialog';
import {
  PREF_LIMITS,
  autosaveKey,
  downloadProject,
  loadAutosave,
  loadPrefs,
  readProjectFile,
  saveAutosave,
  savePrefs,
  type LabPrefs,
} from './persistence';
import Boundary from './shell/Boundary';
import { OutputBuffer, appendMessages, appendSerial } from './shell/buffers';
import ConfirmDialog from './shell/ConfirmDialog';
import { badgeText, plural } from './shell/format';
import NewProjectDialog, { type NewProjectKind } from './shell/NewProjectDialog';
import ResizeHandle from './shell/ResizeHandle';
import { isTypingTarget, shortcutFor } from './shell/shortcuts';
import { BUTTON_PLAIN, BUTTON_PRIMARY, FOCUS } from './shell/styles';
import {
  countIssues,
  initialState,
  labReducer,
  projectFromCircuit,
  selectCanRedo,
  selectCanUndo,
  selectIssues,
  selectPartLabels,
  type LabAction,
  type LabState,
} from './store';
import type { Selection } from './types';
import { boardMonitorBaud, boardMonitorNote, type BoardMonitorState } from './upload/model';

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

type BottomTab = 'serial' | 'console' | 'wiring';
const TAB_ORDER: readonly BottomTab[] = ['serial', 'console', 'wiring'];

/** A question the screen is asking before it goes on. */
type Dialog =
  | { kind: 'new' }
  | { kind: 'confirm'; title: string; message: string; confirmLabel: string; onConfirm(): void };

/** A short message that shows for a few seconds. */
interface Notice {
  id: number;
  tone: 'ok' | 'problem';
  text: string;
}

/** What the session last reported, as React state (so the canvas gets the new board when it changes). */
interface SimView {
  status: SimStatus;
  built: BuiltCircuit | null;
  baud: number | null;
}

const IDLE_SIM: SimView = { status: 'idle', built: null, baud: null };

/** The real board's Serial Monitor, while the Serial Monitor panel shows the board instead of the simulator. */
interface BoardView {
  state: BoardMonitorState;
  baud: number;
  portName: string;
}
const NO_DIAGNOSTICS: readonly Diagnostic[] = [];
const NO_MESSAGES: readonly ConsoleMessage[] = [];

/** How long after the last keystroke the sketch is checked for mistakes. */
const LINT_DELAY_MS = 700;
/** The inspector card is w-72 (288 px) with a 12 px margin: fitting keeps the circuit out from under it. */
const INSPECTOR_INSET = 288 + 24;
/** How long after the last change the project is autosaved. */
const AUTOSAVE_DELAY_MS = 600;
/** How long a notice stays. */
const NOTICE_MS = 7000;
/** Room the canvas and the palette keep when the code column is dragged wide (pixels). */
const ROOM_FOR_CANVAS = 480;
/** Room the editor keeps when the bottom panel is dragged tall (pixels). */
const ROOM_FOR_EDITOR = 160;

const REPLACE_WARNING = 'This replaces the circuit and the code you have now. Save them first if you want to keep them.';

/** The state the screen starts in: the autosaved project of this user, or a blank one. */
function startState(storageKey: string): LabState {
  const saved = loadAutosave(storageKey);
  return saved ? initialState(saved.project, saved.unsaved) : initialState(blankProject());
}

/** Shown in a pane whose content failed to draw. */
function PaneProblem({ what, onRetry }: { what: string; onRetry(): void }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 bg-white p-6 text-center">
      <AlertCircle size={28} className="text-amber-500" aria-hidden="true" />
      <p className="max-w-xs text-sm text-gray-600">{what} ran into a problem. Your work is safe.</p>
      <button type="button" onClick={onRetry} className={BUTTON_PLAIN}>
        <RefreshCw size={15} aria-hidden="true" />
        Try again
      </button>
    </div>
  );
}

/** One tab of the panel under the editor, with its count badge. */
function TabButton({
  id,
  panelId,
  active,
  label,
  count,
  tone,
  countWords,
  onSelect,
}: {
  id: string;
  panelId: string;
  active: boolean;
  label: string;
  count: number;
  tone: 'red' | 'amber';
  /** The count in words, for screen readers: "2 errors". */
  countWords: string;
  onSelect(): void;
}) {
  const badge = badgeText(count);
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={active}
      aria-controls={panelId}
      tabIndex={active ? 0 : -1}
      onClick={onSelect}
      className={`relative inline-flex h-10 items-center gap-1.5 px-3 text-sm font-bold ${
        active ? 'text-blue-700' : 'text-gray-500 hover:text-gray-800'
      } ${FOCUS} focus-visible:ring-inset focus-visible:ring-offset-0`}
    >
      {label}
      {badge && (
        <span
          className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5 text-white ${
            tone === 'red' ? 'bg-red-600' : 'bg-amber-600'
          }`}
        >
          <span aria-hidden="true">{badge}</span>
          <span className="sr-only">{countWords}</span>
        </span>
      )}
      {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-blue-600" aria-hidden="true" />}
    </button>
  );
}

// ---------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------

function LabScreen({ storageKey }: { storageKey: string }) {
  const [state, dispatch] = useReducer(labReducer, storageKey, startState);
  const { project, selection } = state;

  const [sim, setSim] = useState<SimView>(IDLE_SIM);
  const [starting, setStarting] = useState(false);
  const [serialText, setSerialText] = useState('');
  const [consoleMessages, setConsoleMessages] = useState<readonly ConsoleMessage[]>(NO_MESSAGES);
  const [diagnostics, setDiagnostics] = useState<readonly Diagnostic[]>(NO_DIAGNOSTICS);
  const [reveal, setReveal] = useState<{ line: number; column?: number; nonce: number } | null>(null);
  const [bottomTab, setBottomTab] = useState<BottomTab>('serial');
  const [showBlocksCode, setShowBlocksCode] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [boardView, setBoardView] = useState<BoardView | null>(null);
  /** What the real board printed; kept apart from the simulator's `serialText`. */
  const [boardText, setBoardText] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [prefs, setPrefs] = useState<LabPrefs>(() => loadPrefs());

  const running = sim.status === 'running' && sim.built !== null;

  // What callbacks need to read without being re-made on every render.
  const stateRef = useRef(state);
  stateRef.current = state;
  const runningRef = useRef(running);
  runningRef.current = running;
  const mutedRef = useRef(prefs.muted);
  mutedRef.current = prefs.muted;
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = dialog !== null || uploadOpen;

  const sessionRef = useRef<SimSession | null>(null);
  const aliveRef = useRef(false);
  const startingRef = useRef(false);
  const outputRef = useRef<OutputBuffer | null>(null);
  if (outputRef.current === null) outputRef.current = new OutputBuffer();
  const output = outputRef.current;
  const boardOutputRef = useRef<OutputBuffer | null>(null);
  if (boardOutputRef.current === null) boardOutputRef.current = new OutputBuffer();
  const boardOutput = boardOutputRef.current;
  const boardMonitorRef = useRef<BoardMonitor | null>(null);
  /** Goes up whenever the board monitor is closed, so an older open that finishes late is dropped. */
  const boardTokenRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const noticeId = useRef(0);
  const revealNonce = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const codeColumnRef = useRef<HTMLDivElement>(null);

  const say = useCallback((tone: Notice['tone'], text: string) => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, tone, text });
  }, []);

  // -------------------------------------------------------------------------
  // Output from the sketch: collected in a buffer, moved into state once per frame
  // -------------------------------------------------------------------------

  const flushOutput = useCallback(() => {
    frameRef.current = null;
    if (!aliveRef.current) return;
    const { serial, messages } = output.take();
    if (serial.length > 0) setSerialText((text) => appendSerial(text, serial));
    if (messages.length > 0) setConsoleMessages((list) => appendMessages(list, messages));
    const fromBoard = boardOutput.take().serial;
    if (fromBoard.length > 0) setBoardText((text) => appendSerial(text, fromBoard));
  }, [output, boardOutput]);

  const scheduleFlush = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(flushOutput);
  }, [flushOutput]);

  const pushConsole = useCallback(
    (message: ConsoleMessage) => {
      output.pushConsole(message);
      scheduleFlush();
    },
    [output, scheduleFlush],
  );

  const clearConsole = useCallback(() => {
    output.clearConsole();
    setConsoleMessages(NO_MESSAGES);
  }, [output]);

  const clearSerial = useCallback(() => {
    output.clearSerial();
    setSerialText('');
  }, [output]);

  // -------------------------------------------------------------------------
  // The real board's Serial Monitor (after an upload). Its text is kept apart
  // from the simulator's, so going back shows the simulator's text again.
  // -------------------------------------------------------------------------

  /** Stop listening to the board and show the simulator again. Resolves once the port is free for an upload. */
  const closeBoardMonitor = useCallback(async () => {
    boardTokenRef.current += 1;
    const monitor = boardMonitorRef.current;
    boardMonitorRef.current = null;
    boardOutput.clearSerial();
    if (aliveRef.current) setBoardView(null);
    if (monitor) await monitor.close();
  }, [boardOutput]);

  /** Listen to the board on `port` at the sketch's speed, in the Serial Monitor tab. */
  const openBoardSerial = useCallback(
    async (port: SerialPortLike) => {
      await closeBoardMonitor();
      if (!aliveRef.current) return;
      boardTokenRef.current += 1;
      const token = boardTokenRef.current;
      const current = (): boolean => aliveRef.current && token === boardTokenRef.current;
      const baud = boardMonitorBaud(detectBaud(stateRef.current.project.code));
      setBoardText('');
      setBoardView({ state: 'opening', baud, portName: portLabel(port) });
      setBottomTab('serial');
      setPrefs((p) => (p.codeHidden ? { ...p, codeHidden: false } : p));
      try {
        const monitor = await openBoardMonitor(
          port,
          baud,
          (text) => {
            if (!current()) return;
            boardOutput.pushSerial(text);
            scheduleFlush();
          },
          (error) => {
            if (!current()) return;
            const lost = boardMonitorRef.current;
            boardMonitorRef.current = null;
            void lost?.close();
            setBoardView((view) => (view ? { ...view, state: 'lost' } : view));
            pushConsole({ level: 'error', text: `${error.message} ${error.hint}`.trim() });
          },
        );
        if (!current()) {
          void monitor.close();
          return;
        }
        boardMonitorRef.current = monitor;
        setBoardView((view) => (view ? { ...view, state: 'open' } : view));
      } catch (error) {
        if (!current()) return;
        const { message, hint } = describeUploadFailure(error);
        setBoardView(null);
        pushConsole({ level: 'error', text: `${message} ${hint}`.trim() });
        say('problem', `${message} ${hint}`.trim());
      }
    },
    [closeBoardMonitor, boardOutput, scheduleFlush, pushConsole, say],
  );

  const sendBoardSerial = useCallback((text: string) => {
    // A failed write means the cable came out: the monitor's onLost says so.
    void boardMonitorRef.current?.write(text).catch(() => undefined);
  }, []);

  const clearBoardText = useCallback(() => {
    boardOutput.clearSerial();
    setBoardText('');
  }, [boardOutput]);

  // The port is released when the screen goes away.
  useEffect(
    () => () => {
      boardTokenRef.current += 1;
      const monitor = boardMonitorRef.current;
      boardMonitorRef.current = null;
      void monitor?.close();
    },
    [],
  );

  // -------------------------------------------------------------------------
  // The simulator session: one for the life of the screen
  // -------------------------------------------------------------------------

  useEffect(() => {
    aliveRef.current = true;
    const session = createSimSession({
      onConsole: (message) => {
        output.pushConsole(message);
        scheduleFlush();
      },
      onSerial: (text) => {
        output.pushSerial(text);
        scheduleFlush();
      },
      onStatus: (status) => {
        if (!aliveRef.current) return;
        const current = sessionRef.current;
        setSim({ status, built: current?.built ?? null, baud: current?.baud ?? null });
        if (status === 'error') {
          // The sketch stopped by itself: the console says why.
          setBottomTab('console');
          setPrefs((p) => (p.codeHidden ? { ...p, codeHidden: false } : p));
        }
      },
    });
    session.setMuted(mutedRef.current);
    sessionRef.current = session;
    return () => {
      aliveRef.current = false;
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      sessionRef.current = null;
      session.dispose();
    };
  }, [output, scheduleFlush]);

  useEffect(() => {
    sessionRef.current?.setMuted(prefs.muted);
  }, [prefs.muted]);

  const jumpToLine = useCallback((line: number, column?: number) => {
    revealNonce.current += 1;
    setReveal({ line, column, nonce: revealNonce.current });
    setPrefs((p) => (p.codeHidden ? { ...p, codeHidden: false } : p));
    if (stateRef.current.project.mode === 'blocks') setShowBlocksCode(true);
  }, []);

  const start = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    const { code, circuit, values, mode } = stateRef.current.project;
    clearConsole();
    clearSerial();
    try {
      // The Serial Monitor shows the simulator again while the simulation runs.
      await closeBoardMonitor();
      const result = await session.start({ code, circuit, values });
      if (!aliveRef.current) return;
      if (!result.ok) {
        setDiagnostics([...result.errors, ...result.warnings]);
        for (const error of result.errors) pushConsole({ level: 'error', text: error.message, line: error.line });
        const count = result.errors.length;
        pushConsole({
          level: 'info',
          text: `The simulation did not start: ${plural(count, 'problem')} in the code. Fix ${count === 1 ? 'it' : 'them'} and press Start again.`,
        });
        setBottomTab('console');
        const first = result.errors[0];
        if (first && mode === 'code') jumpToLine(first.line, first.column);
        else setPrefs((p) => (p.codeHidden ? { ...p, codeHidden: false } : p));
        return;
      }
      setDiagnostics(result.warnings.length > 0 ? result.warnings : NO_DIAGNOSTICS);
      for (const warning of result.warnings) pushConsole({ level: 'warn', text: warning.message, line: warning.line });
      const { errors } = countIssues(result.issues);
      if (errors > 0) {
        pushConsole({
          level: 'warn',
          text: `${plural(errors, 'wiring problem')}: the parts with a problem will not work. Open the Wiring tab to see what to fix.`,
        });
      }
    } finally {
      startingRef.current = false;
      if (aliveRef.current) setStarting(false);
    }
  }, [clearConsole, clearSerial, closeBoardMonitor, pushConsole, jumpToLine]);

  const stop = useCallback(() => {
    void sessionRef.current?.stop();
  }, []);

  const toggleRun = useCallback(() => {
    if (runningRef.current) stop();
    else void start();
  }, [start, stop]);

  const getMillis = useCallback(() => sessionRef.current?.millis() ?? 0, []);
  const onFrame = useCallback(() => sessionRef.current?.frame(), []);
  const onResetBoard = useCallback(() => {
    void sessionRef.current?.restart();
  }, []);
  const sendSerial = useCallback((text: string) => sessionRef.current?.sendSerial(text), []);

  // -------------------------------------------------------------------------
  // Editing
  // -------------------------------------------------------------------------

  /** A change to the circuit. The circuit is locked while the simulation runs. */
  const edit = useCallback((action: LabAction) => {
    if (runningRef.current) return;
    dispatch(action);
  }, []);

  const onSelect = useCallback((next: Selection | null) => dispatch({ type: 'select', selection: next }), []);
  const onMovePart = useCallback((partId: string, x: number, y: number) => edit({ type: 'movePart', partId, x, y }), [edit]);
  const onConnect = useCallback(
    (partId: string, terminal: string, pin: string) => edit({ type: 'connect', partId, terminal, pin }),
    [edit],
  );
  const onDisconnect = useCallback((partId: string, terminal: string) => edit({ type: 'disconnect', partId, terminal }), [edit]);
  const onDeleteSelection = useCallback(() => edit({ type: 'deleteSelection' }), [edit]);
  const onAddPart = useCallback((partType: string, variant?: string) => edit({ type: 'addPart', partType, variant }), [edit]);
  const onRenamePart = useCallback((partId: string, label: string) => edit({ type: 'renamePart', partId, label }), [edit]);
  const onSetProp = useCallback(
    (partId: string, key: string, value: string | number | boolean) => edit({ type: 'setProp', partId, key, value }),
    [edit],
  );
  const onSetWireColor = useCallback((wireId: string, color: string | null) => edit({ type: 'setWireColor', wireId, color }), [edit]);
  const onCloseInspector = useCallback(() => dispatch({ type: 'select', selection: null }), []);
  const onSelectPart = useCallback((partId: string) => dispatch({ type: 'select', selection: { kind: 'part', id: partId } }), []);
  const undo = useCallback(() => edit({ type: 'undo' }), [edit]);
  const redo = useCallback(() => edit({ type: 'redo' }), [edit]);

  /** A slider, press or switch moved: remember it, and tell the running sketch. */
  const onControl = useCallback((partId: string, key: string, value: number | boolean) => {
    dispatch({ type: 'setControl', partId, key, value });
    sessionRef.current?.setControl(partId, key, value);
  }, []);

  const onCodeChange = useCallback((code: string) => dispatch({ type: 'editCode', code }), []);
  const onBlocksChange = useCallback((workspace: unknown, code: string) => dispatch({ type: 'setBlocks', workspace, code }), []);
  const onRenameProject = useCallback((name: string) => dispatch({ type: 'renameProject', name }), []);
  const ignoreCodeChange = useCallback(() => undefined, []);

  const changeMode = useCallback((mode: LabMode) => {
    const current = stateRef.current;
    if (mode === current.project.mode) return;
    const go = (): void => {
      dispatch({ type: 'setMode', mode });
      setPrefs((p) => (p.codeHidden ? { ...p, codeHidden: false } : p));
    };
    if (mode === 'blocks' && current.codeEdited) {
      setDialog({
        kind: 'confirm',
        title: 'Switch to Blocks?',
        message:
          'Blocks write the code for you, so they will replace the code you typed. Save your project first if you want to keep that code.',
        confirmLabel: 'Switch to Blocks',
        onConfirm: go,
      });
      return;
    }
    go();
  }, []);

  // -------------------------------------------------------------------------
  // Projects: new, open, save, examples
  // -------------------------------------------------------------------------

  /** Put another project on screen. The running sketch is stopped first. */
  const load = useCallback(
    async (next: LabProject) => {
      await sessionRef.current?.stop();
      if (!aliveRef.current) return;
      clearConsole();
      clearSerial();
      setDiagnostics(NO_DIAGNOSTICS);
      setReveal(null);
      setBottomTab('serial');
      dispatch({ type: 'loadProject', project: next });
    },
    [clearConsole, clearSerial],
  );

  /** `load`, after asking when there is work that was never saved to a file. */
  const loadAfterAsking = useCallback(
    (title: string, next: LabProject) => {
      if (!stateRef.current.unsaved) {
        void load(next);
        return;
      }
      setDialog({
        kind: 'confirm',
        title,
        message: REPLACE_WARNING,
        confirmLabel: 'Replace my work',
        onConfirm: () => void load(next),
      });
    },
    [load],
  );

  const onNew = useCallback(() => setDialog({ kind: 'new' }), []);

  const onPickNew = useCallback(
    (kind: NewProjectKind) => {
      setDialog(null);
      const next = kind === 'zero1' ? projectFromCircuit('ZERO1 Smart Board', zero1Preset()) : projectFromCircuit('My circuit', blankPreset());
      void load(next);
    },
    [load],
  );

  const onPickExample = useCallback(
    (example: LabExample) => {
      const next = projectFromCircuit(example.title, example.circuit, example.code, example.values);
      loadAfterAsking(`Open the example "${example.title}"?`, next);
    },
    [loadAfterAsking],
  );

  const onOpen = useCallback(() => fileInputRef.current?.click(), []);
  const openUpload = useCallback(() => setUploadOpen(true), []);
  const closeUpload = useCallback(() => setUploadOpen(false), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const onFileChosen = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = ''; // so that choosing the same file again is still a change
      if (!file) return;
      const next = await readProjectFile(file);
      if (!aliveRef.current) return;
      if (!next) {
        say('problem', `"${file.name}" is not an Arduino Lab project, so it was not opened. Project files end in .rhlab.json.`);
        return;
      }
      loadAfterAsking(`Open "${next.name}"?`, next);
    },
    [loadAfterAsking, say],
  );

  const onSave = useCallback(() => {
    const fileName = downloadProject(stateRef.current.project);
    if (fileName) {
      dispatch({ type: 'markSaved' });
      say('ok', `Saved as ${fileName}. Look in your Downloads folder.`);
    } else {
      say('problem', 'The project could not be saved to a file. Try again.');
    }
  }, [say]);

  // -------------------------------------------------------------------------
  // Autosave and preferences
  // -------------------------------------------------------------------------

  const savedRef = useRef<{ project: LabProject; unsaved: boolean }>({ project: state.project, unsaved: state.unsaved });
  const autosaveFailed = useRef(false);

  const autosaveNow = useCallback(() => {
    const current = stateRef.current;
    const saved = savedRef.current;
    if (saved.project === current.project && saved.unsaved === current.unsaved) return;
    savedRef.current = { project: current.project, unsaved: current.unsaved };
    const ok = saveAutosave(storageKey, current.project, current.unsaved);
    if (!ok && !autosaveFailed.current && aliveRef.current) {
      autosaveFailed.current = true;
      say('problem', 'Your work could not be kept in this browser. Use Save to keep it in a file.');
    }
    if (ok) autosaveFailed.current = false;
  }, [storageKey, say]);

  useEffect(() => {
    const timer = window.setTimeout(autosaveNow, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state.project, state.unsaved, autosaveNow]);

  // Leaving the page (or just hiding the tab) must not lose the last half second.
  useEffect(() => {
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') autosaveNow();
    };
    window.addEventListener('pagehide', autosaveNow);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', autosaveNow);
      document.removeEventListener('visibilitychange', onHide);
      autosaveNow();
    };
  }, [autosaveNow]);

  useEffect(() => {
    const timer = window.setTimeout(() => savePrefs(prefs), 300);
    return () => window.clearTimeout(timer);
  }, [prefs]);

  // -------------------------------------------------------------------------
  // Live syntax check, notices, page title, keyboard
  // -------------------------------------------------------------------------

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const result = transpile(project.code);
        const found = result.ok ? result.warnings : [...result.errors, ...result.warnings];
        setDiagnostics(found.length > 0 ? found : NO_DIAGNOSTICS);
      } catch {
        // transpile() never throws by contract; a surprise here must not cost the student their editor.
      }
    }, LINT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [project.code]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice((n) => (n && n.id === notice.id ? null : n)), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const before = document.title;
    document.title = `${project.name} · Arduino Lab | RoboHolic`;
    return () => {
      document.title = before;
    };
  }, [project.name]);

  useEffect(() => {
    // In the capture phase, so that Ctrl+Enter starts the simulation instead of adding a line in the editor.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      const shortcut = shortcutFor(event, isTypingTarget(event.target));
      if (!shortcut) return;
      event.preventDefault();
      if (overlayOpenRef.current) return; // a dialog is asking something: answer that first
      event.stopPropagation();
      if (shortcut === 'toggleRun') toggleRun();
      else if (shortcut === 'save') onSave();
      else if (shortcut === 'undo') undo();
      else redo();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [toggleRun, onSave, undo, redo]);

  // -------------------------------------------------------------------------
  // What is shown
  // -------------------------------------------------------------------------

  // While running, the session's own list also holds parts that could not be built.
  const issues = running && sim.built ? sim.built.issues : selectIssues(state);
  const issueCounts = useMemo(() => countIssues(issues), [issues]);
  const consoleErrors = useMemo(() => consoleMessages.reduce((n, m) => (m.level === 'error' ? n + 1 : n), 0), [consoleMessages]);
  const partLabels = selectPartLabels(state);
  const blocksMode = project.mode === 'blocks';

  /** How wide the code column can be dragged in this window, and how tall the bottom panel in this column. */
  const roomForCode = useCallback(() => window.innerWidth - ROOM_FOR_CANVAS, []);
  const roomForBottom = useCallback(() => {
    const column = codeColumnRef.current?.clientHeight ?? 0;
    return column > 0 ? column - ROOM_FOR_EDITOR : PREF_LIMITS.bottomHeight.max;
  }, []);
  const setCodeWidth = useCallback((codeWidth: number) => setPrefs((p) => ({ ...p, codeWidth })), []);
  const setBottomHeight = useCallback((bottomHeight: number) => setPrefs((p) => ({ ...p, bottomHeight })), []);
  const toggleCode = useCallback(() => setPrefs((p) => ({ ...p, codeHidden: !p.codeHidden })), []);
  const toggleMute = useCallback(() => setPrefs((p) => ({ ...p, muted: !p.muted })), []);

  // The pieces below do not depend on what the sketch prints, so they are made
  // once per real change: a sketch that prints on every frame redraws only the
  // Serial Monitor, not the whole screen.
  const canUndo = selectCanUndo(state);
  const canRedo = selectCanRedo(state);
  const topBar = useMemo(
    () => (
      <TopBar
        name={project.name}
        onRename={onRenameProject}
        unsaved={state.unsaved}
        onNew={onNew}
        onOpen={onOpen}
        onSave={onSave}
        examples={EXAMPLES}
        onPickExample={onPickExample}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        mode={project.mode}
        onMode={changeMode}
        codeHidden={prefs.codeHidden}
        onToggleCode={toggleCode}
        running={running}
        starting={starting}
        onStart={start}
        onStop={stop}
        getMillis={getMillis}
        muted={prefs.muted}
        onToggleMute={toggleMute}
        onUpload={openUpload}
      />
    ),
    [
      project.name,
      project.mode,
      state.unsaved,
      canUndo,
      canRedo,
      prefs.codeHidden,
      prefs.muted,
      running,
      starting,
      onRenameProject,
      onNew,
      onOpen,
      onSave,
      onPickExample,
      undo,
      redo,
      changeMode,
      toggleCode,
      start,
      stop,
      getMillis,
      toggleMute,
      openUpload,
    ],
  );

  const palette = useMemo(
    () => (
      <Palette
        disabled={running}
        onAdd={onAddPart}
        className="max-h-60 w-full shrink-0 border-b lg:max-h-none lg:w-56 lg:border-b-0 lg:border-r"
      />
    ),
    [running, onAddPart],
  );

  const built = running ? sim.built : null;
  const canvas = useMemo(
    () => (
      <CircuitCanvas
        circuit={project.circuit}
        issues={issues}
        values={project.values}
        selection={selection}
        running={running}
        built={built}
        onFrame={onFrame}
        onSelect={onSelect}
        onMovePart={onMovePart}
        onConnect={onConnect}
        onDeleteSelection={onDeleteSelection}
        onControl={onControl}
        onResetBoard={onResetBoard}
        fitNonce={state.fitNonce}
        fitInsetRight={selection ? INSPECTOR_INSET : 0}
      />
    ),
    [
      project.circuit,
      project.values,
      issues,
      selection,
      running,
      built,
      state.fitNonce,
      onFrame,
      onSelect,
      onMovePart,
      onConnect,
      onDeleteSelection,
      onControl,
      onResetBoard,
    ],
  );

  const inspector = useMemo(
    () => (
      <Inspector
        circuit={project.circuit}
        selection={selection}
        issues={issues}
        onRenamePart={onRenamePart}
        onSetProp={onSetProp}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
        onSetWireColor={onSetWireColor}
        onDelete={onDeleteSelection}
        onClose={onCloseInspector}
        className="absolute right-3 top-3 max-h-[calc(100%-1.5rem)]"
      />
    ),
    [
      project.circuit,
      selection,
      issues,
      onRenamePart,
      onSetProp,
      onConnect,
      onDisconnect,
      onSetWireColor,
      onDeleteSelection,
      onCloseInspector,
    ],
  );

  const sizes = { '--code-w': `${prefs.codeWidth}px`, '--bottom-h': `${prefs.bottomHeight}px` } as CSSProperties;
  const hideOnWide = prefs.codeHidden ? 'lg:hidden' : '';

  /** Left and right arrows move between the tabs, as in any tab list. */
  const onTabKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = TAB_ORDER.indexOf(bottomTab);
    const next = TAB_ORDER[(index + (event.key === 'ArrowRight' ? 1 : TAB_ORDER.length - 1)) % TAB_ORDER.length];
    setBottomTab(next);
    document.getElementById(`arduino-lab-tab-${next}`)?.focus();
  };

  const consolePanel = useMemo(
    () => <ConsolePanel messages={consoleMessages} onJump={jumpToLine} onClear={clearConsole} className="h-full w-full" />,
    [consoleMessages, jumpToLine, clearConsole],
  );
  const issuesPanel = useMemo(
    () => <IssuesPanel issues={issues} partLabels={partLabels} onSelectPart={onSelectPart} className="h-full w-full" />,
    [issues, partLabels, onSelectPart],
  );

  const tabs: { key: BottomTab; label: string; count: number; tone: 'red' | 'amber'; countWords: string; panel: ReactNode }[] = [
    {
      key: 'serial',
      label: 'Serial Monitor',
      count: 0,
      tone: 'red',
      countWords: '',
      panel: (
        <div className="flex h-full min-h-0 w-full flex-col">
          {boardView && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-blue-100 bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
              <Usb size={13} className="shrink-0" aria-hidden="true" />
              <span aria-live="polite" className="min-w-0 flex-1">
                {boardMonitorNote(boardView.state, boardView.portName)}
              </span>
              <button
                type="button"
                onClick={() => void closeBoardMonitor()}
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 font-bold text-blue-700 hover:bg-blue-100 ${FOCUS}`}
              >
                <Cpu size={13} aria-hidden="true" />
                Back to the simulator
              </button>
            </div>
          )}
          <SerialMonitor
            text={boardView ? boardText : serialText}
            baud={boardView ? boardView.baud : sim.baud}
            canSend={boardView ? boardView.state === 'open' : running}
            onSend={boardView ? sendBoardSerial : sendSerial}
            onClear={boardView ? clearBoardText : clearSerial}
            source={boardView ? 'board' : 'simulator'}
            className="min-h-0 w-full flex-1"
          />
        </div>
      ),
    },
    {
      key: 'console',
      label: 'Console',
      count: consoleErrors,
      tone: 'red',
      countWords: plural(consoleErrors, 'error'),
      panel: consolePanel,
    },
    {
      key: 'wiring',
      label: 'Wiring',
      count: issueCounts.errors > 0 ? issueCounts.errors : issueCounts.warnings,
      tone: issueCounts.errors > 0 ? 'red' : 'amber',
      countWords: issueCounts.errors > 0 ? plural(issueCounts.errors, 'problem') : plural(issueCounts.warnings, 'note'),
      panel: issuesPanel,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFF] lg:h-screen lg:min-h-0 lg:overflow-hidden" style={sizes}>
      {topBar}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {palette}

        {/* The canvas, with the inspector floating over its top-right corner. */}
        <main
          aria-label="Circuit"
          className="relative h-[62vh] min-h-[320px] w-full shrink-0 lg:h-auto lg:min-h-0 lg:w-auto lg:min-w-0 lg:flex-1"
        >
          <Boundary name="the circuit canvas" fallback={(retry) => <PaneProblem what="The circuit view" onRetry={retry} />}>
            {canvas}
          </Boundary>
          {!running && inspector}
        </main>

        <ResizeHandle
          axis="column"
          value={prefs.codeWidth}
          min={PREF_LIMITS.codeWidth.min}
          max={PREF_LIMITS.codeWidth.max}
          roomNow={roomForCode}
          growsBackwards
          onChange={setCodeWidth}
          label="Resize the code panel"
          className={`hidden lg:flex ${hideOnWide}`}
        />

        {/* The code column: the editor (or the blocks) on top, the output panels below. */}
        <div
          ref={codeColumnRef}
          className={`flex h-[85vh] min-h-[480px] w-full shrink-0 flex-col border-t border-gray-200 bg-white lg:h-auto lg:min-h-0 lg:w-[var(--code-w)] lg:min-w-[320px] lg:max-w-[calc(100vw-30rem)] lg:border-t-0 ${hideOnWide}`}
        >
          <Boundary name="the editor" resetKey={project.mode} fallback={(retry) => <PaneProblem what="The editor" onRetry={retry} />}>
            {blocksMode ? (
              <section aria-label="Blocks" className="flex min-h-0 flex-1 flex-col">
                <BlocksEditor circuit={project.circuit} workspace={project.blocks} onChange={onBlocksChange} className="min-h-0 flex-1" />
                <button
                  type="button"
                  aria-expanded={showBlocksCode}
                  onClick={() => setShowBlocksCode((shown) => !shown)}
                  className={`flex h-9 shrink-0 items-center gap-1.5 border-t border-gray-200 bg-gray-50 px-3 text-xs font-bold text-gray-700 hover:bg-gray-100 ${FOCUS} focus-visible:ring-inset focus-visible:ring-offset-0`}
                >
                  {showBlocksCode ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
                  {showBlocksCode ? 'Hide code' : 'Show code'}
                  <span className="font-normal text-gray-500">the Arduino code your blocks make</span>
                </button>
                {showBlocksCode && (
                  <CodeEditor
                    value={project.code}
                    onChange={ignoreCodeChange}
                    readOnly
                    diagnostics={diagnostics}
                    reveal={reveal}
                    className="h-[40%] min-h-[120px] shrink-0 border-t border-gray-200"
                  />
                )}
              </section>
            ) : (
              <section aria-label="Code" className="flex min-h-0 flex-1 flex-col">
                <CodeEditor value={project.code} onChange={onCodeChange} diagnostics={diagnostics} reveal={reveal} className="min-h-0 flex-1" />
              </section>
            )}
          </Boundary>

          <ResizeHandle
            axis="row"
            value={prefs.bottomHeight}
            min={PREF_LIMITS.bottomHeight.min}
            max={PREF_LIMITS.bottomHeight.max}
            roomNow={roomForBottom}
            growsBackwards
            onChange={setBottomHeight}
            label="Resize the Serial Monitor and Console panel"
          />

          <div className="flex h-[var(--bottom-h)] max-h-[70%] min-h-[120px] shrink-0 flex-col">
            <div
              role="tablist"
              aria-label="Output"
              onKeyDown={onTabKey}
              className="flex shrink-0 items-center border-b border-gray-200 bg-white px-1"
            >
              {tabs.map((tab) => (
                <TabButton
                  key={tab.key}
                  id={`arduino-lab-tab-${tab.key}`}
                  panelId={`arduino-lab-panel-${tab.key}`}
                  active={bottomTab === tab.key}
                  label={tab.label}
                  count={tab.count}
                  tone={tab.tone}
                  countWords={tab.countWords}
                  onSelect={() => setBottomTab(tab.key)}
                />
              ))}
            </div>
            {/* All three stay mounted so that the Serial Monitor keeps its settings and its place; the hidden ones are only made invisible. */}
            <div className="relative min-h-0 flex-1">
              <Boundary name="the output panels" fallback={(retry) => <PaneProblem what="This panel" onRetry={retry} />}>
                {tabs.map((tab) => (
                  <div
                    key={tab.key}
                    role="tabpanel"
                    id={`arduino-lab-panel-${tab.key}`}
                    aria-labelledby={`arduino-lab-tab-${tab.key}`}
                    className={`absolute inset-0 flex ${bottomTab === tab.key ? '' : 'pointer-events-none invisible'}`}
                  >
                    {tab.panel}
                  </div>
                ))}
              </Boundary>
            </div>
          </div>
        </div>
      </div>

      <label htmlFor="arduino-lab-open-file" className="sr-only">
        Open a project file
      </label>
      <input
        id="arduino-lab-open-file"
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        tabIndex={-1}
        onChange={onFileChosen}
        className="sr-only"
      />

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div
            role={notice.tone === 'problem' ? 'alert' : 'status'}
            className={`pointer-events-auto flex max-w-xl items-start gap-2 rounded-xl border px-4 py-3 text-sm shadow-lg ${
              notice.tone === 'problem' ? 'border-red-200 bg-red-50 text-red-800' : 'border-green-200 bg-green-50 text-green-900'
            }`}
          >
            {notice.tone === 'problem' ? (
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Close this message"
              className={`-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 ${FOCUS}`}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {dialog?.kind === 'new' && <NewProjectDialog unsaved={state.unsaved} onPick={onPickNew} onCancel={closeDialog} />}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          title={dialog.title}
          message={dialog.message}
          confirmLabel={dialog.confirmLabel}
          onCancel={closeDialog}
          onConfirm={() => {
            const { onConfirm } = dialog;
            setDialog(null);
            onConfirm();
          }}
        />
      )}

      {/* Keys pressed in the upload dialog are for the dialog, not for the canvas behind it. */}
      <div onKeyDown={(event) => event.stopPropagation()}>
        <UploadDialog
          open={uploadOpen}
          code={project.code}
          projectName={project.name}
          onClose={closeUpload}
          onConsole={pushConsole}
          onJump={jumpToLine}
          onBeforeUpload={closeBoardMonitor}
          onOpenMonitor={openBoardSerial}
        />
      </div>
    </div>
  );
}

/** What is left of the screen if the lab itself fails: the work is in the autosave, a reload brings it back. */
function LabProblem() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFF] p-6">
      <div className="max-w-md rounded-2xl border border-gray-100 bg-white p-8 text-center shadow-sm">
        <AlertCircle size={32} className="mx-auto mb-3 text-amber-500" aria-hidden="true" />
        <h1 className="mb-2 text-xl font-black text-gray-900">The Arduino Lab ran into a problem</h1>
        <p className="mb-5 text-sm leading-relaxed text-gray-600">Your circuit and your code are kept in this browser. Reload the page to carry on.</p>
        <button type="button" onClick={() => window.location.reload()} className={BUTTON_PRIMARY}>
          <RefreshCw size={15} aria-hidden="true" />
          Reload the page
        </button>
      </div>
    </div>
  );
}

/**
 * The Arduino Lab screen (docs/ARDUINO_LAB.md §10): parts palette, circuit
 * canvas, code editor or blocks, Serial Monitor, Console and Wiring panels,
 * around one project and one simulator session.
 */
export default function ArduinoLab() {
  const { firebaseUser } = useAuth();
  // One autosave per signed-in user; 'anon' in demo mode, where nobody is signed in.
  const storageKey = autosaveKey(firebaseUser?.uid);
  return (
    <Boundary name="the lab" fallback={<LabProblem />}>
      {/* Another user means another project: start the screen afresh. */}
      <LabScreen key={storageKey} storageKey={storageKey} />
    </Boundary>
  );
}
