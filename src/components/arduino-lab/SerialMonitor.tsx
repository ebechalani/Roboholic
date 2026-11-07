'use client';

/**
 * The Serial Monitor: what the sketch prints with `Serial.print`, and a box to
 * type text back to it, like the Arduino IDE's. Behaviour ported from the
 * ZERO1 simulator's `ui/serial-monitor.ts`.
 *
 * The output follows new text to the bottom, unless the student scrolled up
 * to read something; it follows again once they scroll back down.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, RefObject, WheelEvent } from 'react';
import { ArrowDown, Cpu, Send, Trash2, Usb } from 'lucide-react';
import type { SerialMonitorProps } from './types';

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in tests/arduino-lab/ui-panels.test.tsx)
// ---------------------------------------------------------------------------

/** What is added to the typed text when it is sent. */
export type LineEnding = 'newline' | 'none';

/** The line-ending choices, in the order they are offered. */
export const LINE_ENDINGS: readonly { value: LineEnding; label: string; suffix: string }[] = [
  { value: 'newline', label: 'New line', suffix: '\n' },
  { value: 'none', label: 'No line ending', suffix: '' },
];

/** Append the chosen line ending to typed text. */
export function applyLineEnding(text: string, ending: LineEnding): string {
  return ending === 'newline' ? `${text}\n` : text;
}

/** The speed shown in the toolbar: "9600 baud", or "no Serial.begin" when the sketch never opened the port. */
export function baudLabel(baud: number | null): string {
  return baud === null ? 'no Serial.begin' : `${baud} baud`;
}

/** Text as it is shown: `Serial.println` ends lines with "\r\n", and the "\r" must not show. */
export function displayText(text: string): string {
  return text.includes('\r') ? text.replace(/\r/g, '') : text;
}

/** How close to the end (in pixels) still counts as "at the bottom". */
export const BOTTOM_SLACK_PX = 8;

/** Whether a scrolling box is showing its last line (give or take `slack` pixels). */
export function isAtBottom(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  slack: number = BOTTOM_SLACK_PX,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= slack;
}

/**
 * After a scroll: is the reader still following the output? Moving up, even
 * by a little, means "let me read" (a slow drag must be able to leave the
 * bottom while text is pouring in). Otherwise being at the bottom, give or
 * take the slack, means following. `previousTop` is where the box was before.
 */
export function staysAtBottom(
  previousTop: number,
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): boolean {
  const movedUp = scrollTop < previousTop - 0.5;
  // More than a pixel from the end: not the browser pulling the position in
  // because the content got shorter or the box taller.
  if (movedUp && scrollHeight - scrollTop - clientHeight > 1) return false;
  return isAtBottom(scrollTop, scrollHeight, clientHeight);
}

/** How long (ms) a wheel turn upwards holds the following back, until the scroll event has its say. */
const WHEEL_PAUSE_MS = 150;

// ---------------------------------------------------------------------------
// Stick-to-the-bottom scrolling (shared with the console)
// ---------------------------------------------------------------------------

/**
 * Put a scrolling box on its last line, at once. The app's stylesheet makes
 * every scroll smooth (`* { scroll-behavior: smooth }`); an animated scroll
 * would pass through "not at the bottom" on its way and look exactly like the
 * reader scrolling up, so smooth scrolling is switched off for this box.
 */
function scrollToEnd(el: HTMLElement): void {
  if (el.style.scrollBehavior !== 'auto') el.style.scrollBehavior = 'auto';
  el.scrollTop = el.scrollHeight;
}

// Layout effects only exist in the browser; on the server (and in tests) fall back quietly.
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** What `useStickToBottom` hands to the component that owns the scrolling box. */
export interface StickToBottom<T extends HTMLElement> {
  /** Put on the scrolling element. */
  ref: RefObject<T>;
  /** Put on the scrolling element's `onScroll`. */
  onScroll(): void;
  /** Put on the scrolling element's `onWheel`. */
  onWheel(event: WheelEvent<T>): void;
  /** False while the last line is out of sight (offer a "jump to newest" button). */
  atBottom: boolean;
  /** Scroll to the last line and follow new content again. */
  jumpToBottom(): void;
}

