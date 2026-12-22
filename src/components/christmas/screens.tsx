'use client';

/** Every game, fetched on its own, so a page with all of them opens quickly on a phone. */
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { GameId } from '@/lib/christmas/games';

function Loading() {
  return (
    <p role="status" className="flex flex-1 items-center justify-center font-festive text-2xl font-semibold text-white/90">
      One moment…
    </p>
  );
}

// (Next needs the options written out for every one of them.)
export const SCREENS: Record<GameId, ComponentType> = {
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
export function fetchAllGames(): void {
  const games: Promise<unknown>[] = [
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
  ];
  games.forEach((game) => void game.catch(() => undefined));
}
