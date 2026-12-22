'use client';

/**
 * Candy Piano (ages 6–12): five notes on the keys A, S, D, F and G. Those are
 * the letters on the back of a Makey Makey, so the keys can be five
 * clementines. In "Follow the lights" the next note of the song glows and the
 * song waits until it is played.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, RotateCcw, Square } from 'lucide-react';
import { Button, Choice, Confetti } from './kit';
import { playNotes, sfx } from './sound';
import { useAward, useStatus } from './tv/onair';

const KEYS = [
  { key: 'A', note: 'C', hz: 261.63, colour: '#D7263D', stripe: '#DE4D60' },
  { key: 'S', note: 'D', hz: 293.66, colour: '#E07A1F', stripe: '#E69247' },
  { key: 'D', note: 'E', hz: 329.63, colour: '#D9A206', stripe: '#E0B333' },
  { key: 'F', note: 'F', hz: 349.23, colour: '#2E9E5B', stripe: '#53AF78' },
  { key: 'G', note: 'G', hz: 392.0, colour: '#2F7DE1', stripe: '#5494E6' },
] as const;

type SongId = 'jingle' | 'joy';

/** A song: which key (0–4) and how many half beats. Both melodies are old and free for everybody. */
const SONGS: Record<SongId, { title: string; beat: number; notes: readonly (readonly [number, number])[] }> = {
  jingle: {
    title: 'Jingle Bells',
    beat: 0.16,
    // prettier-ignore
    notes: [
      [2, 2], [2, 2], [2, 4], [2, 2], [2, 2], [2, 4], [2, 2], [4, 2], [0, 3], [1, 1], [2, 8],
      [3, 2], [3, 2], [3, 3], [3, 1], [3, 2], [2, 2], [2, 2], [2, 1], [2, 1], [2, 2], [1, 2], [1, 2], [2, 2], [1, 4], [4, 4],
      [2, 2], [2, 2], [2, 4], [2, 2], [2, 2], [2, 4], [2, 2], [4, 2], [0, 3], [1, 1], [2, 8],
      [3, 2], [3, 2], [3, 3], [3, 1], [3, 2], [2, 2], [2, 2], [2, 1], [2, 1], [4, 2], [4, 2], [3, 2], [1, 2], [0, 8],
    ],
  },
  joy: {
    title: 'Ode to Joy',
    beat: 0.2,
    // prettier-ignore
    notes: [
      [2, 2], [2, 2], [3, 2], [4, 2], [4, 2], [3, 2], [2, 2], [1, 2], [0, 2], [0, 2], [1, 2], [2, 2], [2, 3], [1, 1], [1, 4],
      [2, 2], [2, 2], [3, 2], [4, 2], [4, 2], [3, 2], [2, 2], [1, 2], [0, 2], [0, 2], [1, 2], [2, 2], [1, 3], [0, 1], [0, 4],
    ],
  },
};

type Way = SongId | 'free';

const sound = (i: number, long = 0.55) => playNotes([{ hz: KEYS[i].hz, long, loud: 0.3 }, { hz: KEYS[i].hz * 2, long: long * 0.6, loud: 0.08, shape: 'sine' }]);

