/**
 * What a TV accepts from a tablet. The tablet is in the hands of a child who
 * may know the developer tools, so the TV trusts nothing: what our games
 * cannot have made is not built. (Our games: at most 13 levels deep and a few
 * hundred pieces, a big snowflake 2,000. With 3,000 levels, half a million
 * texts or 100,000 attributes the page of the TV would stand still.)
 */
import type { Picture } from './mirror';

/**
 * The tags of our games and their plain relatives. None of them runs, loads or
 * flashes. A test reads the games and finds new ones. (Patterns and masks are
 * not here: with one in the other in the other, a small picture takes hours.
 * Nor are forms: with a field called "nextSibling" a form answers with that
 * field, and whoever walks through the page never comes to an end.)
 */
export const TAGS = new Set(
  (
    'a article aside b br button caption circle code dd details div dl dt ellipse em fieldset figcaption figure footer g h1 h2 h3 h4 header hr i img input kbd label legend li line main ' +
    'nav ol option p path polygon polyline pre rect section select small span strong sub summary sup svg table tbody td text textarea tfoot th thead time tr tspan u ul use'
  ).split(' '),
);
const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

/** The style without what could make the TV flash, load something or work too hard. Our snow and our paper bits keep their own pace. */
function calm(style: string): string {
  return style
    .split(';')
    .filter((rule) => {
      const [name = '', value = ''] = rule.split(':').map((part) => part.trim().toLowerCase());
      // Not every "image": older iPads write the stripes of the piano as background-image.
      if (/url|image-set|filter|dash|path|!|\\/i.test(rule)) return false;
      // Text in 100,000 columns, and boxes behind soft masks.
      if (/^(-webkit-)?(column|mask)/.test(name)) return false;
      // A thousand soft shadows keep a TV busy for a minute. Ours is one hard edge inside a card.
      if (name.endsWith('shadow')) return value.includes('inset') && value.length < 60;
      if (name === 'animation-duration') return /^[\d.]+s$/.test(value) && parseFloat(value) >= 1;
      return name === 'animation-delay' || !name.includes('animation');
    })
    .join(';');
}

/** The dashes of our games: a candy cane, the light that is missing, the way of a snowball. A few lines with very fine ones stop the screen. */
export const DASHES = new Set(['2 13', '9 8', '9 11']);

/** What this attribute becomes on the TV; null: nothing. */
export function allowed(tag: string, name: string, value: string): string | null {
  // (A photo called "body" would take the place of the body of its page, and a thousand blurred circles stop the screen.)
  if (/^on|^(name|form|filter|mask|clip-path|pathlength|srcdoc|srcset|action|formaction|ping|autofocus|target|poster|background|is|contenteditable)$/i.test(name)) return null;
  if (/href$/i.test(name)) return value.startsWith('#') ? value : null;
  if (/^src$/i.test(name)) return tag === 'img' && PHOTO.test(value) ? value : null;
  if (/^style$/i.test(name)) return calm(value);
  if (/dasharray/i.test(name)) return DASHES.has(value) ? value : null;
  // "\75rl(" is url( too.
  return /url\(|\\/i.test(value) ? null : value;
}

/** Of a snowflake with 900 lines, each of them drawn twelve times. */
const MOST_PIECES = 12_000;
const MOST_ATTRIBUTES = 40;
/** All the copies of all the lines (`use`), as text. */
const MOST_COPIED = 20_000_000;
/** All the lines with dashes, as text. (An ellipse counts for 40 letters.) */
const MOST_DASHED = 12_000;
/**
 * Classes of the whole site that cost a TV a lot when thousands of boxes have
 * them: soft ones, shadows, and what moves. Our games: at most 25 (the pictures
 * of the bingo that nobody has called yet), 50 and 150.
 */
const COSTLY: readonly [RegExp, number][] = [
  [/blur|drop-shadow|brightness|contrast|grayscale|invert|saturate|sepia|hue-rotate|blend/, 60],
  [/shadow/, 400],
  [/animate-|transition|xmas-(flake|confetti|wobble|drop|banner|cheer|pop)/, 600],
];

function isAttributes(v: unknown): v is Record<string, string> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const all = Object.values(v);
  return all.length <= MOST_ATTRIBUTES && all.every((a) => typeof a === 'string');
}

/** Whether one of our games can have made this. */
export function isPicture(v: unknown): v is Picture {
  if (typeof v !== 'object' || v === null) return false;
  let pieces = 0;
  let photos = 0;
  let copied = 0;
  let dashed = 0;
  const costly = COSTLY.map(() => 0);
  const numbers = new Set<number>();
  /** What can be copied: how long it is. Only a line with a name of its own and nothing in it, because copies of copies have no end. */
  const originals = new Map<string, number>();
  const isTwig = (twig: unknown, deep: number): boolean => {
    if (++pieces > MOST_PIECES) return false;
    if (typeof twig === 'string') return twig.length <= 2000;
    if (!Array.isArray(twig) || twig.length !== 4 || deep > 40) return false;
    const [n, tag, attrs, kids] = twig as unknown[];
    if (typeof n !== 'number' || numbers.has(n) || typeof tag !== 'string' || (tag === 'img' && ++photos > 2)) return false;
    numbers.add(n);
    if (!isAttributes(attrs) || !Array.isArray(kids)) return false;
    // A style that moves counts like a class.
    const looks = `${attrs.class ?? ''} ${/transition|animat/i.test(attrs.style ?? '') ? 'transition' : ''}`;
    if (COSTLY.some(([kind, most], i) => kind.test(looks) && ++costly[i] > most)) return false;
    if ('stroke-dasharray' in attrs) {
      // Not for a whole group of lines, not for one that is a million long, and not for one that is copied or gets its size elsewhere.
      const { d = '', points = '', rx = '0', ry = '0' } = attrs;
      dashed += Math.max(40, d.length + points.length);
      if (!/^(path|polyline|ellipse)$/.test(tag) || dashed > MOST_DASHED || /(^|[^\d.])\d{5}|e/i.test(`${d} ${points}`)) return false;
      if (![rx, ry].every((r) => /^\d{1,4}(\.\d+)?$/.test(r)) || 'id' in attrs || 'class' in attrs || 'style' in attrs) return false;
    }
    if (tag === 'use') {
      copied += originals.get(attrs.href) ?? Infinity;
      if (copied > MOST_COPIED) return false;
    } else if ('id' in attrs) {
      const name = `#${attrs.id}`;
      originals.set(name, tag === 'path' && kids.length === 0 && /^#[\w:-]+$/.test(name) && !originals.has(name) ? (attrs.d ?? '').length : Infinity);
    }
    return kids.every((kid) => isTwig(kid, deep + 1));
  };
  const isSize = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 10_000;
  const { w, h, y, view, html, body, page } = v as Record<string, unknown>;
  return (
    [w, h].every(isSize) &&
    typeof y === 'number' &&
    Math.abs(y) < 1e6 &&
    Array.isArray(view) &&
    view.length === 4 &&
    view.every(isSize) &&
    isAttributes(html) &&
    isAttributes(body) &&
    Array.isArray(page) &&
    page.every((twig) => isTwig(twig, 1))
  );
}
