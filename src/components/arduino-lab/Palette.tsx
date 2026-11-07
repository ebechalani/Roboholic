'use client';

import { memo, useMemo, useState } from 'react';
import { Cpu, Search, X } from 'lucide-react';
import { PART_MODULES, defaultValues } from '@/lib/arduino-lab/circuit/catalog';
import { TERMINAL_STUB } from '@/lib/arduino-lab/circuit/layout';
import type { Part } from '@/lib/arduino-lab/circuit/types';
import { PART_VIEWS } from './parts';
import Boundary from './shell/Boundary';
import { FOCUS } from './shell/styles';
import { groupTiles, paletteTiles, searchTiles, type PaletteTile } from './shell/tiles';

export interface PaletteProps {
  /** The simulation is running: parts cannot be added. */
  disabled: boolean;
  /** A tile was clicked: add a part of this type (made from this variant, when the tile is one). */
  onAdd(partType: string, variant?: string): void;
  className?: string;
}

const noControl = (): void => undefined;

/** What a tile shows when its part has no drawing (or the drawing failed): a plain little board. */
function PlainPicture() {
  return (
    <span className="flex h-full w-full items-center justify-center">
      <span className="flex h-9 w-12 items-center justify-center rounded-md bg-[#1F3A5F] text-[#E8EEF7]">
        <Cpu size={18} aria-hidden="true" />
      </span>
    </span>
  );
}

/** The part's own drawing, switched off, scaled to fit the tile. */
function PartPicture({ tile }: { tile: PaletteTile }) {
  const { def } = tile.module;
  const View = PART_VIEWS[def.type];
  const values = useMemo(() => defaultValues(def), [def]);
  const part = useMemo<Part>(
    () => ({ id: `palette-${tile.key}`, type: def.type, label: tile.name, x: 0, y: 0, props: tile.props }),
    [tile, def],
  );
  // A part module that throws here must cost its tile the picture, not the lab the palette.
  const drawn = useMemo(() => {
    try {
      return { state: tile.module.idle(tile.props, values) as unknown, pins: def.terminals(tile.props) };
    } catch {
      return null;
    }
  }, [tile, def, values]);

  if (!View || !drawn) return <PlainPicture />;
  const { w, h } = def.size;
  return (
    <Boundary name={`the picture of ${def.type}`} fallback={<PlainPicture />}>
      <svg
        viewBox={`-3 -3 ${w + 6} ${h + TERMINAL_STUB + 6}`}
        className="h-full w-full"
        aria-hidden="true"
        focusable="false"
        style={{ pointerEvents: 'none' }}
      >
        {/* The pins, so that the tile looks like the part on the canvas. */}
        {drawn.pins.map((t) => (
          <rect key={t.id} x={t.x - 1.5} y={h - 1} width={3} height={TERMINAL_STUB + 1} rx={1} fill="#C9CED6" />
        ))}
        <View
          part={part}
          def={def}
          props={tile.props}
          state={drawn.state}
          values={values}
          running={false}
          working
          onControl={noControl}
        />
      </svg>
    </Boundary>
  );
}

const Tile = memo(function Tile({ tile, disabled, onAdd }: { tile: PaletteTile; disabled: boolean; onAdd: PaletteProps['onAdd'] }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onAdd(tile.module.def.type, tile.variant)}
      title={tile.description}
      aria-label={`Add ${tile.name}. ${tile.description}`}
      className={`flex min-h-[92px] flex-col items-center gap-1 rounded-xl border border-gray-200 bg-white p-2 text-center hover:border-blue-400 hover:bg-blue-50 active:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-gray-200 disabled:hover:bg-white ${FOCUS}`}
    >
      <span className="block h-12 w-full" aria-hidden="true">
        <PartPicture tile={tile} />
      </span>
      <span className="text-[11px] font-semibold leading-tight text-gray-700">{tile.name}</span>
    </button>
  );
});

const ALL_TILES = paletteTiles(PART_MODULES);

/**
 * The list of parts on the left of the lab: every part the lab knows, grouped
 * and searchable. Clicking a tile puts that part on the canvas.
 */
export default function Palette({ disabled, onAdd, className }: PaletteProps) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => groupTiles(searchTiles(ALL_TILES, query)), [query]);

  return (
    <aside aria-label="Parts" className={`flex min-h-0 flex-col border-gray-200 bg-white ${className ?? ''}`}>
      <div className="shrink-0 border-b border-gray-100 p-2">
        <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
          <h2 className="text-sm font-black text-gray-900">Parts</h2>
          <span className="text-[11px] text-gray-500">{disabled ? 'Stop the simulation to add parts' : 'Click a part to add it'}</span>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <label htmlFor="arduino-lab-part-search" className="sr-only">
            Search the parts
          </label>
          <input
            id="arduino-lab-part-search"
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
              }
            }}
            placeholder="Search parts"
            className={`h-9 w-full rounded-xl border border-gray-200 bg-white pl-8 pr-8 text-sm ${FOCUS}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear the search"
              className={`absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 ${FOCUS}`}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.length === 0 ? (
          <p className="px-1 py-3 text-sm text-gray-500">No part matches &ldquo;{query.trim()}&rdquo;. Try another word.</p>
        ) : (
          groups.map((group) => (
            <section key={group.category} aria-label={group.title} className="mb-3 last:mb-0">
              <h3 className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-gray-500">{group.title}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 lg:grid-cols-2">
                {group.tiles.map((tile) => (
                  <Tile key={tile.key} tile={tile} disabled={disabled} onAdd={onAdd} />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </aside>
  );
}
