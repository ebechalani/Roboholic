'use client';

/**
 * The Console: what the simulator has to say about the sketch — errors and
 * warnings from checking the code, messages while it runs. A message that
 * knows its line is a button that takes the student to that line.
 * Ported from the ZERO1 simulator's `ui/console-panel.ts`.
 */
import { AlertTriangle, ArrowDown, Info, Trash2, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ConsoleMessage } from '@/lib/arduino-lab/engine/types';
import { useStickToBottom } from './SerialMonitor';
import type { ConsolePanelProps } from './types';

type Level = ConsoleMessage['level'];

/** How each level looks and what it is called. The icon and the name carry the meaning; colour only supports them. */
const LEVELS: Record<Level, { name: string; Icon: LucideIcon; row: string; hover: string; icon: string; chip: string }> = {
  info: {
    name: 'Info',
    Icon: Info,
    row: 'text-gray-700',
    hover: 'hover:bg-gray-50',
    icon: 'text-gray-400',
    chip: 'border-gray-200 bg-gray-50 text-gray-600',
  },
  warn: {
    name: 'Warning',
    Icon: AlertTriangle,
    row: 'bg-amber-50 text-amber-900',
    hover: 'hover:bg-amber-100',
    icon: 'text-amber-500',
    chip: 'border-amber-200 bg-white text-amber-800',
  },
  error: {
    name: 'Error',
    Icon: XCircle,
    row: 'bg-red-50 text-red-800',
    hover: 'hover:bg-red-100',
    icon: 'text-red-500',
    chip: 'border-red-200 bg-white text-red-700',
  },
};

/** One line that sums the list up: "3 messages · 1 error · 1 warning". */
export function consoleSummary(messages: readonly ConsoleMessage[]): string {
  if (messages.length === 0) return 'No messages';
  const count = (level: Level): number => messages.reduce((n, m) => (m.level === level ? n + 1 : n), 0);
  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const parts = [plural(messages.length, 'message')];
  const errors = count('error');
  const warnings = count('warn');
  if (errors > 0) parts.push(plural(errors, 'error'));
  if (warnings > 0) parts.push(plural(warnings, 'warning'));
  return parts.join(' · ');
}

/** The line a message points at, when it has a usable one. */
function lineOf(message: ConsoleMessage): number | null {
  return typeof message.line === 'number' && Number.isFinite(message.line) && message.line >= 1
    ? Math.floor(message.line)
    : null;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600';

/** The Console panel. Fills the box its parent gives it; the list scrolls inside and follows new messages. */
export default function ConsolePanel({ messages, onJump, onClear, className }: ConsolePanelProps) {
  const { ref, onScroll, onWheel, atBottom, jumpToBottom } = useStickToBottom<HTMLDivElement>(messages);

  return (
    <div className={`flex min-h-0 min-w-0 flex-col bg-white ${className ?? ''}`}>
      <div className="flex items-center gap-3 border-b border-gray-100 px-3 py-1.5 text-xs">
        <span className="font-semibold text-gray-500">{consoleSummary(messages)}</span>
        <button
          type="button"
          onClick={() => {
            onClear();
            jumpToBottom();
          }}
          disabled={messages.length === 0}
          aria-label="Clear the console"
          className={`ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-100 px-3 font-bold text-gray-700 hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
        >
          <Trash2 size={13} aria-hidden="true" />
          Clear
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={ref}
          onScroll={onScroll}
          onWheel={onWheel}
          role="log"
          aria-label="Console messages"
          tabIndex={0}
          className={`absolute inset-0 overflow-auto scroll-auto ${FOCUS_RING}`}
        >
          {messages.length === 0 ? (
            <p className="px-3 py-2 text-sm text-gray-500">
              No messages yet. Problems in your code and notes from the simulator show up here.
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-gray-100 p-0">
              {messages.map((message, index) => {
                const level = LEVELS[message.level] ?? LEVELS.info;
                const line = lineOf(message);
                const content = (
                  <>
                    <level.Icon size={15} aria-hidden="true" className={`mt-0.5 shrink-0 ${level.icon}`} />
                    <span className="sr-only">{level.name}: </span>
                    {line !== null && (
                      <span
                        className={`mt-px shrink-0 rounded-md border px-1.5 text-[11px] font-bold leading-[18px] ${level.chip}`}
                      >
                        line {line}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{message.text}</span>
                  </>
                );
                const row = `flex w-full items-start gap-2 px-3 py-1.5 text-left text-[13px] leading-5 ${level.row}`;
                return (
                  <li key={index} data-level={message.level}>
                    {line !== null ? (
                      <button
                        type="button"
                        onClick={() => onJump(line)}
                        title={`Go to line ${line} in your code`}
                        className={`${row} cursor-pointer ${level.hover} ${FOCUS_RING}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className={row}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {!atBottom && messages.length > 0 && (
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
    </div>
  );
}
