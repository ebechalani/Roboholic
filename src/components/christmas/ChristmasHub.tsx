'use client';

/**
 * The games page of the Christmas camp. Pick an age, pick a game. The game is
 * in the address (`/christmas#quiz`), so a coach can open one directly and
 * the back button returns to the games.
 */
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { ClipboardList, Users } from 'lucide-react';
import { AGES, GAMES, gameById, type AgeId, type GameId, type GameInfo } from '@/lib/christmas/games';
import { GameFrame, Garland, Snowfall } from './kit';
import { keepSoundAwake } from './sound';

function Loading() {
  return (
    <p role="status" className="flex flex-1 items-center justify-center font-festive text-2xl font-semibold text-white/90">
      One moment…
    </p>
  );
}

// Each game is fetched on its own, so the page opens quickly on a phone.
// (Next needs the options written out for every one of them.)
const SCREENS: Record<GameId, ComponentType> = {
  tree: dynamic(() => import('./TreeDecorator'), { ssr: false, loading: Loading }),
  patterns: dynamic(() => import('./PatternLights'), { ssr: false, loading: Loading }),
  reindeer: dynamic(() => import('./ReindeerCode'), { ssr: false, loading: Loading }),
  memory: dynamic(() => import('./ElfMemory'), { ssr: false, loading: Loading }),
  catcher: dynamic(() => import('./GiftCatcher'), { ssr: false, loading: Loading }),
  piano: dynamic(() => import('./CandyPiano'), { ssr: false, loading: Loading }),
  bingo: dynamic(() => import('./BingoCaller'), { ssr: false, loading: Loading }),
  wheel: dynamic(() => import('./PartyWheel'), { ssr: false, loading: Loading }),
  quiz: dynamic(() => import('./QuizShow'), { ssr: false, loading: Loading }),
  escape: dynamic(() => import('./EscapeRoom'), { ssr: false, loading: Loading }),
  flake: dynamic(() => import('./SnowflakeMaker'), { ssr: false, loading: Loading }),
  maze: dynamic(() => import('./SantaMaze'), { ssr: false, loading: Loading }),
  snap: dynamic(() => import('./SantaSnap'), { ssr: false, loading: Loading }),
  race: dynamic(() => import('./ReindeerRace'), { ssr: false, loading: Loading }),
  act: dynamic(() => import('./ActOrDraw'), { ssr: false, loading: Loading }),
  tower: dynamic(() => import('./PresentTower'), { ssr: false, loading: Loading }),
  cannon: dynamic(() => import('./SnowballCannon'), { ssr: false, loading: Loading }),
};

/** Fetch every game quietly, so they all still open when the Wi-Fi drops. */
function fetchAllGames(): void {
  void Promise.allSettled([
    import('./TreeDecorator'),
    import('./PatternLights'),
    import('./ReindeerCode'),
    import('./ElfMemory'),
    import('./GiftCatcher'),
    import('./CandyPiano'),
    import('./BingoCaller'),
    import('./PartyWheel'),
    import('./QuizShow'),
    import('./EscapeRoom'),
    import('./SnowflakeMaker'),
    import('./SantaMaze'),
    import('./SantaSnap'),
    import('./ReindeerRace'),
    import('./ActOrDraw'),
    import('./PresentTower'),
    import('./SnowballCannon'),
  ]);
}