export default function CandyPiano() {
  const [way, setWay] = useState<Way>('jingle');
  const [at, setAt] = useState(0);
  /** Keys that are down now, so they look pressed. */
  const [down, setDown] = useState<readonly number[]>([]);
  const [listening, setListening] = useState(false);
  const [parties, setParties] = useState(0);
  const stopSong = useRef<(() => void) | null>(null);
  const timers = useRef<number[]>([]);

  const song = way === 'free' ? null : SONGS[way];
  const finished = song !== null && at >= song.notes.length;
  const next = song && !finished ? song.notes[at][0] : null;
  useStatus(song ? (finished ? `Bravo! ${song.title}` : song.title) : 'Playing freely', at, song?.notes.length ?? 0);
  useAward('piano', finished, way === 'jingle' ? 3 : 2, `played ${song?.title ?? 'a song'}`);

  const silence = useCallback(() => {
    stopSong.current?.();
    stopSong.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setListening(false);
    setDown([]);
  }, []);
  useEffect(() => silence, [silence]);

  const press = useCallback(
    (i: number) => {
      if (listening) return;
      sound(i);
      setDown((d) => (d.includes(i) ? d : [...d, i]));
      if (song && !finished && i === song.notes[at][0]) {
        setAt(at + 1);
        if (at + 1 === song.notes.length) {
          setParties((p) => p + 1);
          window.setTimeout(sfx.win, 500);
        }
      }
    },
    [listening, song, finished, at],
  );
  const release = useCallback((i: number) => setDown((d) => d.filter((x) => x !== i)), []);

  useEffect(() => {
    // By the place on the keyboard or by the letter. A Makey Makey sends places, and on a laptop
    // set to Arabic or French another letter lives there.
    const index = (e: KeyboardEvent) => KEYS.findIndex((k) => e.code === `Key${k.key}` || e.key.toUpperCase() === k.key);
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const i = index(e);
      if (i >= 0) press(i);
    };
    const onUp = (e: KeyboardEvent) => {
      const i = index(e);
      if (i >= 0) release(i);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [press, release]);

  /** Play the whole song, with the keys moving along. */
  const listen = () => {
    if (!song) return;
    silence();
    setListening(true);
    let t = 0.1;
    const notes = song.notes.map(([k, beats]) => {
      const note = { hz: KEYS[k].hz, at: t, long: Math.max(0.2, beats * song.beat * 0.95), loud: 0.3 };
      const from = t * 1000;
      const to = (t + beats * song.beat * 0.8) * 1000;
      timers.current.push(window.setTimeout(() => setDown([k]), from), window.setTimeout(() => setDown([]), to));
      t += beats * song.beat;
      return note;
    });
    stopSong.current = playNotes(notes);
    timers.current.push(window.setTimeout(silence, t * 1000 + 200));
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      <Confetti burst={parties} />
      <Choice
        label="What to play"
        value={way}
        options={[
          { value: 'jingle', label: 'Jingle Bells' },
          { value: 'joy', label: 'Ode to Joy' },
          { value: 'free', label: 'Play freely' },
        ]}
        onChange={(w: Way) => {
          silence();
          setWay(w);
          setAt(0);
        }}
      />

      {song && (
        <div className="w-full max-w-3xl">
          <p className="mb-3 text-center font-festive text-xl font-semibold" aria-live="polite">
            {finished ? `Bravo! That was ${song.title}.` : listening ? 'Listen first…' : 'Follow the lights: press the key that glows.'}
          </p>
          <div className="mx-auto h-3 max-w-xl overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={song.notes.length} aria-valuenow={at} aria-label="The song so far">
            <div className="h-full rounded-full bg-xmas-gold transition-[width] duration-200" style={{ width: `${(at / song.notes.length) * 100}%` }} />
          </div>
          {/* The note to play now is always the first one on the left, also on a narrow phone. */}
          <div className="mx-auto mt-3 flex min-h-[56px] max-w-md items-center gap-1.5 overflow-hidden px-1.5" aria-hidden="true">
            {song.notes.slice(at, at + 10).map(([k], i) => (
              <span
                key={at + i}
                className={`flex shrink-0 items-center justify-center rounded-full font-festive font-bold text-white ${i === 0 ? 'h-11 w-11 text-lg ring-4 ring-white' : 'h-8 w-8 text-sm opacity-75'}`}
                style={{ background: KEYS[k].colour }}
              >
                {KEYS[k].key}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex w-full max-w-3xl items-end justify-center gap-2 sm:gap-4">
        {KEYS.map((k, i) => {
          const pressed = down.includes(i);
          const glow = next === i && !listening;
          return (
            <button
              key={k.key}
              type="button"
              aria-label={`Note ${k.note}, key ${k.key}`}
              onPointerDown={(e) => {
                e.preventDefault();
                press(i);
              }}
              onPointerUp={() => release(i)}
              onPointerLeave={() => release(i)}
              onPointerCancel={() => release(i)}
              onClick={(e) => {
                // Enter on a focused key.
                if (e.detail === 0) {
                  press(i);
                  window.setTimeout(() => release(i), 150);
                }
              }}
              className={`relative flex h-48 h-[clamp(9rem,34vh,15rem)] flex-1 touch-none select-none flex-col items-center justify-end rounded-[2rem] pb-4 font-festive text-white shadow-lg transition-transform duration-75 focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${pressed ? 'translate-y-2 brightness-125' : ''} ${glow ? 'ring-8 ring-white' : ''}`}
              style={{ background: `repeating-linear-gradient(-38deg, ${k.colour} 0 26px, ${k.stripe} 26px 40px)` }}
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-2xl font-bold sm:h-16 sm:w-16 sm:text-3xl" style={{ color: k.colour }}>
                {k.key}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {song &&
          (listening ? (
            <Button calm look="berry" onClick={silence}>
              <Square size={18} aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button calm look="plain" onClick={listen}>
              <Headphones size={20} aria-hidden="true" /> Listen to it
            </Button>
          ))}
        {song && at > 0 && !listening && (
          <Button look="plain" onClick={() => setAt(0)}>
            <RotateCcw size={18} aria-hidden="true" /> From the start
          </Button>
        )}
      </div>
      <p data-tv-aside="" className="max-w-xl text-center text-white/80">
        With a Makey Makey: hold EARTH in one hand, connect the holes A, S, D, F and G on the back to five clementines, and touch them.
      </p>
    </div>
  );
}