/**
 * Keep a scrolling box at its last line while `content` grows — unless the
 * reader scrolled away from the bottom, in which case it stays where they put
 * it until they scroll back down. `follow: false` switches following off
 * altogether (the Autoscroll checkbox).
 */
export function useStickToBottom<T extends HTMLElement>(content: unknown, follow: boolean = true): StickToBottom<T> {
  const ref = useRef<T>(null);
  /** The reader has not scrolled away from the bottom. */
  const stuck = useRef(true);
  /** Where the box was scrolled to when last looked at, to tell which way the reader moved. */
  const lastTop = useRef(0);
  /** Following is held back until this time (ms) after a wheel turn upwards. */
  const pausedUntil = useRef(0);
  const followRef = useRef(follow);
  followRef.current = follow;
  const [atBottom, setAtBottom] = useState(true);

  /** Content or size changed: follow, or at least keep `atBottom` truthful. */
  const settle = useCallback(() => {
    const el = ref.current;
    if (!el || el.clientHeight === 0) return; // not on screen (a hidden tab)
    if (followRef.current && stuck.current && Date.now() >= pausedUntil.current) {
      scrollToEnd(el);
      lastTop.current = el.scrollTop;
      setAtBottom(true);
      return;
    }
    // Everything fits again (the output was cleared): there is no "scrolled up" any more.
    if (el.scrollHeight <= el.clientHeight + BOTTOM_SLACK_PX) stuck.current = true;
    setAtBottom(isAtBottom(el.scrollTop, el.scrollHeight, el.clientHeight));
  }, []);

  useBrowserLayoutEffect(settle, [content, follow, settle]);

  // The box itself changed size (panel resized, tab shown again).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(settle);
    observer.observe(el);
    return () => observer.disconnect();
  }, [settle]);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el || el.clientHeight === 0) return;
    stuck.current = staysAtBottom(lastTop.current, el.scrollTop, el.scrollHeight, el.clientHeight);
    lastTop.current = el.scrollTop;
    setAtBottom(isAtBottom(el.scrollTop, el.scrollHeight, el.clientHeight));
  }, []);

  // A wheel turn upwards means "let me read": hold the following back for a
  // moment, without waiting for the scroll event (new text may arrive first
  // and pull the view down again). The scroll event then settles the matter.
  const onWheel = useCallback((event: WheelEvent<T>) => {
    if (event.deltaY < 0 && !event.ctrlKey) pausedUntil.current = Date.now() + WHEEL_PAUSE_MS;
  }, []);

  const jumpToBottom = useCallback(() => {
    const el = ref.current;
    stuck.current = true;
    pausedUntil.current = 0;
    setAtBottom(true);
    if (el) {
      scrollToEnd(el);
      lastTop.current = el.scrollTop;
    }
  }, []);

  return { ref, onScroll, onWheel, atBottom, jumpToBottom };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const SOURCES = {
  simulator: {
    label: 'Simulator',
    title: 'This text comes from the simulated Arduino',
    baudTitle: 'The speed your sketch chose with Serial.begin()',
    empty: 'Nothing printed yet.',
    sendHint: 'Start the simulation to send text to your sketch.',
  },
  board: {
    label: 'Your board',
    title: 'This text comes from the board plugged into USB',
    baudTitle: 'The speed used to talk to your board',
    empty: 'Nothing received yet.',
    sendHint: 'Connect your board to send text to it.',
  },
} as const;

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

