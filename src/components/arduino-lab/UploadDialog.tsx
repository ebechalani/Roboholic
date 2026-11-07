'use client';

/**
 * Sends the sketch to a real board (docs/ARDUINO_LAB.md §8): choose the board,
 * pick the USB port, compile, write, verify. The state lives in
 * `upload/model.ts` as plain data; this file asks the browser for the port,
 * runs `uploadSketch`, and draws the state.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCircle, Circle, Loader2, RefreshCw, Terminal, Upload, Usb } from 'lucide-react';
import type { ConsoleMessage } from '@/lib/arduino-lab/engine/types';
import { COMPILER_URL, hasCompiler } from '@/lib/arduino-lab/config';
import {
  BOARDS,
  UNO_BOARD,
  boardById,
  describeUploadFailure,
  isWebSerialSupported,
  portLabel,
  rememberedPorts,
  requestBoardPort,
  uploadSketch,
  type BoardProfile,
  type SerialPortLike,
  type UploadStatus,
} from '@/lib/arduino-lab/upload';
import Modal from './shell/Modal';
import { BUTTON_PLAIN, BUTTON_PRIMARY, FIELD, FIELD_LABEL, FOCUS, UPLOAD_GRADIENT } from './shell/styles';
import {
  IDLE_PHASE,
  canChooseBoard,
  canClose,
  cancelChoice,
  compileErrorMessages,
  failedStep,
  offerLabel,
  portToOffer,
  sizePercent,
  sizeText,
  stepViews,
  successMessages,
  uploadAvailability,
  type PortOffer,
  type StepView,
  type UploadAvailability,
  type UploadPhase,
} from './upload/model';
import { compileToken } from './upload/token';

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
  /**
   * Called once the port is chosen and before it is opened for the upload:
   * the shell closes the board's Serial Monitor here (a port has one user at
   * a time).
   */
  onBeforeUpload?(): void | Promise<void>;
  /** "Open the Serial Monitor" was pressed after a successful upload. */
  onOpenMonitor?(port: SerialPortLike, board: BoardProfile): void;
}

// ---------------------------------------------------------------------------
// The view: draws a phase, knows nothing of the browser
// ---------------------------------------------------------------------------

/** Everything the drawing needs. Exported so the states can be rendered in tests. */
export interface UploadDialogViewProps {
  availability: UploadAvailability;
  board: BoardProfile;
  phase: UploadPhase;
  /** A port that can be used with one click, if any. */
  offer: PortOffer<SerialPortLike> | null;
  /** Name of the port in use, once one is chosen. */
  portName: string | null;
  onBoard(id: string): void;
  /** The big button: `port` is the offered port, or null to open the browser's list. */
  onStart(port: SerialPortLike | null): void;
  onCancel(): void;
  /** "Try again" after a failure: starts over at once, with the same port when there is one. */
  onRetry(): void;
  onErrorClick(line: number): void;
  onOpenMonitor(): void;
  onClose(): void;
}

const STEP_ICON_CLASS = 'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full';

function StepIcon({ state }: { state: StepView['state'] }) {
  switch (state) {
    case 'done':
      return (
        <span className={`${STEP_ICON_CLASS} bg-green-600 text-white`}>
          <Check size={13} aria-hidden="true" />
          <span className="sr-only">Done: </span>
        </span>
      );
    case 'active':
      return (
        <span className={`${STEP_ICON_CLASS} bg-blue-600 text-white`}>
          <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          <span className="sr-only">Now: </span>
        </span>
      );
    case 'failed':
      return (
        <span className={`${STEP_ICON_CLASS} bg-red-600 text-white`}>
          <AlertCircle size={13} aria-hidden="true" />
          <span className="sr-only">Problem: </span>
        </span>
      );
    default:
      return (
        <span className={`${STEP_ICON_CLASS} text-gray-300`}>
          <Circle size={13} aria-hidden="true" />
        </span>
      );
  }
}

