'use client';

import { useId, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, Check, Trash2, X } from 'lucide-react';
import { effectiveProps, issuesOfPart, resolveTerminals, type ResolvedTerminal } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import { headerPin } from '@/lib/arduino-lab/circuit/uno';
import type {
  Circuit,
  CircuitIssue,
  NetId,
  Part,
  PartDef,
  PropDef,
  PropValue,
  TerminalNeed,
  Wire,
} from '@/lib/arduino-lab/circuit/types';
import type { Selection } from './types';
import { MAX_LABEL_LENGTH } from './shell/model';
import { holeName, offersPin, pinGroups, pinUsers, wireWords } from './shell/pins';
import { BUTTON_DANGER, FIELD, FIELD_LABEL, FOCUS } from './shell/styles';

export interface InspectorProps {
  circuit: Circuit;
  selection: Selection | null;
  /** Wiring problems of `circuit`. */
  issues: readonly CircuitIssue[];
  onRenamePart(partId: string, label: string): void;
  onSetProp(partId: string, key: string, value: PropValue): void;
  /** Wire a terminal to a hole (replacing the wire it has). */
  onConnect(partId: string, terminal: string, pin: string): void;
  onDisconnect(partId: string, terminal: string): void;
  /** Give a wire a colour; null returns it to the colour of its pin. */
  onSetWireColor(wireId: string, color: string | null): void;
  /** Delete what is selected. */
  onDelete(): void;
  /** Close the card (deselect). */
  onClose(): void;
  className?: string;
}

/** The colours a wire can be given (the wire colours of docs/ARDUINO_LAB.md §10), each with its name. */
const WIRE_COLORS: readonly { value: string; name: string; dark?: boolean }[] = [
  { value: '#E11D48', name: 'Red' },
  { value: '#111827', name: 'Black' },
  { value: '#2563EB', name: 'Blue' },
  { value: '#16A34A', name: 'Green' },
  { value: '#EAB308', name: 'Yellow', dark: true },
  { value: '#F97316', name: 'Orange' },
  { value: '#9333EA', name: 'Purple' },
  { value: '#0891B2', name: 'Cyan' },
  { value: '#DB2777', name: 'Pink' },
];

/** What a terminal is for, in a word or two. */
const NEED_WORDS: Record<TerminalNeed, string> = {
  digital: 'signal',
  pwm: 'signal',
  analog: 'analog signal',
  sda: 'I2C data',
  scl: 'I2C clock',
  power: 'power',
  ground: 'ground',
};

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

/** A text field that reports its value when the student is done with it (Enter or leaving the field). */
function CommitField({
  id,
  value,
  maxLength,
  onCommit,
}: {
  id: string;
  value: string;
  maxLength: number;
  onCommit(value: string): void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      id={id}
      type="text"
      autoComplete="off"
      spellCheck={false}
      maxLength={maxLength}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft.trim() && draft !== value) onCommit(draft);
        else setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        else if (event.key === 'Escape') {
          event.stopPropagation();
          setDraft(value);
        }
      }}
      className={FIELD}
    />
  );
}

/** A number field: reports whole, valid numbers as they are typed and shows the stored value again on leaving. */
function NumberField({
  id,
  def,
  value,
  onCommit,
}: {
  id: string;
  def: Extract<PropDef, { kind: 'number' }>;
  value: number;
  onCommit(value: number): void;
}) {
  const [draft, setDraft] = useState(String(value));
  return (
    <input
      id={id}
      type="number"
      inputMode="decimal"
      min={def.min}
      max={def.max}
      step={def.step ?? 1}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        const number = event.target.valueAsNumber;
        if (Number.isFinite(number) && number >= def.min && number <= def.max) onCommit(number);
      }}
      onBlur={(event) => {
        const number = event.target.valueAsNumber;
        if (Number.isFinite(number)) onCommit(number);
        setDraft(String(value));
      }}
      className={FIELD}
    />
  );
}

