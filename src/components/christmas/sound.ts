'use client';

/**
 * Sounds of the Christmas games, made in the browser: no files to load, so
 * they also work when the Wi-Fi at the camp does not. One switch silences
 * all of them and is remembered on this device.
 */
import { useEffect, useSyncExternalStore } from 'react';

const MUTE_KEY = 'rh-christmas:muted';

let context: AudioContext | null = null;
/** The browser lets us make sounds now. */
let running = false;
let muted: boolean | null = null;
const listeners = new Set<() => void>();

function readMuted(): boolean {
  if (muted === null) {
    try {
      muted = window.localStorage.getItem(MUTE_KEY) === 'yes';
    } catch {
      muted = false; // storage switched off: sound is on, and the switch still works
    }
  }
  return muted;
}

function setMuted(on: boolean): void {
  muted = on;
  try {
    window.localStorage.setItem(MUTE_KEY, on ? 'yes' : 'no');
  } catch {
    // The choice then lasts as long as the page is open.
  }
  listeners.forEach((tell) => tell());
}

/** Whether the sound is off, and the switch for it. */
export function useMuted(): [boolean, (on: boolean) => void] {
  const value = useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    readMuted,
    () => false,
  );
  return [value, setMuted];
}

/** Whether the browser lets us make sounds. Before the first tap, click or key it does not. */
export function useSoundAllowed(): boolean {
  useEffect(() => void audio(), []);
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => running,
    () => true,
  );
}

/** The browser only allows sound after a tap, a click or a key. */
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  // iPads from before 2021 only know it under its old name.
  const Context = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  try {
    if (!context) {
      const made = (context = new Context());
      const look = () => {
        running = made.state === 'running';
        listeners.forEach((tell) => tell());
      };
      made.addEventListener('statechange', look);
      running = made.state === 'running';
    }
    // Asleep until the first tap, and again after an iPad was locked ("interrupted").
    if (context.state !== 'running') void context.resume().catch(() => undefined);
    return context;
  } catch {
    return null;
  }
}

/**
 * Keep the sound awake while the games are open. A tablet only lets sound
 * start when a finger goes up, but the piano and the tree play when it goes
 * down: without this they would stay silent on an iPad. Returns the way to stop.
 */
export function keepSoundAwake(): () => void {
  // Chrome looks for its voices when somebody asks for the first time, and that first answer is empty.
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  const wake = () => {
    if (!readMuted()) audio();
  };
  const moments = ['touchend', 'pointerup', 'click', 'keydown'] as const;
  moments.forEach((m) => window.addEventListener(m, wake, true));
  return () => moments.forEach((m) => window.removeEventListener(m, wake, true));
}

export interface Note {
  hz: number;
  /** Seconds from now. */
  at?: number;
  /** Seconds it sounds. */
  long: number;
  /** 0 to 1. */
  loud?: number;
  shape?: OscillatorType;
}

/** Play some notes. The returned function stops the ones that have not finished. */
export function playNotes(notes: readonly Note[]): () => void {
  if (readMuted()) return () => undefined;
  const ctx = audio();
  if (!ctx) return () => undefined;
  const playing = notes.map(({ hz, at = 0, long, loud = 0.25, shape = 'triangle' }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + at;
    osc.type = shape;
    osc.frequency.value = hz;
    // A quick rise and a soft fall, like a little bell.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(loud, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + long);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + long + 0.05);
    return osc;
  });
  return () => {
    for (const osc of playing) {
      try {
        osc.stop();
      } catch {
        // It had finished already.
      }
    }
  };
}

/** The little sounds the games share. */
export const sfx = {
  tap: () => playNotes([{ hz: 660, long: 0.08, loud: 0.12 }]),
  good: () => playNotes([{ hz: 784, long: 0.16 }, { hz: 1047, at: 0.1, long: 0.28 }]),
  star: () => playNotes([{ hz: 1047, long: 0.12 }, { hz: 1319, at: 0.07, long: 0.12 }, { hz: 1568, at: 0.14, long: 0.3 }]),
  // Low and soft: a mistake should not feel like a punishment.
  oops: () => playNotes([{ hz: 220, long: 0.18, loud: 0.2, shape: 'sine' }, { hz: 185, at: 0.12, long: 0.24, loud: 0.2, shape: 'sine' }]),
  tick: () => playNotes([{ hz: 1200, long: 0.04, loud: 0.1, shape: 'square' }]),
  bell: () => playNotes([{ hz: 1319, long: 0.9, loud: 0.2 }, { hz: 2637, long: 0.5, loud: 0.07, shape: 'sine' }]),
  win: () =>
    playNotes([
      { hz: 523, long: 0.16 },
      { hz: 659, at: 0.13, long: 0.16 },
      { hz: 784, at: 0.26, long: 0.16 },
      { hz: 1047, at: 0.39, long: 0.55 },
      { hz: 1319, at: 0.39, long: 0.55, loud: 0.15 },
    ]),
} as const;

/** Say something aloud, for those who cannot read yet. Only with an English voice: another one makes a riddle of it. */
export function speak(text: string): void {
  if (readMuted() || !running || typeof speechSynthesis === 'undefined') return;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('en'));
  if (!voice) return;
  const words = new SpeechSynthesisUtterance(text);
  words.voice = voice;
  words.lang = voice.lang;
  speechSynthesis.cancel();
  speechSynthesis.speak(words);
}
