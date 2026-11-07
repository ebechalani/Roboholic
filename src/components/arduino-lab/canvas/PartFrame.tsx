'use client';

import { Component, memo, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { effectiveProps, effectiveValues } from '@/lib/arduino-lab/circuit/build';
import { partModule } from '@/lib/arduino-lab/circuit/catalog';
import type {
  BuiltPart,
  CircuitIssue,
  Part,
  PartModule,
  PartProps,
  PartValues,
  TerminalDef,
} from '@/lib/arduino-lab/circuit/types';
import { PART_VIEWS } from '@/components/arduino-lab/parts';
import { METAL, Pcb, Silk } from '@/components/arduino-lab/parts/kit';
import { TERMINAL_HIT_RADIUS, UNKNOWN_PART_SIZE, partTerminals, wrapLabel } from './geometry';
import { HIT } from './interaction';
import RangeControls from './RangeControls';
import type { RangeControl } from './RangeControls';

const FONT = 'ui-sans-serif, system-ui, sans-serif';
const NO_VALUES: PartValues = {};
const NO_RANGES: readonly RangeControl[] = [];

/** Separator of the terminal ids in `wiredKey` (terminal ids never contain it). */
export const WIRED_SEPARATOR = '|';

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

/** The body of a part that has no drawing: a plain module board with its name on it. */
function PlainBody({ w, h, lines }: { w: number; h: number; lines: readonly string[] }) {
  // Centre the lines in the part of the board above the terminal label strip.
  const top = (h - 16) / 2 - ((lines.length - 1) * 10) / 2 + 2.5;
  return (
    <g>
      <Pcb w={w} h={h} />
      {lines.map((line, i) => (
        <Silk key={i} x={w / 2} y={top + i * 10} bold={i === 0}>
          {line}
        </Silk>
      ))}
    </g>
  );
}

interface BoundaryProps {
  /** Drawn instead of the children after they threw. */
  fallback: ReactNode;
  /** When this changes, the children are given another chance. */
  resetKey: unknown;
  children: ReactNode;
}

/** Keeps a part drawing that throws from taking the whole canvas down: the part becomes a plain box. */
class PartBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('a part drawing failed and was replaced by a plain box', error);
  }

  componentDidUpdate(prev: BoundaryProps): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The module's idle state; a module whose `idle` throws is drawn from an empty state rather than crashing. */
function idleState(partMod: PartModule | undefined, props: PartProps, values: PartValues): unknown {
  if (!partMod) return null;
  try {
    return partMod.idle(props, values);
  } catch (err) {
    console.error(`idle state of part '${partMod.def.type}' could not be made`, err);
    return {};
  }
}

// ---------------------------------------------------------------------------
// Terminals
// ---------------------------------------------------------------------------

interface PartPinsProps {
  partId: string;
  partLabel: string;
  terminals: readonly TerminalDef[];
  /** Height of the body: pins start at its bottom edge, labels sit in its bottom strip. */
  bodyHeight: number;
  /** Ids of the terminals that have a wire, joined with `WIRED_SEPARATOR`. */
  wiredKey: string;
  /** Terminal a wire is being drawn from right now, or null. */
  active: string | null;
  /** Terminals can be pressed to start a wire (false while the simulation runs). */
  editable: boolean;
}

/**
 * The terminals of a part: for each one a metal pin from the body's bottom
 * edge down to the point where the wire attaches, its label in the body's
 * bottom strip, and (while editing) a comfortable press target. A terminal
 * without a wire wears a dashed ring, so it is plain what still needs wiring.
 */
