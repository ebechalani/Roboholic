'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Cable, Lock } from 'lucide-react';
import type { CircuitCanvasProps } from './types';
import PartsLayer from './canvas/PartsLayer';
import UnoBoard from './canvas/UnoBoard';
import WireLayer from './canvas/WireLayer';
import WiringOverlay from './canvas/WiringOverlay';
import ZoomControls from './canvas/ZoomControls';
import {
  DRAG_THRESHOLD,
  HOLE_SNAP_RADIUS,
  IDENTITY_VIEW,
  TERMINAL_HIT_RADIUS,
  TOUCH_DRAG_THRESHOLD,
  ZOOM_STEP,
  circuitBounds,
  clientToCanvas,
  fitViewport,
  nearestHole,
  panBy,
  partTerminals,
  pinchView,
  terminalPosition,
  viewTransform,
  wheelZoomFactor,
  zoomAbout,
} from './canvas/geometry';
import type { DragOffset, Point, Viewport } from './canvas/geometry';
import { createFrameClock, exceedsDragThreshold, hitOf, isTypingTarget, pressAction } from './canvas/interaction';

/** Canvas background and the dots of its grid (docs/ARDUINO_LAB.md §10). */
const BACKGROUND = '#EEF2F8';
/** localStorage key of the "tidy power wires" choice. */
const TIDY_POWER_KEY = 'rh-arduino-lab:tidy-power';
const GRID_DOT = '#C3CDDD';
const GRID_PITCH = 20;

/** A wire being drawn from a terminal. */
interface Wiring {
  partId: string;
  terminal: string;
  /** Where the pointer is, in canvas units. */
  to: Point;
  /** Hole the pointer is on, or null. */
  hover: string | null;
  /**
   * The terminal was clicked (pressed and released in place): the wire now
   * waits for a click on a hole. False while the pointer is still held down
   * and the wire is being dragged.
   */
  sticky: boolean;
}

/** What every one-pointer gesture remembers from its press. */
interface Press {
  pointerId: number;
  /** Where the press happened, in client coordinates. */
  startX: number;
  startY: number;
  /** Movement (screen pixels) beyond which the press is a drag. */
  threshold: number;
  /** The press has become a drag. */
  moved: boolean;
}

/** The one thing the pointer is doing right now. A gesture never changes kind, except pan -> pinch. */
type Gesture =
  | (Press & { kind: 'pan'; view: Viewport; wireId: string | null })
  | (Press & { kind: 'move'; partId: string })
  | (Press & { kind: 'wire'; toggleOff: boolean })
  | { kind: 'pinch'; a: number; b: number; a0: Point; b0: Point; view: Viewport };

const ORIGIN = { left: 0, top: 0 };

/**
 * The circuit canvas: the UNO, the parts and the wires in one <svg> that
 * can be panned and zoomed. While editing, parts are dragged, terminals are
 * wired to header holes (click then click, or drag and release), and things
 * are selected and deleted. While the simulation runs the circuit is locked,
 * the parts become operable and are redrawn from their live state every
 * animation frame.
 */
