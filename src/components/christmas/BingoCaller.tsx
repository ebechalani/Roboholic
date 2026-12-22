'use client';

/** Picture Bingo (ages 4–9): the screen calls the pictures. The cards are printed from the coach plan. */
import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { PICTURES, type Picture } from '@/lib/christmas/pictures';
import { shuffled } from '@/lib/christmas/rng';
import { Button } from './kit';
import { sfx } from './sound';
import { useStatus } from './tv/onair';

export default function BingoCaller() {
  const [order, setOrder] = useState<Picture[]>(() => shuffled(Math.random, PICTURES));
  /** How many pictures have been called. */
  const [n, setN] = useState(0);
  const [asking, setAsking] = useState(false);
  const now = n > 0 ? order[n - 1] : null;
  const called = new Set(order.slice(0, n).map((p) => p.id));
  const empty = n >= order.length;
  useStatus(now ? `${now.word}!` : 'Get your cards', n, order.length);

  const next = useCallback(() => {
    if (n >= PICTURES.length) return;
    sfx.bell();
    setN(n + 1);
  }, [n]);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'ArrowRight') && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) next();
      }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [next]);

  return (
    <div className="flex flex-1 flex-col items-center gap-6 lg:flex-row lg:items-center lg:justify-center lg:gap-10">
      <div className="flex w-full max-w-md flex-col items-center gap-5">
        <div data-tv-view="" aria-live="assertive" className="flex aspect-square w-full max-w-[min(100%,46vh)] flex-col items-center justify-center rounded-[2.5rem] bg-xmas-cream text-xmas-ink shadow-xl">
          {now ? (
            <>
              <span key={now.id} className="animate-fade-in-up text-[9rem] text-[clamp(6rem,24vh,13rem)] leading-none motion-reduce:animate-none" aria-hidden="true">
                {now.emoji}
              </span>
              <span className="mt-[2vh] font-festive text-[min(3rem,9.5vw,7vh)] font-bold leading-tight">{now.word}</span>
            </>
          ) : (
            <p className="px-8 text-center font-festive text-2xl font-semibold">Has everybody got a card and some counters?</p>
          )}
        </div>
        <Button calm size="big" className="w-full max-w-xs" onClick={next} disabled={empty}>
          {n === 0 ? 'First picture' : empty ? 'All pictures called' : 'Next picture'}
        </Button>
        <p className="text-white/85">
          {n} of {order.length} called
        </p>
      </div>

      <div className="w-full max-w-md">
        <p className="mb-2 text-center text-sm text-white/85 lg:text-left">To check a card: the bright pictures have been called.</p>
        <ul className="grid grid-cols-6 gap-1.5">
          {PICTURES.map((p) => {
            const yes = called.has(p.id);
            return (
              <li
                key={p.id}
                aria-label={`${p.word}: ${yes ? 'called' : 'not called yet'}`}
                className={`flex aspect-square items-center justify-center rounded-xl text-2xl sm:text-3xl ${yes ? 'bg-xmas-cream' : 'bg-white/5 opacity-30 grayscale'}`}
              >
                <span aria-hidden="true">{p.emoji}</span>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex justify-center lg:justify-start">
          {asking ? (
            <div className="flex items-center gap-2 rounded-2xl bg-white/10 p-3">
              <span className="font-festive font-semibold">Start again?</span>
              <Button
                look="berry"
                onClick={() => {
                  setOrder(shuffled(Math.random, PICTURES));
                  setN(0);
                  setAsking(false);
                }}
              >
                Yes
              </Button>
              <Button look="plain" onClick={() => setAsking(false)}>
                No
              </Button>
            </div>
          ) : (
            <Button look="plain" disabled={n === 0} onClick={() => setAsking(true)}>
              <RotateCcw size={18} aria-hidden="true" /> New game
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
