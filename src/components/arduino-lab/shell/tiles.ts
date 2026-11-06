/**
 * The tiles of the parts palette: one per part type, or one per variant for
 * a type that has variants, grouped the way the palette lists them.
 */
import { defaultProps } from '@/lib/arduino-lab/circuit/catalog';
import type { PartCategory, PartModule, PartProps } from '@/lib/arduino-lab/circuit/types';

/** One thing the palette can add. */
export interface PaletteTile {
  /** Unique among the tiles; safe to use in an element id. */
  key: string;
  module: PartModule;
  /** `PartVariant.name` when the tile stands for a variant of its type. */
  variant?: string;
  /** Name under the tile. */
  name: string;
  description: string;
  /** The settings a part made from this tile starts with (what its picture is drawn with). */
  props: PartProps;
}

/** A titled group of tiles. */
export interface TileGroup {
  category: PartCategory;
  title: string;
  tiles: PaletteTile[];
}

/** The palette's groups, in the order they are listed. */
export const CATEGORY_TITLES: readonly { category: PartCategory; title: string }[] = [
  { category: 'output', title: 'Outputs' },
  { category: 'input', title: 'Inputs' },
  { category: 'sensor', title: 'Sensors' },
  { category: 'display', title: 'Displays' },
  { category: 'motion', title: 'Motion' },
];

/** Every tile of the palette, in catalogue order. */
export function paletteTiles(modules: readonly PartModule[]): PaletteTile[] {
  const tiles: PaletteTile[] = [];
  for (const partModule of modules) {
    const { def } = partModule;
    const base = defaultProps(def);
    if (def.variants && def.variants.length > 0) {
      def.variants.forEach((variant, index) => {
        tiles.push({
          key: `${def.type}-v${index}`,
          module: partModule,
          variant: variant.name,
          name: variant.name,
          description: variant.description,
          props: { ...base, ...variant.props },
        });
      });
    } else {
      tiles.push({ key: def.type, module: partModule, name: def.name, description: def.description, props: base });
    }
  }
  return tiles;
}

/** The tiles a search finds: every word typed must appear in the tile's name, description or type. */
export function searchTiles(tiles: readonly PaletteTile[], query: string): PaletteTile[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...tiles];
  return tiles.filter((tile) => {
    const text = `${tile.name} ${tile.description} ${tile.module.def.name} ${tile.module.def.type}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Tiles sorted into the palette's groups; groups without a tile are left out. */
export function groupTiles(tiles: readonly PaletteTile[]): TileGroup[] {
  return CATEGORY_TITLES.map(({ category, title }) => ({
    category,
    title,
    tiles: tiles.filter((tile) => tile.module.def.category === category),
  })).filter((group) => group.tiles.length > 0);
}
