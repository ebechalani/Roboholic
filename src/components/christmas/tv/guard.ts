/**
 * What a TV accepts from a tablet. The tablet is in the hands of a child who
 * may know the developer tools, so the TV trusts nothing: what our games
 * cannot have made is not built. (Our games: at most 13 levels deep and 500
 * pieces. 3,000 levels would crash the page of the TV.)
 */
import type { Picture } from './mirror';

/** The tags of our games and their plain relatives. None of them runs, loads or flashes. A test reads the games and finds new ones. */
export const TAGS = new Set(
  (
    'a article aside b br button caption circle clipPath code dd defs details div dl dt ellipse em fieldset figcaption figure footer form g h1 h2 h3 h4 header hr i img input kbd label legend li line linearGradient main mask ' +
    'nav ol option p path pattern polygon polyline pre radialGradient rect section select small span stop strong sub summary sup svg symbol table tbody td text textarea tfoot th thead time tr tspan u ul use'
  ).split(' '),
);
const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

/** The style without what could make the TV flash or load something. Our snow and our paper bits keep their own pace. */
function calm(style: string): string {
  return style
    .split(';')
    .filter((rule) => {
      const [name = '', value = ''] = rule.split(':').map((part) => part.trim().toLowerCase());
      if (/url|image|\\/.test(rule)) return false;
      if (name === 'animation-duration') return /^[\d.]+s$/.test(value) && parseFloat(value) >= 1;
      return name === 'animation-delay' || !name.includes('animation');
    })
    .join(';');
}

/** What this attribute becomes on the TV; null: nothing. */
export function allowed(tag: string, name: string, value: string): string | null {
  if (/^on|^(srcdoc|srcset|action|formaction|ping|autofocus|target|poster|background|is|contenteditable)$/i.test(name)) return null;
  if (/href$/i.test(name)) return value.startsWith('#') ? value : null;
  if (/^src$/i.test(name)) return tag === 'img' && PHOTO.test(value) ? value : null;
  return /^style$/i.test(name) ? calm(value) : value;
}

const isAttributes = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((a) => typeof a === 'string');

/** Whether one of our games can have made this. */
export function isPicture(v: unknown): v is Picture {
  if (typeof v !== 'object' || v === null) return false;
  let pieces = 0;
  let photos = 0;
  const numbers = new Set<number>();
  const isTwig = (twig: unknown, deep: number): boolean => {
    if (typeof twig === 'string') return twig.length <= 2000;
    if (!Array.isArray(twig) || twig.length !== 4 || deep > 40 || ++pieces > 6000) return false;
    const [n, tag, attrs, kids] = twig as unknown[];
    if (typeof n !== 'number' || numbers.has(n) || typeof tag !== 'string' || (tag === 'img' && ++photos > 2)) return false;
    numbers.add(n);
    return isAttributes(attrs) && Array.isArray(kids) && kids.every((kid) => isTwig(kid, deep + 1));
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
