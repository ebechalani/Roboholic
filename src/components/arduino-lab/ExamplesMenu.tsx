'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';
import type { LabExample } from '@/lib/arduino-lab/examples';
import { BUTTON_PLAIN, FOCUS } from './shell/styles';

export interface ExamplesMenuProps {
  examples: readonly LabExample[];
  /** An example was chosen. The shell asks before it replaces unsaved work. */
  onPick(example: LabExample): void;
}

/** The examples sorted into their menu groups, groups in order of first appearance. */
function byGroup(examples: readonly LabExample[]): { group: string; items: LabExample[] }[] {
  const groups: { group: string; items: LabExample[] }[] = [];
  for (const example of examples) {
    const name = example.group || 'Examples';
    let entry = groups.find((g) => g.group === name);
    if (!entry) {
      entry = { group: name, items: [] };
      groups.push(entry);
    }
    entry.items.push(example);
  }
  return groups;
}

/**
 * The "Examples" button of the top bar and the list it opens: ready-made
 * circuits with their sketch, by group.
 */
export default function ExamplesMenu({ examples, onPick }: ExamplesMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const groups = useMemo(() => byGroup(examples), [examples]);

  // Close on a press anywhere else.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((was) => !was)}
        className={BUTTON_PLAIN}
      >
        <BookOpen size={16} aria-hidden="true" />
        Examples
        <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180' : ''} />
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Examples"
          className="absolute left-0 top-full z-40 mt-1 max-h-[70vh] w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 shadow-xl"
        >
          {groups.length === 0 ? (
            <p className="px-2 py-3 text-sm text-gray-500">The examples are on their way. Start with a blank board for now.</p>
          ) : (
            groups.map(({ group, items }) => (
              <section key={group} aria-label={group} className="mb-2 last:mb-0">
                <h3 className="px-2 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">{group}</h3>
                <ul className="m-0 list-none p-0">
                  {items.map((example) => (
                    <li key={example.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onPick(example);
                        }}
                        className={`block w-full rounded-lg px-2 py-2 text-left hover:bg-blue-50 ${FOCUS}`}
                      >
                        <span className="block text-sm font-bold text-gray-900">{example.title}</span>
                        {example.description && <span className="block text-xs leading-snug text-gray-500">{example.description}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