/** One step of the list, with its progress bar while it is the active one. */
function StepRow({ step, portName }: { step: StepView; portName: string | null }) {
  const tone = step.state === 'failed' ? 'text-red-800' : step.state === 'todo' ? 'text-gray-400' : 'text-gray-900';
  const showPort = step.id === 'port' && portName !== null && step.state !== 'todo';
  const busy = step.state === 'active' && step.id !== 'board';
  return (
    <li data-step={step.id} data-state={step.state} className="flex gap-3 py-1.5">
      <StepIcon state={step.state} />
      <div className="min-w-0 flex-1">
        <div className={`flex flex-wrap items-baseline gap-x-2 text-sm font-bold ${tone}`}>
          {step.label}
          {showPort && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500">
              <Usb size={12} aria-hidden="true" />
              {portName}
            </span>
          )}
        </div>
        {step.detail !== '' && <p className={`text-xs ${step.state === 'failed' ? 'text-red-700' : 'text-gray-500'}`}>{step.detail}</p>}
        {busy && (
          <div
            role="progressbar"
            aria-label={step.label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={step.progress === null ? undefined : Math.round(step.progress * 100)}
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100"
          >
            {step.progress === null ? (
              <div className="h-full w-1/3 animate-pulse rounded-full bg-blue-500" />
            ) : (
              <div className="h-full rounded-full bg-blue-600 transition-[width]" style={{ width: `${Math.round(step.progress * 100)}%` }} />
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** A memory size with its bar: "Program  uses 2 156 of 32 256 bytes  7%". */
function SizeRow({ label, used, max }: { label: string; used: number; max: number }) {
  const percent = sizePercent(used, max);
  const full = percent >= 90;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-bold text-gray-800">{label}</span>
        <span className="whitespace-nowrap text-gray-600">
          {sizeText(used, max)} <span className="text-gray-400">({percent}%)</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
        <div className={`h-full rounded-full ${full ? 'bg-amber-500' : 'bg-green-600'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** The dialog's content for one phase. */
export function UploadDialogView({
  availability,
  board,
  phase,
  offer,
  portName,
  onBoard,
  onStart,
  onCancel,
  onRetry,
  onErrorClick,
  onOpenMonitor,
  onClose,
}: UploadDialogViewProps) {
  const boardFieldId = useId();
  const closable = canClose(phase);
  const close = closable ? onClose : () => undefined;

  if (availability === 'no-serial') {
    return (
      <Modal title="Upload to your board" onClose={onClose}>
        <p className="mb-5 text-sm leading-relaxed text-gray-600">
          Uploading needs Google Chrome or Microsoft Edge on a computer, because only those browsers can talk to a board
          over USB. Open the lab there when you want to send your sketch to a real Arduino. The simulator works in every
          browser.
        </p>
        <div className="flex justify-end">
          <button type="button" autoFocus onClick={onClose} className={BUTTON_PLAIN}>
            Close
          </button>
        </div>
      </Modal>
    );
  }

  if (availability === 'no-compiler') {
    return (
      <Modal title="Upload to your board" onClose={onClose}>
        <p className="mb-5 text-sm leading-relaxed text-gray-600">
          Uploading to a real board is not set up on this site yet. Ask your coach about it. Your sketch still runs in
          the simulator.
        </p>
        <div className="flex justify-end">
          <button type="button" autoFocus onClick={onClose} className={BUTTON_PLAIN}>
            Close
          </button>
        </div>
      </Modal>
    );
  }

  const steps = stepViews(phase);
  const cancel = cancelChoice(phase);

  return (
    <Modal title="Upload to your board" onClose={close} width="max-w-lg">
      <p className="mb-4 text-sm text-gray-500">
        Plug your Arduino into a USB port, then press the button. The sketch in the editor is compiled and written to
        the board.
      </p>

      <div className="mb-4">
        <label htmlFor={boardFieldId} className={FIELD_LABEL}>
          Board
        </label>
        <select
          id={boardFieldId}
          value={board.id}
          disabled={!canChooseBoard(phase)}
          onChange={(event) => onBoard(event.target.value)}
          className={FIELD}
        >
          {BOARDS.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </select>
      </div>

      <ol aria-label="Upload steps" className="mb-4 divide-y divide-gray-100 rounded-xl border border-gray-200 px-3 py-1">
        {steps.map((step) => (
          <StepRow key={step.id} step={step} portName={portName} />
        ))}
      </ol>

      {phase.kind === 'idle' && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => onStart(offer ? offer.port : null)}
            className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-bold text-white hover:opacity-90 ${FOCUS}`}
            style={{ background: UPLOAD_GRADIENT }}
          >
            <Upload size={18} aria-hidden="true" />
            {offer ? offerLabel(offer.why) : 'Upload to the board'}
          </button>
          {offer && (
            <p className="text-center text-xs text-gray-500">
              <Usb size={12} className="mr-1 inline-block align-[-2px]" aria-hidden="true" />
              {portLabel(offer.port)}
              {' · '}
              <button type="button" onClick={() => onStart(null)} className={`font-bold text-blue-700 hover:underline ${FOCUS} rounded`}>
                Choose another port
              </button>
            </p>
          )}
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={onClose} className={BUTTON_PLAIN}>
              Close
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'port' && (
        <p className="text-sm text-gray-600">
          Pick your board in the list the browser is showing. If the list is empty, check the USB cable.
        </p>
      )}

      {phase.kind === 'working' && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {cancel === 'abort' ? (
            <button type="button" autoFocus onClick={onCancel} className={BUTTON_PLAIN}>
              Cancel
            </button>
          ) : (
            <p className="text-sm text-gray-600" role="status">
              Writing has started, so it has to finish. It takes a few seconds. Keep the cable plugged in.
            </p>
          )}
        </div>
      )}

      {phase.kind === 'errors' && (
        <div>
          <h3 className="mb-1 text-sm font-bold text-red-800">The sketch has mistakes, so it was not sent</h3>
          <p className="mb-2 text-xs text-gray-500">Click a line to go to it in your code. Fix the mistakes, then press Upload again.</p>
          <ul className="mb-4 max-h-48 divide-y divide-red-100 overflow-y-auto rounded-xl border border-red-200 bg-red-50">
            {phase.errors.map((error, index) => (
              <li key={index} className="px-3 py-2 text-sm text-red-900">
                {error.line !== null && error.line >= 1 ? (
                  <button
                    type="button"
                    onClick={() => onErrorClick(error.line as number)}
                    title={`Go to line ${error.line} in your code`}
                    className={`flex w-full items-start gap-2 text-left hover:underline ${FOCUS} rounded`}
                  >
                    <span className="shrink-0 rounded bg-red-100 px-1.5 text-xs font-bold leading-5 text-red-800">line {error.line}</span>
                    <span>{error.message}</span>
                  </button>
                ) : (
                  <span>{error.message}</span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus onClick={onClose} className={BUTTON_PLAIN}>
              Close
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'failed' && (
        <div>
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-bold text-red-900">{phase.message}</p>
              <p className="text-red-800">{phase.hint}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {offer && (
              <button
                type="button"
                onClick={() => onStart(null)}
                className={`mr-auto rounded text-sm font-bold text-blue-700 hover:underline ${FOCUS}`}
              >
                Choose another port
              </button>
            )}
            <button type="button" onClick={onClose} className={BUTTON_PLAIN}>
              Close
            </button>
            <button type="button" autoFocus onClick={onRetry} className={BUTTON_PRIMARY}>
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'done' && (
        <div>
          <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
            <CheckCircle size={16} className="mt-0.5 shrink-0 text-green-700" aria-hidden="true" />
            <p className="font-bold">Your sketch is on the {board.name} and running.</p>
          </div>
          <div className="mb-3 flex flex-col gap-2 rounded-xl border border-gray-200 px-3 py-2">
            <SizeRow label="Program" used={phase.sizes.program} max={phase.sizes.programMax} />
            <SizeRow label="Memory for variables" used={phase.sizes.data} max={phase.sizes.dataMax} />
          </div>
          {phase.warnings.length > 0 && (
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <p className="mb-1 font-bold">The compiler has {phase.warnings.length === 1 ? 'a note' : 'some notes'} about the sketch. It still works.</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {phase.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className={BUTTON_PLAIN}>
              Close
            </button>
            <button type="button" autoFocus onClick={onOpenMonitor} className={BUTTON_PRIMARY}>
              <Terminal size={15} aria-hidden="true" />
              Open the Serial Monitor
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// The dialog: talks to the browser and to the upload library
// ---------------------------------------------------------------------------

/**
 * Sends the sketch to a real board: compile, pick the USB port, flash. Mounted
 * all the time; draws nothing while `open` is false.
 */
export default function UploadDialog({ open, code, onClose, onConsole, onJump, onBeforeUpload, onOpenMonitor }: UploadDialogProps) {
  const [boardId, setBoardId] = useState(UNO_BOARD.id);
  const [phase, setPhase] = useState<UploadPhase>(IDLE_PHASE);
  const [remembered, setRemembered] = useState<readonly SerialPortLike[]>([]);
  /** The port this dialog last used, offered again for the next try. */
  const [port, setPort] = useState<SerialPortLike | null>(null);

  const aliveRef = useRef(true);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const availability = uploadAvailability(isWebSerialSupported(), hasCompiler());
  const board = boardById(boardId) ?? UNO_BOARD;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // The boards the browser remembers, looked up each time the dialog opens.
  useEffect(() => {
    if (!open || availability !== 'ok') return;
    let stale = false;
    void rememberedPorts().then((ports) => {
      if (!stale && aliveRef.current) setRemembered(ports);
    });
    return () => {
      stale = true;
    };
  }, [open, availability]);

  const run = useCallback(
    async (chosen: SerialPortLike | null) => {
      if (busyRef.current) return;
      busyRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      /** The dialog was closed or Cancel pressed before `uploadSketch` started: go to the `catch` below. */
      const checkStopped = (): void => {
        if (controller.signal.aborted) throw new Error('cancelled');
      };
      const target = boardById(boardId) ?? UNO_BOARD;
      let usePort: SerialPortLike | null = chosen;
      let last: UploadStatus | null = null;
      try {
        if (usePort === null) {
          // The browser shows its port list only right after a click: ask before anything else.
          setPhase({ kind: 'port' });
          usePort = await requestBoardPort();
        }
        if (!aliveRef.current) return;
        checkStopped();
        setPort(usePort);
        setPhase({ kind: 'working', status: { stage: 'compile', done: 0, total: 1 } });
        // A port has one user at a time: the board's Serial Monitor must let go of it first.
        await onBeforeUpload?.();
        checkStopped();
        const token = await compileToken();
        checkStopped();
        const outcome = await uploadSketch({
          code,
          board: target,
          port: usePort,
          compilerUrl: COMPILER_URL,
          token,
          signal: controller.signal,
          onStage: (status) => {
            last = status;
            if (aliveRef.current) setPhase({ kind: 'working', status });
          },
        });
        if (!aliveRef.current) return;
        if (!outcome.ok) {
          setPhase({ kind: 'errors', errors: outcome.errors });
          for (const message of compileErrorMessages(outcome.errors, outcome.output)) onConsole(message);
          return;
        }
        setPhase({ kind: 'done', sizes: outcome.sizes, warnings: outcome.warnings, flash: outcome.flash });
        for (const message of successMessages(target, outcome.sizes, outcome.warnings)) onConsole(message);
      } catch (error) {
        if (!aliveRef.current) return;
        if (controller.signal.aborted) {
          setPhase(IDLE_PHASE);
          onConsole({ level: 'info', text: 'The upload was cancelled. Nothing was sent to the board.' });
          return;
        }
        const { message, hint } = describeUploadFailure(error);
        setPhase({ kind: 'failed', step: failedStep(last, usePort !== null), message, hint });
        onConsole({ level: 'error', text: `${message} ${hint}`.trim() });
      } finally {
        busyRef.current = false;
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [boardId, code, onBeforeUpload, onConsole],
  );

  const onStart = useCallback((chosen: SerialPortLike | null) => void run(chosen), [run]);

  const onCancel = useCallback(() => {
    if (cancelChoice(phaseRef.current) !== 'abort') return;
    abortRef.current?.abort();
  }, []);

  const close = useCallback(() => {
    if (!canClose(phaseRef.current)) return;
    abortRef.current?.abort();
    setPhase(IDLE_PHASE);
    onClose();
  }, [onClose]);

  // Try again straight away (this is a click, so the browser's port list may open): the same port, or the list.
  const onRetry = useCallback(() => void run(portToOffer(remembered, port)?.port ?? null), [run, remembered, port]);

  const onErrorClick = useCallback(
    (line: number) => {
      onJump(line);
      close();
    },
    [onJump, close],
  );

  const openMonitor = useCallback(() => {
    if (port) onOpenMonitor?.(port, board);
    close();
  }, [port, board, onOpenMonitor, close]);

  if (!open) return null;

  return (
    <UploadDialogView
      availability={availability}
      board={board}
      phase={phase}
      offer={portToOffer(remembered, port)}
      portName={port ? portLabel(port) : null}
      onBoard={setBoardId}
      onStart={onStart}
      onCancel={onCancel}
      onRetry={onRetry}
      onErrorClick={onErrorClick}
      onOpenMonitor={openMonitor}
      onClose={close}
    />
  );
}