function PartPins({ partId, partLabel, terminals, bodyHeight, wiredKey, active, editable }: PartPinsProps) {
  const wired = useMemo(() => new Set(wiredKey ? wiredKey.split(WIRED_SEPARATOR) : []), [wiredKey]);
  return (
    <g>
      {terminals.map((t) => {
        const isActive = active === t.id;
        const isWired = wired.has(t.id);
        return (
          <g key={t.id}>
            <rect x={t.x - 1.5} y={bodyHeight - 1} width={3} height={Math.max(0, t.y - bodyHeight + 1)} fill={METAL} />
            <circle cx={t.x} cy={t.y} r={2.8} fill={METAL} stroke="#7B828E" strokeWidth={0.8} />
            <text
              x={t.x}
              y={bodyHeight - 5}
              // 7 px; a four-letter label (TRIG, ECHO, DATA) is set a touch smaller so neighbours 18 px apart do not touch.
              fontSize={t.label.length >= 4 ? 6.2 : 7}
              fontFamily={FONT}
              fontWeight={600}
              textAnchor="middle"
              fill="#FFFFFF"
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {t.label}
            </text>
            {editable && !isWired && !isActive && (
              <circle
                cx={t.x}
                cy={t.y}
                r={5.5}
                fill="none"
                stroke="#2563EB"
                strokeWidth={1.2}
                strokeDasharray="2.5 2"
                style={{ pointerEvents: 'none' }}
              />
            )}
            {isActive && (
              <circle cx={t.x} cy={t.y} r={6.5} fill="#2563EB" fillOpacity={0.3} stroke="#2563EB" strokeWidth={2} style={{ pointerEvents: 'none' }} />
            )}
            {editable && (
              <circle
                data-hit={HIT.terminal}
                data-part={partId}
                data-terminal={t.id}
                cx={t.x}
                cy={t.y}
                r={TERMINAL_HIT_RADIUS}
                className="fill-transparent hover:fill-[rgba(37,99,235,0.28)]"
                style={{ cursor: 'crosshair' }}
              >
                <title>{`${partLabel}, pin ${t.label}: press, then pick a pin on the Arduino${isWired ? ' to move this wire' : ''}`}</title>
              </circle>
            )}
          </g>
        );
      })}
    </g>
  );
}

const PartPinsMemo = memo(PartPins);

// ---------------------------------------------------------------------------
// Issue badge
// ---------------------------------------------------------------------------

/**
 * The "!" at a part's top-right corner: a red disc for an error, an amber
 * triangle for a warning (shape as well as colour), with the messages as
 * its tooltip.
 */