function GameTile({ game, onOpen }: { game: GameInfo; onOpen(): void }) {
  const ages = game.ages.length === AGES.length ? 'All ages' : `Ages ${game.ages[0].split('-')[0]}–${game.ages[game.ages.length - 1].split('-')[1]}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex flex-col overflow-hidden rounded-[1.75rem] bg-xmas-cream text-left text-xmas-ink shadow-xl transition-transform duration-200 hover:-translate-y-1 focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-gold motion-reduce:transition-none"
    >
      <span className="relative flex h-32 w-full items-center justify-center sm:h-40" style={{ background: game.tint }}>
        <span className="text-7xl leading-none transition-transform duration-200 group-hover:scale-110 motion-reduce:transition-none sm:text-8xl" aria-hidden="true">
          {game.emoji}
        </span>
        {/* Snow on the window sill. */}
        <svg viewBox="0 0 400 24" preserveAspectRatio="none" className="absolute inset-x-0 -bottom-px h-5 w-full" aria-hidden="true">
          <path d="M0 24 V12 Q40 0 90 10 T190 9 T290 11 T400 8 V24 Z" fill="#FFF8EC" />
        </svg>
      </span>
      <span className="flex flex-1 flex-col gap-1.5 px-5 pb-5 pt-2">
        <span className="font-festive text-xl font-bold leading-tight">{game.title}</span>
        <span className="flex-1 text-[0.95rem] leading-snug text-xmas-ink/80">{game.blurb}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-xmas-ink/75">
          <span>{ages}</span>
          <span className="inline-flex items-center gap-1">
            <Users size={14} aria-hidden="true" /> {game.players}
          </span>
        </span>
      </span>
    </button>
  );
}

/** The village at the bottom of the page. */
function Village() {
  const fir = (x: number, y: number, s: number) => (
    <g key={`${x}`} transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 -90 L34 -30 H-34 Z M0 -60 L44 10 H-44 Z" fill="#0F3D2A" />
      <rect x={-6} y={10} width={12} height={16} fill="#2A1C10" />
    </g>
  );
  return (
    <svg viewBox="0 0 1200 190" preserveAspectRatio="xMidYMax slice" aria-hidden="true" className="block h-32 w-full sm:h-44">
      <path d="M0 120 Q200 60 420 110 T820 95 T1200 115 V190 H0 Z" fill="#A9C3EA" />
      {[fir(90, 118, 0.9), fir(170, 108, 0.6), fir(980, 112, 0.95), fir(1070, 116, 0.65), fir(1140, 120, 0.8), fir(430, 122, 0.55)]}
      <g transform="translate(600 118)">
        <rect x={-72} y={-46} width={144} height={62} fill="#8C3B2E" />
        <path d="M-88 -42 L0 -96 L88 -42 Z" fill="#4A1C22" />
        <path d="M-88 -42 L0 -96 L88 -42 H66 Q34 -60 0 -80 Q-34 -60 -66 -42 Z" fill="#FFFFFF" />
        <rect x={34} y={-92} width={16} height={34} fill="#6B2A22" />
        <rect x={-14} y={-18} width={28} height={34} rx={3} fill="#4B2C15" />
        <rect x={-56} y={-30} width={26} height={24} fill="#FFD66B" />
        <rect x={30} y={-30} width={26} height={24} fill="#FFD66B" />
        <path d="M-43 -30 V-6 M-56 -18 H-30 M43 -30 V-6 M30 -18 H56" stroke="#8C3B2E" strokeWidth={3} />
      </g>
      <path d="M0 150 Q260 112 560 142 T1200 136 V190 H0 Z" fill="#F4F8FF" />
    </svg>
  );
}

export default function ChristmasHub() {
  const [open, setOpen] = useState<GameInfo | null>(null);
  const [age, setAge] = useState<AgeId | 'all'>('all');

  /** How far down the list was, so leaving a game comes back to the same tile. */
  const listTop = useRef(0);

  // The address decides which game is open (a link, the back button).
  useEffect(() => {
    const look = () => setOpen(gameById(window.location.hash.slice(1)) ?? null);
    look();
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: open ? 0 : listTop.current, behavior: 'instant' });
  }, [open]);

  useEffect(() => keepSoundAwake(), []);

  useEffect(() => {
    const timer = window.setTimeout(fetchAllGames, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const start = (game: GameInfo) => {
    listTop.current = window.scrollY;
    setOpen(game);
    window.location.hash = game.id;
  };
  const exit = useCallback(() => {
    setOpen(null);
    window.location.hash = '';
  }, []);

  if (open) {
    const Screen = SCREENS[open.id];
    return (
      <GameFrame game={open} onExit={exit}>
        <Screen />
      </GameFrame>
    );
  }

  const shown = age === 'all' ? GAMES : GAMES.filter((g) => g.ages.includes(age));
  return (
    <div className="relative flex min-h-screen touch-manipulation flex-col overflow-hidden bg-gradient-to-b from-xmas-night via-xmas-dusk to-[#3A66A8] text-white">
      <Snowfall />
      <Garland />
      <main className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-10 sm:px-6">
        <header className="pb-8 pt-4 text-center sm:pt-6">
          <p className="font-festive text-lg font-medium text-white/85">RoboHolic Academy</p>
          <h1 className="font-festive text-5xl font-bold leading-none sm:text-7xl">Christmas Camp</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-white/90">{GAMES.length} games for the holidays. How old are you?</p>
          <div role="group" aria-label="Your age" className="mt-5 flex flex-wrap justify-center gap-2">
            {[{ id: 'all' as const, label: 'Everything' }, ...AGES].map((a) => {
              const on = a.id === age;
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setAge(a.id)}
                  className={`min-h-[52px] min-w-[72px] rounded-2xl px-4 font-festive text-xl font-semibold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${
                    on ? 'bg-xmas-gold text-xmas-ink' : 'bg-white/10 text-white ring-1 ring-inset ring-white/30 hover:bg-white/20'
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        </header>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((g) => (
            <li key={g.id} className="flex [&>button]:w-full">
              <GameTile game={g} onOpen={() => start(g)} />
            </li>
          ))}
        </ul>
      </main>
      <Village />
      <footer className="relative bg-[#F4F8FF] px-4 pb-6 text-center">
        <Link href="/christmas/coach" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 font-semibold text-[#1D4E89] underline-offset-4 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-xmas-gold">
          <ClipboardList size={18} aria-hidden="true" /> For coaches: the plan and the cards to print
        </Link>
      </footer>
    </div>
  );
}