export default function CircuitCanvas(props: CircuitCanvasProps) {
  const { circuit, issues, values, selection, running, built, fitNonce } = props;

  /** The latest props, for handlers that must not be re-created (and re-subscribed) on every render. */
  const latest = useRef(props);
  latest.current = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [view, setView] = useState<Viewport>(IDENTITY_VIEW);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [size, setSize] = useState({ w: 0, h: 0 });

  const [wiring, setWiring] = useState<Wiring | null>(null);
  const [drag, setDrag] = useState<DragOffset | null>(null);
  const [panning, setPanning] = useState(false);

  const gestureRef = useRef<Gesture | null>(null);
  /** Client position of every pointer that is down on the canvas (for the pinch). */
  const pointers = useRef(new Map<number, Point>());

  const [clock] = useState(createFrameClock);
  const gridId = `lab-grid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  // -------------------------------------------------------------------------
  // The wire being drawn, checked against the circuit as it is now
  // -------------------------------------------------------------------------

  const wiringPartId = wiring?.partId ?? null;
  const wiringTerminal = wiring?.terminal ?? null;
  /** The terminal the wire starts from; null when there is no wire, or its part or terminal is gone. */
  const wiringSource = useMemo(() => {
    if (running || wiringPartId === null || wiringTerminal === null) return null;
    const part = circuit.parts.find((p) => p.id === wiringPartId);
    if (!part) return null;
    const def = partTerminals(part).find((t) => t.id === wiringTerminal);
    if (!def) return null;
    return { label: def.label, need: def.need, from: terminalPosition(part, def) };
  }, [circuit.parts, running, wiringPartId, wiringTerminal]);

  const activeWiring = wiringSource ? wiring : null;
  const wiringRef = useRef(activeWiring);
  wiringRef.current = activeWiring;
  const wiringFromRef = useRef<Point | null>(null);
  wiringFromRef.current = wiringSource?.from ?? null;

  // -------------------------------------------------------------------------
  // Coordinates: the one place client coordinates become canvas coordinates
  // -------------------------------------------------------------------------

  const svgOrigin = useCallback(() => svgRef.current?.getBoundingClientRect() ?? ORIGIN, []);

  const toCanvas = useCallback(
    (clientX: number, clientY: number): Point => clientToCanvas(clientX, clientY, svgOrigin(), viewRef.current),
    [svgOrigin],
  );

  /** A client position measured from the <svg>'s corner (screen pixels), as the viewport functions want it. */
  const toScreen = useCallback(
    (p: Point): Point => {
      const origin = svgOrigin();
      return { x: p.x - origin.left, y: p.y - origin.top };
    },
    [svgOrigin],
  );

  // -------------------------------------------------------------------------
  // Size, fit, zoom
  // -------------------------------------------------------------------------

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Fit once when the canvas first has a size, and again whenever the shell bumps `fitNonce`. */
  const fitted = useRef<{ nonce: number | undefined } | null>(null);
  /** The width left for the circuit once the inspector's corner is taken off (never less than half the canvas). */
  const fitWidth = useCallback(
    (width: number) => Math.max(width / 2, width - (props.fitInsetRight ?? 0)),
    [props.fitInsetRight],
  );
  useEffect(() => {
    if (size.w <= 0 || size.h <= 0) return;
    if (fitted.current && fitted.current.nonce === fitNonce) return;
    fitted.current = { nonce: fitNonce };
    setView(fitViewport(circuitBounds(latest.current.circuit), fitWidth(size.w), size.h));
  }, [size.w, size.h, fitNonce, fitWidth]);

  const fit = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    setView(fitViewport(circuitBounds(latest.current.circuit), fitWidth(el.clientWidth), el.clientHeight));
  }, [fitWidth]);

  /** Power wires drawn as short labelled stubs (tidy) or as full wires. Remembered per browser. */
  const [tidyPower, setTidyPower] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(TIDY_POWER_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const toggleTidyPower = useCallback(() => {
    setTidyPower((on) => {
      try {
        window.localStorage.setItem(TIDY_POWER_KEY, on ? 'off' : 'on');
      } catch {
        // Private mode or storage disabled: the choice simply lasts for this page.
      }
      return !on;
    });
  }, []);

  /** Zoom with a button: about the middle of the canvas. */
  const zoomBy = useCallback((factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const cx = el.clientWidth / 2;
    const cy = el.clientHeight / 2;
    setView((v) => zoomAbout(v, cx, cy, factor));
  }, []);
  const zoomIn = useCallback(() => zoomBy(ZOOM_STEP), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / ZOOM_STEP), [zoomBy]);

  // The wheel zooms about the pointer. React's onWheel is passive, so it could
  // not stop the page from scrolling: the listener is attached by hand.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // A drag in progress remembers the viewport it started with: zooming under it would make it jump.
      if (gestureRef.current) return;
      const origin = el.getBoundingClientRect();
      const sx = e.clientX - origin.left;
      const sy = e.clientY - origin.top;
      const factor = wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey);
      setView((v) => zoomAbout(v, sx, sy, factor));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // -------------------------------------------------------------------------
  // Running: lock the circuit and redraw the live parts every frame
  // -------------------------------------------------------------------------

  /** Drop whatever the pointer was doing, without applying it. */
  const abortGesture = useCallback(() => {
    const g = gestureRef.current;
    gestureRef.current = null;
    pointers.current.clear();
    const el = svgRef.current;
    if (g && el) {
      for (const id of g.kind === 'pinch' ? [g.a, g.b] : [g.pointerId]) {
        try {
          el.releasePointerCapture(id);
        } catch {
          // The pointer was already gone.
        }
      }
    }
    setDrag(null);
    setPanning(false);
  }, []);

  useEffect(() => {
    if (!running) return;
    // Nothing may be half-moved or half-wired when the circuit locks.
    const g = gestureRef.current;
    if (g && (g.kind === 'move' || g.kind === 'wire')) abortGesture();
    setWiring(null);

    let request = 0;
    let stopped = false;
    let complained = false;
    const loop = () => {
      if (stopped) return;
      try {
        latest.current.onFrame?.();
      } catch (err) {
        if (!complained) console.error('onFrame failed', err);
        complained = true;
      }
      clock.tick();
      request = requestAnimationFrame(loop);
    };
    request = requestAnimationFrame(loop);
    return () => {
      stopped = true;
      cancelAnimationFrame(request);
    };
  }, [running, clock, abortGesture]);

  // -------------------------------------------------------------------------
  // Keyboard: Delete / Backspace and Escape, never while typing somewhere
  // -------------------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const p = latest.current;
      if (e.key === 'Escape') {
        const g = gestureRef.current;
        if (g && g.kind !== 'pan' && g.kind !== 'pinch') {
          abortGesture();
          setWiring(null);
        } else if (wiringRef.current) {
          setWiring(null);
        } else if (p.selection) {
          p.onSelect(null);
        }
        return;
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (p.running || !p.selection || gestureRef.current) return;
      e.preventDefault();
      p.onDeleteSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abortGesture]);

  // -------------------------------------------------------------------------
  // Pointer: pan, pinch, move a part, draw a wire, click to select
  // -------------------------------------------------------------------------

  /** Move the end of the wire being drawn to the pointer, and note the hole it is on. */
  const trackWire = useCallback(
    (clientX: number, clientY: number) => {
      const to = toCanvas(clientX, clientY);
      const hover = nearestHole(to, HOLE_SNAP_RADIUS)?.id ?? null;
      setWiring((w) => (w ? { ...w, to, hover } : w));
    },
    [toCanvas],
  );

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const hit = hitOf(e.target);
    // Sliders and the reset button handle the pointer themselves.
    if (hit.kind === 'ui') return;
    const p = latest.current;
    const mouse = e.pointerType === 'mouse';
    const middle = mouse && e.button === 1;
    if (mouse && e.button !== 0 && !middle) return;
    // The middle button pans from anywhere; otherwise what was pressed decides.
    const action = middle ? 'pan' : pressAction(hit, p.running);
    if (action === 'none') return;
    if (middle) e.preventDefault();

    // Take the keyboard away from the code editor (or any other text field), so
    // that Delete means "delete the selection". The press itself then moves
    // the focus to the canvas, as a click on any focusable area does.
    const focused = typeof document === 'undefined' ? null : document.activeElement;
    if (focused instanceof HTMLElement && isTypingTarget(focused)) focused.blur();

    const svg = e.currentTarget;
    const point = { x: e.clientX, y: e.clientY };
    const current = gestureRef.current;
    if (current) {
      // A second finger while panning: the two of them pinch. Any other gesture ignores extra pointers.
      if (current.kind === 'pan' && e.pointerId !== current.pointerId) {
        const first = pointers.current.get(current.pointerId) ?? { x: current.startX, y: current.startY };
        pointers.current.set(e.pointerId, point);
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // Without capture the pinch still works while the finger stays on the canvas.
        }
        gestureRef.current = {
          kind: 'pinch',
          a: current.pointerId,
          b: e.pointerId,
          a0: first,
          b0: point,
          view: viewRef.current,
        };
        setPanning(false);
      }
      return;
    }

    pointers.current.set(e.pointerId, point);
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // Without capture the gesture still works while the pointer stays on the canvas.
    }
    const press: Press = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      threshold: e.pointerType === 'touch' ? TOUCH_DRAG_THRESHOLD : DRAG_THRESHOLD,
      moved: false,
    };

    if (action === 'wire' && hit.kind === 'terminal') {
      const w = wiringRef.current;
      // Clicking the terminal a wire is already waiting on puts the wire away again.
      const toggleOff = w !== null && w.sticky && w.partId === hit.partId && w.terminal === hit.terminal;
      gestureRef.current = { ...press, kind: 'wire', toggleOff };
      setWiring({
        partId: hit.partId,
        terminal: hit.terminal,
        to: toCanvas(e.clientX, e.clientY),
        hover: null,
        sticky: false,
      });
    } else if (action === 'move' && hit.kind === 'part') {
      gestureRef.current = { ...press, kind: 'move', partId: hit.partId };
      if (wiringRef.current) setWiring(null);
    } else {
      gestureRef.current = {
        ...press,
        kind: 'pan',
        view: viewRef.current,
        wireId: hit.kind === 'wire' ? hit.wireId : null,
      };
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const g = gestureRef.current;
    if (!g) {
      // No button held: a wire waiting for its hole follows the pointer.
      if (wiringRef.current) trackWire(e.clientX, e.clientY);
      return;
    }
    if (g.kind === 'pinch') {
      if (e.pointerId !== g.a && e.pointerId !== g.b) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const a1 = pointers.current.get(g.a);
      const b1 = pointers.current.get(g.b);
      if (a1 && b1) setView(pinchView(g.view, toScreen(g.a0), toScreen(g.b0), toScreen(a1), toScreen(b1)));
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.moved) {
      // Until the pointer has really moved this is still a click.
      if (!exceedsDragThreshold(dx, dy, g.threshold)) return;
      g.moved = true;
      if (g.kind === 'pan') setPanning(true);
    }
    switch (g.kind) {
      case 'pan':
        setView(panBy(g.view, dx, dy));
        break;
      case 'move': {
        const k = viewRef.current.k;
        setDrag({ id: g.partId, dx: dx / k, dy: dy / k });
        break;
      }
      case 'wire':
        trackWire(e.clientX, e.clientY);
        break;
    }
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (!g) return;
    const svg = e.currentTarget;
    const release = (id: number) => {
      try {
        svg.releasePointerCapture(id);
      } catch {
        // Already released.
      }
    };
    if (g.kind === 'pinch') {
      if (e.pointerId !== g.a && e.pointerId !== g.b) return;
      // Lifting one finger ends the pinch; the other finger does nothing more until it is lifted too.
      gestureRef.current = null;
      release(g.a);
      release(g.b);
      return;
    }
    if (e.pointerId !== g.pointerId) return;
    gestureRef.current = null;
    release(e.pointerId);

    const p = latest.current;
    const at = toCanvas(e.clientX, e.clientY);

    if (g.kind === 'pan') {
      setPanning(false);
      // The end of a pan changes nothing else: in particular it does not deselect.
      if (g.moved) return;
      const w = wiringRef.current;
      if (w) {
        // A wire is waiting: a click on a hole connects it, a click anywhere else puts it away.
        const hole = nearestHole(at, HOLE_SNAP_RADIUS);
        if (hole) p.onConnect(w.partId, w.terminal, hole.id);
        setWiring(null);
        return;
      }
      if (g.wireId !== null && !p.running) {
        p.onSelect({ kind: 'wire', id: g.wireId });
        return;
      }
      if (p.selection) p.onSelect(null);
      return;
    }

    if (g.kind === 'move') {
      setDrag(null);
      const selected = p.selection?.kind === 'part' && p.selection.id === g.partId;
      if (!selected) p.onSelect({ kind: 'part', id: g.partId });
      if (!g.moved) return;
      const part = p.circuit.parts.find((x) => x.id === g.partId);
      if (!part) return;
      const k = viewRef.current.k;
      const x = Math.round(part.x + (e.clientX - g.startX) / k);
      const y = Math.round(part.y + (e.clientY - g.startY) / k);
      if (x !== part.x || y !== part.y) p.onMovePart(g.partId, x, y);
      return;
    }

    // A wire started from a terminal.
    const w = wiringRef.current;
    if (!w) {
      setWiring(null);
      return;
    }
    const from = wiringFromRef.current;
    const nearTerminal = from !== null && Math.hypot(at.x - from.x, at.y - from.y) <= TERMINAL_HIT_RADIUS + 4;
    if (!g.moved || nearTerminal) {
      // A click on the terminal: the wire now waits for a click on a hole (or is put away again).
      if (g.toggleOff) setWiring(null);
      else setWiring((cur) => (cur ? { ...cur, sticky: true } : cur));
      return;
    }
    // A drag: released on a hole it connects, released anywhere else it is dropped.
    const hole = nearestHole(at, HOLE_SNAP_RADIUS);
    if (hole) p.onConnect(w.partId, w.terminal, hole.id);
    setWiring(null);
  };

  /** The browser took the pointer away (a system gesture, a lost capture): forget the gesture, apply nothing. */
  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    // A finger is captured by the element it lands on; when the canvas takes
    // the capture over, THAT element reports a lost capture and the event
    // bubbles up to here. Only the canvas losing the pointer ends a gesture.
    if (e.type === 'lostpointercapture' && e.target !== e.currentTarget) return;
    pointers.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (!g) return;
    const mine = g.kind === 'pinch' ? e.pointerId === g.a || e.pointerId === g.b : e.pointerId === g.pointerId;
    if (!mine) return;
    const wasDraggingWire = g.kind === 'wire';
    abortGesture();
    if (wasDraggingWire) setWiring(null);
  };

  // -------------------------------------------------------------------------
  // Stable callbacks for the memoised layers
  // -------------------------------------------------------------------------

  const handleControl = useCallback(
    (partId: string, key: string, value: number | boolean) => latest.current.onControl(partId, key, value),
    [],
  );
  const handleReset = useCallback(() => latest.current.onResetBoard(), []);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const transform = viewTransform(view);
  const selectedPartId = selection?.kind === 'part' ? selection.id : null;
  const selectedWireId = selection?.kind === 'wire' ? selection.id : null;
  const cursor = activeWiring ? 'crosshair' : panning ? 'grabbing' : 'default';

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="group"
      aria-label={`Circuit: an Arduino UNO with ${circuit.parts.length} ${circuit.parts.length === 1 ? 'part' : 'parts'}`}
      className="relative h-full min-h-[240px] w-full touch-none select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
      style={{ background: BACKGROUND }}
    >
      <svg
        ref={svgRef}
        className="absolute inset-0 block h-full w-full"
        style={{ touchAction: 'none', cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
      >
        <defs>
          <pattern
            id={gridId}
            width={GRID_PITCH}
            height={GRID_PITCH}
            patternUnits="userSpaceOnUse"
            patternTransform={transform}
          >
            <circle cx={GRID_PITCH / 2} cy={GRID_PITCH / 2} r={1} fill={GRID_DOT} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={BACKGROUND} />
        <rect width="100%" height="100%" fill={`url(#${gridId})`} />

        <g data-layer="viewport" transform={transform}>
          <UnoBoard running={running} built={built} clock={clock} onResetBoard={handleReset} />
          <WireLayer
            parts={circuit.parts}
            wires={circuit.wires}
            selectedId={selectedWireId}
            drag={drag}
            editable={!running}
            tidyPower={tidyPower}
          />
          <PartsLayer
            parts={circuit.parts}
            wires={circuit.wires}
            issues={issues}
            values={values}
            selectedId={selectedPartId}
            running={running}
            built={built}
            clock={clock}
            drag={drag}
            wiringPartId={activeWiring ? activeWiring.partId : null}
            wiringTerminal={activeWiring ? activeWiring.terminal : null}
            onControl={handleControl}
          />
          {activeWiring && wiringSource && (
            <WiringOverlay
              from={wiringSource.from}
              to={activeWiring.to}
              need={wiringSource.need}
              hover={activeWiring.hover}
            />
          )}
        </g>
      </svg>

      {/* What to do next, in words. Never in the way of the pointer. */}
      <div className="pointer-events-none absolute left-3 top-3 max-w-[70%]" role="status" aria-live="polite">
        {activeWiring && wiringSource ? (
          <div className="flex items-start gap-2 rounded-xl bg-[#0F2044] px-3 py-2 text-sm font-semibold text-white shadow-md">
            <Cable className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Now click a pin on the Arduino to connect “{wiringSource.label}”. The big green pins are the ones that
              fit. Press Esc to cancel.
            </span>
          </div>
        ) : running ? (
          <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 shadow-sm">
            <Lock className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
            <span>Running. Stop the simulation to change the circuit.</span>
          </div>
        ) : null}
      </div>

      <ZoomControls
        zoom={view.k}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onFit={fit}
        tidyPower={tidyPower}
        onToggleTidyPower={toggleTidyPower}
      />
    </div>
  );
}
