import type { PointerEvent, SVGProps } from 'react';

/**
 * How the "inputs" drawings let a student work a part with the pointer: a
 * cap that is held down, a lever that is flipped. Both give nothing at all
 * unless the simulation is running, so a part that is being edited is never
 * pressed by accident (docs/ARDUINO_LAB.md §6).
 */

/** What a view spreads on the `<g>` the student presses or flips. */
export type BodyControlProps = SVGProps<SVGGElement>;

/** A finger on a tablet must press the part, not scroll the page under it. */
const OPERABLE = { cursor: 'pointer', touchAction: 'none' } as const;

/** The left mouse button, a finger or a pen tip: what counts as "pressing". */
const isPress = (e: PointerEvent<SVGGElement>): boolean => e.button === 0;

/** True while the element the event was delivered to holds the capture of its pointer. */
function hasCapture(e: PointerEvent<SVGGElement>): boolean {
  try {
    return e.currentTarget.hasPointerCapture(e.pointerId);
  } catch {
    return false;
  }
}

/**
 * Props for something that is on only while it is held down (a push button,
 * the click of a joystick). `onHold(true)` when the pointer goes down on it,
 * `onHold(false)` once when it lets go, wherever on the screen that happens.
 *
 * The press captures the pointer, and the browser gives the capture back
 * right after the pointer went up or was cancelled, so losing the capture is
 * the one signal for "let go". Should the capture fail, the plain up, cancel
 * and leave events stand in for it.
 */
export function holdable(
  running: boolean,
  held: boolean,
  label: string,
  onHold: (held: boolean) => void,
): BodyControlProps {
  if (!running) return {};
  const release = (): void => onHold(false);
  const releaseUncaptured = (e: PointerEvent<SVGGElement>): void => {
    if (!hasCapture(e)) release();
  };
  return {
    role: 'button',
    'aria-label': label,
    'aria-pressed': held,
    style: OPERABLE,
    onPointerDown(e) {
      if (!isPress(e)) return;
      e.stopPropagation();
      try {
        // With the pointer captured, the release arrives here even after it slid off the cap.
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone; the handlers below let go without a capture.
      }
      onHold(true);
    },
    onLostPointerCapture: release,
    onPointerUp(e) {
      if (isPress(e)) releaseUncaptured(e);
    },
    onPointerCancel: releaseUncaptured,
    onPointerLeave(e) {
      // A hover passing over the cap is not a release: only a pointer that leaves while still down.
      if (e.buttons & 1) releaseUncaptured(e);
    },
  };
}

/**
 * Props for something that stays where it is put (a slide switch, a sensor
 * that is sensing or not): `onFlip()` on every press.
 */
export function flippable(running: boolean, on: boolean, label: string, onFlip: () => void): BodyControlProps {
  if (!running) return {};
  return {
    role: 'switch',
    'aria-label': label,
    'aria-checked': on,
    style: OPERABLE,
    onPointerDown(e) {
      if (!isPress(e)) return;
      e.stopPropagation();
      onFlip();
    },
  };
}

/**
 * A number on its way into SVG markup: two decimals are plenty for a drawing
 * in pixels, and keep the attributes short and steady from frame to frame.
 */
export const num = (value: number): number => Math.round(value * 100) / 100;
