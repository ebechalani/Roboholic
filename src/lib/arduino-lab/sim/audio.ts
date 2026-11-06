/**
 * Buzzer sound: a Web Audio square-wave oscillator that follows the frequency
 * reported by the buzzer part (ported from the ZERO1 simulator's `ui/audio.ts`).
 *
 * The AudioContext is created on the first sound, not up front: browsers
 * refuse audio from a page nobody has touched yet, and by the time a sketch
 * beeps the student has pressed Start. Where there is no Web Audio at all
 * (node, tests, an old browser) every call simply does nothing.
 */

/** localStorage key remembering the mute switch. */
export const MUTE_STORAGE_KEY = 'arduino-lab.mute';

export interface BuzzerAudio {
  /** Call every frame with the frequency to sound, in Hz (null = silent). */
  update(freq: number | null): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** Stop the oscillator and release the AudioContext. Nothing sounds afterwards. */
  dispose(): void;
}

export interface BuzzerAudioOptions {
  /** Output gain while sounding (default 0.05, deliberately quiet). */
  gain?: number;
  muted?: boolean;
}

const DEFAULT_GAIN = 0.05;
/** Seconds for gain/frequency ramps, short enough to keep beeps crisp but avoid clicks. */
const RAMP_S = 0.004;
/** Highest frequency handed to the oscillator (the top of human hearing). */
const MAX_FREQ_HZ = 20000;
/**
 * Input events that count as the student touching the page. Some browsers
 * (Safari, every browser on iOS) keep a context asleep until `resume()` is
 * called from inside one of these.
 */
const GESTURE_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type AudioContextCtor = new () => AudioContext;

/** The browser's AudioContext constructor, or undefined where there is no Web Audio (node, tests). */
function audioContextCtor(): AudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const host = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return host.AudioContext ?? host.webkitAudioContext;
}

/**
 * Create the buzzer audio output. Safe to call in environments without
 * Web Audio (it then does nothing), and none of its methods ever throws.
 */
export function createBuzzerAudio(options: BuzzerAudioOptions = {}): BuzzerAudio {
  const gainLevel = options.gain ?? DEFAULT_GAIN;
  let muted = options.muted ?? false;
  let ctx: AudioContext | null = null;
  let osc: OscillatorNode | null = null;
  let gain: GainNode | null = null;
  let wantedFreq: number | null = null;
  let appliedFreq: number | null = null;
  let appliedGain = 0;
  /** There is no Web Audio here, or creating the context failed: do not try again on every note. */
  let unavailable = false;
  let disposed = false;

  /** Ask a sleeping context to run. Also the gesture listener: a browser that refused before allows it now. */
  const wake = (): void => {
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    try {
      void Promise.resolve(ctx.resume()).catch(() => undefined);
    } catch {
      // Not allowed yet: the next gesture tries again.
    }
  };

  function addGestureListeners(): void {
    if (typeof document === 'undefined') return;
    for (const type of GESTURE_EVENTS) document.addEventListener(type, wake, { passive: true });
  }

  function removeGestureListeners(): void {
    if (typeof document === 'undefined') return;
    for (const type of GESTURE_EVENTS) document.removeEventListener(type, wake);
  }

  /** Build the oscillator -> gain -> speakers chain on first use. False where there is no Web Audio. */
  function ensureContext(): boolean {
    if (ctx) return true;
    if (unavailable) return false;
    const Ctor = audioContextCtor();
    if (!Ctor) {
      unavailable = true;
      return false;
    }
    let created: AudioContext | null = null;
    try {
      created = new Ctor();
      const oscillator = created.createOscillator();
      oscillator.type = 'square';
      const gainNode = created.createGain();
      gainNode.gain.value = 0;
      oscillator.connect(gainNode);
      gainNode.connect(created.destination);
      oscillator.start();
      ctx = created;
      osc = oscillator;
      gain = gainNode;
      addGestureListeners();
      return true;
    } catch {
      unavailable = true;
      release(created);
      return false;
    }
  }

  /** Bring the oscillator in line with the wanted frequency and the mute switch. */
  function apply(): void {
    if (disposed) return;
    const sounding = wantedFreq !== null && !muted;
    // Before the first sound there is no context, and nothing to silence either.
    if (!ctx && !(sounding && ensureContext())) return;
    if (!ctx || !osc || !gain) return;
    try {
      wake();
      const now = ctx.currentTime;
      if (wantedFreq !== null && wantedFreq !== appliedFreq) {
        // Out of silence the pitch is set at once (a slide would be heard as a chirp); between two notes it slides.
        if (appliedGain === 0) osc.frequency.setValueAtTime(wantedFreq, now);
        else osc.frequency.setTargetAtTime(wantedFreq, now, RAMP_S);
        appliedFreq = wantedFreq;
      }
      const targetGain = sounding ? gainLevel : 0;
      if (targetGain !== appliedGain) {
        gain.gain.setTargetAtTime(targetGain, now, RAMP_S);
        appliedGain = targetGain;
      }
    } catch {
      // The browser took the context away: stay silent rather than break the simulation.
    }
  }

  return {
    update(freq) {
      const next = freq !== null && Number.isFinite(freq) && freq > 0 ? Math.min(freq, MAX_FREQ_HZ) : null;
      if (next === wantedFreq) return;
      wantedFreq = next;
      apply();
    },
    setMuted(m) {
      muted = m;
      apply();
    },
    isMuted: () => muted,
    dispose() {
      if (disposed) return;
      disposed = true;
      removeGestureListeners();
      try {
        osc?.stop();
      } catch {
        // Already stopped.
      }
      release(ctx);
      ctx = null;
      osc = null;
      gain = null;
    },
  };
}

/** Close a context, whatever state it is in. */
function release(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    void Promise.resolve(ctx.close()).catch(() => undefined);
  } catch {
    // Already closed.
  }
}

/** Read the remembered mute state (default: not muted). */
export function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remember the mute state for the next visit. */
export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Storage unavailable: nothing to remember.
  }
}