function PropField({ part, def, value, onSetProp }: { part: Part; def: PropDef; value: PropValue | undefined; onSetProp: InspectorProps['onSetProp'] }) {
  const id = useId();
  if (def.kind === 'toggle') {
    return (
      <label htmlFor={id} className="flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-gray-800">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(event) => onSetProp(part.id, def.key, event.target.checked)}
          className={`h-4 w-4 rounded border-gray-300 ${FOCUS}`}
        />
        {def.label}
      </label>
    );
  }
  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>
        {def.label}
      </label>
      {def.kind === 'select' ? (
        <select id={id} value={typeof value === 'string' ? value : def.default} onChange={(event) => onSetProp(part.id, def.key, event.target.value)} className={FIELD}>
          {def.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <NumberField
          // A value that changed elsewhere (undo, a clamp) starts the field afresh.
          key={String(value)}
          id={id}
          def={def}
          value={typeof value === 'number' ? value : def.default}
          onCommit={(number) => onSetProp(part.id, def.key, number)}
        />
      )}
    </div>
  );
}

/** The drop-down that chooses the pin of one terminal. */
function TerminalField({
  part,
  terminal,
  users,
  onConnect,
  onDisconnect,
}: {
  part: Part;
  terminal: ResolvedTerminal;
  users: ReadonlyMap<NetId, { partId: string; label: string }[]>;
  onConnect: InspectorProps['onConnect'];
  onDisconnect: InspectorProps['onDisconnect'];
}) {
  const id = useId();
  const { def, wire } = terminal;
  const groups = useMemo(() => pinGroups(def), [def]);
  const current = wire && headerPin(wire.pin) ? wire.pin : '';
  const offered = current === '' || offersPin(groups, current);

  /** "Pin 7" or "Pin 7 (used by LED 1)". */
  const optionLabel = (pinId: string, label: string): string => {
    const net = headerPin(pinId)?.net;
    const others = net ? (users.get(net) ?? []).filter((u) => u.partId !== part.id) : [];
    return others.length > 0 ? `${label} (used by ${others.map((u) => u.label).join(', ')})` : label;
  };

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="flex w-[104px] shrink-0 items-center gap-1.5 text-xs text-gray-600">
        <span className="inline-flex min-w-[26px] justify-center rounded bg-[#16304F] px-1 py-0.5 text-[10px] font-bold text-white">{def.label}</span>
        <span className="truncate">
          {NEED_WORDS[def.need]}
          {def.optional ? ' (optional)' : ''}
        </span>
        <span className="sr-only">of {part.label} goes to</span>
      </label>
      <select
        id={id}
        value={current}
        onChange={(event) => {
          if (event.target.value === '') onDisconnect(part.id, def.id);
          else onConnect(part.id, def.id, event.target.value);
        }}
        className={`${FIELD} ${current === '' && !def.optional ? 'border-red-300 text-red-700' : ''}`}
      >
        <option value="">Not connected</option>
        {!offered && (
          <optgroup label="Connected now">
            <option value={current}>{optionLabel(current, holeName(current))}</option>
          </optgroup>
        )}
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.pins.map((pin) => (
              <option key={pin.id} value={pin.id}>
                {optionLabel(pin.id, pin.label)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

function IssueList({ issues }: { issues: readonly CircuitIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Wiring problems of this part">
      {issues.map((issue, index) => {
        const error = issue.severity === 'error';
        const Icon = error ? AlertCircle : AlertTriangle;
        return (
          <li
            key={index}
            className={`flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-xs leading-snug ${
              error ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <Icon size={14} className="mt-px shrink-0" aria-hidden="true" />
            <span>
              <span className="font-bold">{error ? 'Problem: ' : 'Note: '}</span>
              {issue.message}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// The two cards
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-gray-100 pt-3">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-gray-500">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function PartCard({ part, def, props }: { part: Part; def: PartDef; props: InspectorProps }) {
  const nameId = useId();
  const { circuit, issues } = props;
  const settings = useMemo(() => effectiveProps(def, part), [def, part]);
  const terminals = useMemo(() => resolveTerminals(circuit, part), [circuit, part]);
  const users = useMemo(() => pinUsers(circuit), [circuit]);
  const mine = useMemo(() => issuesOfPart(issues, part.id), [issues, part.id]);

  return (
    <>
      <div>
        <label htmlFor={nameId} className={FIELD_LABEL}>
          Name
        </label>
        {/* A new key starts the field afresh when another part is selected or the name changed elsewhere (undo). */}
        <CommitField
          key={`${part.id}:${part.label}`}
          id={nameId}
          value={part.label}
          maxLength={MAX_LABEL_LENGTH}
          onCommit={(label) => props.onRenamePart(part.id, label)}
        />
      </div>

      {def.props.length > 0 && (
        <Section title="Settings">
          {def.props.map((propDef) => (
            <PropField key={propDef.key} part={part} def={propDef} value={settings[propDef.key]} onSetProp={props.onSetProp} />
          ))}
        </Section>
      )}

      <Section title="Wires">
        {terminals.map((terminal) => (
          <TerminalField
            key={terminal.def.id}
            part={part}
            terminal={terminal}
            users={users}
            onConnect={props.onConnect}
            onDisconnect={props.onDisconnect}
          />
        ))}
        {def.libraries && def.libraries.length > 0 && (
          <p className="text-xs text-gray-500">
            In your code, start with{' '}
            {def.libraries.map((library, index) => (
              <span key={library}>
                {index > 0 && ' and '}
                <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px] text-gray-800">#include &lt;{library}&gt;</code>
              </span>
            ))}
          </p>
        )}
      </Section>

      {mine.length > 0 && (
        <Section title="To fix">
          <IssueList issues={mine} />
        </Section>
      )}
    </>
  );
}

function WireCard({ wire, props }: { wire: Wire; props: InspectorProps }) {
  const automatic = wire.color === undefined;
  const swatch = `relative flex h-9 w-9 items-center justify-center rounded-full border-2 ${FOCUS}`;
  return (
    <>
      <p className="text-sm text-gray-700">{wireWords(props.circuit, wire)}</p>
      <Section title="Colour">
        <div role="group" aria-label="Wire colour" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={automatic}
            onClick={() => props.onSetWireColor(wire.id, null)}
            title="The colour of the pin it goes to"
            className={`inline-flex h-9 items-center gap-1 rounded-full border-2 px-3 text-xs font-bold ${
              automatic ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
            } ${FOCUS}`}
          >
            {automatic && <Check size={13} aria-hidden="true" />}
            Automatic
          </button>
          {WIRE_COLORS.map((color) => {
            const chosen = wire.color?.toLowerCase() === color.value.toLowerCase();
            return (
              <button
                key={color.value}
                type="button"
                aria-label={color.name}
                aria-pressed={chosen}
                title={color.name}
                onClick={() => props.onSetWireColor(wire.id, color.value)}
                className={`${swatch} ${chosen ? 'border-gray-900' : 'border-white hover:border-gray-300'}`}
                style={{ background: color.value }}
              >
                {chosen && <Check size={16} strokeWidth={3} className={color.dark ? 'text-gray-900' : 'text-white'} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </Section>
    </>
  );
}

/**
 * The card over the canvas's top-right corner for whatever is selected: a
 * part (its name, settings, the pin of each terminal, what is wrong with it)
 * or a wire (where it goes, its colour). Shows nothing without a selection.
 */
export default function Inspector(props: InspectorProps) {
  const { circuit, selection, onDelete, onClose, className } = props;
  if (!selection) return null;

  const part = selection.kind === 'part' ? circuit.parts.find((p) => p.id === selection.id) : undefined;
  const wire = selection.kind === 'wire' ? circuit.wires.find((w) => w.id === selection.id) : undefined;
  if (!part && !wire) return null;
  const def = part ? partModule(part.type)?.def : undefined;

  const heading = part ? (def?.name ?? 'Part') : 'Wire';
  return (
    <section
      aria-label={part ? `Settings of ${part.label}` : 'Settings of the selected wire'}
      className={`flex w-72 max-w-[calc(100%-1.5rem)] flex-col gap-3 overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 shadow-lg ${className ?? ''}`}
      // The canvas under the card must not see these: a click here is not a click on the canvas.
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Delete and Backspace belong to the fields in here, not to the selected part.
        if (event.key === 'Delete' || event.key === 'Backspace') event.stopPropagation();
      }}
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-black text-gray-900">{heading}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 ${FOCUS}`}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {part && def && <PartCard part={part} def={def} props={props} />}
      {part && !def && <p className="text-sm text-gray-600">This kind of part is not supported here. You can delete it.</p>}
      {wire && <WireCard wire={wire} props={props} />}

      <div className="border-t border-gray-100 pt-3">
        <button type="button" onClick={onDelete} className={`${BUTTON_DANGER} w-full`}>
          <Trash2 size={15} aria-hidden="true" />
          {part ? 'Delete this part' : 'Delete this wire'}
        </button>
      </div>
    </section>
  );
}