/** The Serial Monitor panel. Fills the box its parent gives it; the output scrolls inside. */
export default function SerialMonitor({
  text,
  baud,
  canSend,
  onSend,
  onClear,
  source,
  className,
}: SerialMonitorProps) {
  const [draft, setDraft] = useState('');
  const [ending, setEnding] = useState<LineEnding>('newline');
  const [autoscroll, setAutoscroll] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const shown = useMemo(() => displayText(text), [text]);
  const { ref, onScroll, onWheel, atBottom, jumpToBottom } = useStickToBottom<HTMLDivElement>(shown, autoscroll);
  const info = SOURCES[source];
  const SourceIcon = source === 'board' ? Usb : Cpu;

  const send = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canSend) return;
    const payload = applyLineEnding(draft, ending);
    if (payload === '') return;
    onSend(payload);
    setDraft('');
    if (autoscroll) jumpToBottom(); // the answer is about to arrive: show it
    inputRef.current?.focus();
  };

  return (
    <div className={`flex min-h-0 min-w-0 flex-col bg-white ${className ?? ''}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-100 px-3 py-1.5 text-xs">
        <span
          title={info.title}
          className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-bold text-blue-700"
        >
          <SourceIcon size={12} aria-hidden="true" />
          {info.label}
        </span>
        <span className="font-mono text-gray-500" title={info.baudTitle}>
          {baudLabel(baud)}
        </span>
        <label className="ml-auto inline-flex h-8 cursor-pointer select-none items-center gap-1.5 font-semibold text-gray-600">
          <input
            type="checkbox"
            checked={autoscroll}
            onChange={(e) => {
              setAutoscroll(e.target.checked);
              if (e.target.checked) jumpToBottom();
            }}
            className="h-4 w-4 cursor-pointer accent-blue-600"
          />
          Autoscroll
        </label>
        <button
          type="button"
          onClick={() => {
            onClear();
            jumpToBottom();
          }}
          aria-label="Clear the serial output"
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-100 px-3 font-bold text-gray-700 hover:bg-gray-200 ${FOCUS_RING}`}
        >
          <Trash2 size={13} aria-hidden="true" />
          Clear
        </button>
      </div>

      {/* Output */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={ref}
          onScroll={onScroll}
          onWheel={onWheel}
          role="log"
          aria-label="Serial output"
          tabIndex={0}
          className={`absolute inset-0 overflow-auto scroll-auto bg-[#F8FAFF] px-3 py-2 ${FOCUS_RING}`}
        >
          {shown === '' ? (
            <p className="text-sm text-gray-500">
              {info.empty} Put <code className="font-mono text-[13px] text-gray-700">Serial.begin(9600);</code> in{' '}
              <code className="font-mono text-[13px] text-gray-700">setup()</code> and use{' '}
              <code className="font-mono text-[13px] text-gray-700">Serial.println(&quot;Hello&quot;);</code> to see
              text here.
            </p>
          ) : (
            // One text node for everything: thousands of lines must not mean thousands of elements.
            <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[13px] leading-5 text-gray-800">
              {shown}
            </pre>
          )}
        </div>
        {!atBottom && shown !== '' && (
          <button
            type="button"
            onClick={jumpToBottom}
            className={`absolute bottom-2 right-5 inline-flex h-8 items-center gap-1 rounded-full border border-blue-200 bg-white px-3 text-xs font-bold text-blue-700 shadow-md hover:bg-blue-50 ${FOCUS_RING}`}
          >
            <ArrowDown size={13} aria-hidden="true" />
            Jump to newest
          </button>
        )}
      </div>

      {/* Send */}
      <form onSubmit={send} className="flex items-center gap-2 border-t border-gray-100 px-3 py-2">
        <label htmlFor={`${id}-input`} className="sr-only">
          Text to send
        </label>
        <input
          id={`${id}-input`}
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!canSend}
          aria-describedby={canSend ? undefined : `${id}-hint`}
          placeholder={canSend ? 'Type a message and press Enter' : 'Sending is off'}
          autoComplete="off"
          spellCheck={false}
          className="h-9 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 font-mono text-[13px] text-gray-900 placeholder:font-sans placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
        />
        <label htmlFor={`${id}-ending`} className="sr-only">
          Line ending
        </label>
        <select
          id={`${id}-ending`}
          value={ending}
          onChange={(e) => setEnding(e.target.value === 'none' ? 'none' : 'newline')}
          title="What is added after your text when it is sent"
          className="h-9 rounded-xl border border-gray-200 bg-white px-2 text-xs font-semibold text-gray-700 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        >
          {LINE_ENDINGS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={!canSend}
          className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
          style={{ background: '#2563EB' }}
        >
          <Send size={14} aria-hidden="true" />
          Send
        </button>
      </form>
      {!canSend && (
        <p id={`${id}-hint`} className="-mt-1 px-3 pb-2 text-xs text-gray-500">
          {info.sendHint}
        </p>
      )}
    </div>
  );
}
