'use client';

/**
 * The Wiring list: every problem `checkCircuit` found, the ones that stop a
 * part from working first, then the ones that are only worth a look. An issue
 * that belongs to a part is a button that selects the part on the canvas.
 */
import { AlertTriangle, CheckCircle2, ChevronRight, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CircuitIssue, IssueSeverity } from '@/lib/arduino-lab/circuit/types';
import type { IssuesPanelProps } from './types';

/** A run of issues of one kind, as the panel lists them. */
export interface IssueGroup {
  severity: IssueSeverity;
  items: CircuitIssue[];
}

/**
 * The issues as the panel shows them: errors first, then warnings; within
 * each group, the order they were found in. A group with nothing in it is left out.
 */
export function groupIssues(issues: readonly CircuitIssue[]): IssueGroup[] {
  const groups: IssueGroup[] = [
    { severity: 'error', items: issues.filter((i) => i.severity === 'error') },
    { severity: 'warning', items: issues.filter((i) => i.severity !== 'error') },
  ];
  return groups.filter((group) => group.items.length > 0);
}

/** How each kind of issue looks and what it is called. The heading, the icon and the name carry the meaning. */
const KINDS: Record<
  IssueSeverity,
  { heading: string; name: string; Icon: LucideIcon; row: string; hover: string; icon: string; chip: string }
> = {
  error: {
    heading: 'Fix these first',
    name: 'Problem',
    Icon: XCircle,
    row: 'border-red-200 bg-red-50 text-red-800',
    hover: 'hover:bg-red-100',
    icon: 'text-red-500',
    chip: 'border-red-200 text-red-700',
  },
  warning: {
    heading: 'Good to check',
    name: 'Warning',
    Icon: AlertTriangle,
    row: 'border-amber-200 bg-amber-50 text-amber-900',
    hover: 'hover:bg-amber-100',
    icon: 'text-amber-500',
    chip: 'border-amber-200 text-amber-800',
  },
};

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600';

/** The Wiring panel. Fills the box its parent gives it and scrolls inside. */
export default function IssuesPanel({ issues, partLabels, onSelectPart, className }: IssuesPanelProps) {
  const groups = groupIssues(issues);

  return (
    <div className={`flex min-h-0 min-w-0 flex-col bg-white ${className ?? ''}`}>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        {groups.length === 0 ? (
          <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-green-800">
            <CheckCircle2 size={18} aria-hidden="true" className="mt-px shrink-0 text-green-600" />
            <div>
              <p className="text-sm font-bold">The wiring looks good.</p>
              <p className="text-xs text-green-700">If a wire is missing or on the wrong pin, it will be listed here.</p>
            </div>
          </div>
        ) : (
          groups.map(({ severity, items }) => {
            const kind = KINDS[severity];
            return (
              <section key={severity} className="mb-3 last:mb-0" data-severity={severity}>
                <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">
                  {kind.heading} ({items.length})
                </h3>
                <ul className="m-0 list-none space-y-1.5 p-0">
                  {items.map((issue, index) => {
                    const label = issue.partId !== undefined ? partLabels[issue.partId] : undefined;
                    const row = `flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left text-[13px] leading-5 ${kind.row}`;
                    const content = (
                      <>
                        <kind.Icon size={15} aria-hidden="true" className={`mt-0.5 shrink-0 ${kind.icon}`} />
                        <span className="sr-only">{kind.name}: </span>
                        <span className="min-w-0 flex-1 break-words">
                          {label !== undefined && (
                            <span
                              className={`mr-1.5 inline-block rounded-md border bg-white px-1.5 text-[11px] font-bold leading-[18px] ${kind.chip}`}
                            >
                              {label}
                            </span>
                          )}
                          {issue.message}
                        </span>
                      </>
                    );
                    const partId = issue.partId;
                    return (
                      <li key={index}>
                        {partId !== undefined ? (
                          <button
                            type="button"
                            onClick={() => onSelectPart(partId)}
                            title="Show this part on the canvas"
                            className={`${row} cursor-pointer ${kind.hover} ${FOCUS_RING}`}
                          >
                            {content}
                            <ChevronRight size={15} aria-hidden="true" className="mt-0.5 shrink-0 opacity-60" />
                          </button>
                        ) : (
                          <div className={row}>{content}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