function IssueBadge({ x, issues }: { x: number; issues: readonly CircuitIssue[] }) {
  const error = issues.some((i) => i.severity === 'error');
  // Errors first: they are what stops the part from working.
  const text = [...issues]
    .sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'))
    .map((i) => i.message)
    .join('\n');
  return (
    <g data-badge={error ? 'error' : 'warning'} role="img" aria-label={`${error ? 'Problem' : 'Warning'}: ${text}`}>
      <title>{text}</title>
      {error ? (
        <circle cx={x} cy={0} r={8.5} fill="#DC2626" stroke="#FFFFFF" strokeWidth={1.5} />
      ) : (
        <path
          d={`M${x} -10 L${x + 10} 7 L${x - 10} 7 Z`}
          fill="#F59E0B"
          stroke="#FFFFFF"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )}
      <text
        x={x}
        y={error ? 4 : 5}
        fontSize={error ? 12 : 10.5}
        fontFamily={FONT}
        fontWeight={800}
        textAnchor="middle"
        fill={error ? '#FFFFFF' : '#1F2937'}
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        !
      </text>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

export interface PartFrameProps {
  part: Part;
  /** Stored control positions of this part. */
  values: PartValues | undefined;
  /** The wiring issues of this part. */
  issues: readonly CircuitIssue[];
  selected: boolean;
  running: boolean;
  /** This part in the current run; undefined when nothing runs (or the type is unknown). */
  builtPart: BuiltPart | undefined;
  /**
   * The frame number while the part is live, 0 otherwise. Not read: a live
   * part's state object is mutated in place, so this is what makes the
   * memoised frame draw again each frame, and only live parts pay for it.
   */
  tick: number;
  /** Offset while the part is being dragged, in canvas units. */
  dx: number;
  dy: number;
  /** Ids of this part's wired terminals, joined with `WIRED_SEPARATOR`. */
  wiredKey: string;
  /** Terminal of this part a wire is being drawn from, or null. */
  wiringTerminal: string | null;
  onControl(partId: string, key: string, value: number | boolean): void;
}

/**
 * One part on the canvas: its drawing (or a plain box when the type has
 * none, or is not known at all), its terminals, its name, the selection
 * outline, the issue badge and its sliders.
 */
function PartFrame({
  part,
  values,
  issues,
  selected,
  running,
  builtPart,
  dx,
  dy,
  wiredKey,
  wiringTerminal,
  onControl,
}: PartFrameProps) {
  const partMod = partModule(part.type);
  const def = partMod?.def;
  const size = def?.size ?? UNKNOWN_PART_SIZE;

  const props = useMemo(() => (def ? effectiveProps(def, part) : part.props), [def, part]);
  const vals = useMemo(() => (def ? effectiveValues(def, values) : (values ?? NO_VALUES)), [def, values]);
  const terminals = useMemo(() => partTerminals(part), [part]);
  const ranges = useMemo(
    () => (def ? def.controls.filter((c): c is RangeControl => c.kind === 'range') : NO_RANGES),
    [def],
  );
  const idle = useMemo(() => idleState(partMod, props, vals), [partMod, props, vals]);
  const control = useCallback(
    (key: string, value: number | boolean) => onControl(part.id, key, value),
    [onControl, part.id],
  );

  const runtime = running && builtPart?.working ? builtPart.runtime : null;
  const hasError = issues.some((i) => i.severity === 'error');
  // While running a part works if this run built it; while editing, if its wiring has no error.
  const working = running ? runtime !== null : !hasError;

  let state: unknown = idle;
  if (runtime) {
    try {
      state = runtime.state();
    } catch (err) {
      console.error(`state of part '${part.type}' could not be read`, err);
    }
  }

  const plain = useMemo(() => {
    const maxChars = (size.w - 8) / 4.2;
    const lines = def ? wrapLabel(def.name, maxChars) : ['?', ...wrapLabel(part.type, maxChars, 2)];
    return <PlainBody w={size.w} h={size.h} lines={lines} />;
  }, [def, part.type, size.w, size.h]);

  const View = def ? PART_VIEWS[part.type] : undefined;
  const body =
    def && View ? (
      <PartBoundary fallback={plain} resetKey={part}>
        <View
          part={part}
          def={def}
          props={props}
          state={state}
          values={vals}
          running={running}
          working={working}
          onControl={control}
        />
      </PartBoundary>
    ) : (
      plain
    );

  return (
    <g
      data-hit={HIT.part}
      data-part={part.id}
      data-part-type={part.type}
      transform={`translate(${part.x + dx} ${part.y + dy})`}
      style={{ cursor: running ? 'default' : 'move' }}
    >
      {/* A part that does nothing in this run is drawn faded. */}
      <g data-dimmed={running && !working ? 'true' : undefined} opacity={running && !working ? 0.55 : undefined}>
        {/* What a drag grabs. While editing the drawing itself is not pressable; while running it is all the view's. */}
        <rect x={0} y={0} width={size.w} height={size.h} rx={6} fill="transparent" />
        <g style={{ pointerEvents: running ? undefined : 'none' }}>{body}</g>
        <PartPinsMemo
          partId={part.id}
          partLabel={part.label}
          terminals={terminals}
          bodyHeight={size.h}
          wiredKey={wiredKey}
          active={wiringTerminal}
          editable={!running}
        />
      </g>

      <text
        x={size.w / 2}
        y={-6}
        fontSize={11}
        fontFamily={FONT}
        fontWeight={600}
        textAnchor="middle"
        fill="#334155"
        style={{ userSelect: 'none' }}
      >
        {part.label}
      </text>

      {selected && (
        <rect
          data-selected="true"
          x={-4}
          y={-4}
          width={size.w + 8}
          height={size.h + 8}
          rx={9}
          fill="none"
          stroke="#2563EB"
          strokeWidth={2}
          style={{ pointerEvents: 'none' }}
        />
      )}

      {issues.length > 0 && <IssueBadge x={size.w} issues={issues} />}

      {(running || selected) && ranges.length > 0 && (
        <RangeControls
          partId={part.id}
          partLabel={part.label}
          bodyWidth={size.w}
          controls={ranges}
          values={values}
          disabled={running && !working}
          onControl={onControl}
        />
      )}
    </g>
  );
}

export default memo(PartFrame);
