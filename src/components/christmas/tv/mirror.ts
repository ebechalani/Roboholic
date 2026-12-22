/**
 * The live screen on the TV. A game is a page of HTML and SVG, so no film is
 * needed: the tablet copies its page as a small tree and the TV builds the
 * same page again, in a frame where no script can run. This works on every
 * tablet, also where a browser cannot share its screen, and it stays sharp on
 * a big TV.
 *
 * Marks in the games:
 *   data-tv-view   the part of the page worth looking at; the TV shows nothing
 *                  else (the last one in the page counts)
 *   data-tv-fill   with data-tv-view: this box is stretched, look at what is in it
 *   data-tv-aside  buttons at the edge of a game: not worth making the rest smaller
 *   data-tv-card   a page of its own for the TV, `hidden` on the tablet
 *   data-tv-hide   a secret: the TV shows a covered card
 *   data-tv-skip   not sent at all
 *   data-tv-blank  an empty space on the TV
 *   data-tv-bare   without its background, so the game stands in the tile
 */

import { TAGS, allowed } from './guard';

/** One piece of the page: a text, or [number, tag, attributes, children]. */
export type Twig = string | [number, string, Record<string, string>, Twig[]];

export interface Picture {
  /** The window of the device, and how far the TV scrolls the page in it. */
  w: number;
  h: number;
  y: number;
  /** The part worth looking at: left, top, width and height in that window. */
  view: [number, number, number, number];
  html: Record<string, string>;
  body: Record<string, string>;
  page: Twig[];
}

const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';

/** Not copied: they do nothing for the picture, or do too much. */
const NEVER = new Set(['script', 'style', 'link', 'meta', 'base', 'title', 'head', 'noscript', 'template', 'iframe', 'frame', 'object', 'embed', 'audio', 'video', 'source', 'track', 'portal', 'next-route-announcer']);

// ── On the tablet ────────────────────────────────────────────────

/** Every element keeps its number, so the TV knows it again in the next picture. */
const numbers = new WeakMap<Node, number>();
let lastNumber = 0;
function numberOf(node: Node): number {
  let n = numbers.get(node);
  if (n === undefined) numbers.set(node, (n = ++lastNumber));
  return n;
}

function attributes(el: Element): Record<string, string> {
  const all: Record<string, string> = {};
  for (const { name, value } of Array.from(el.attributes)) all[name] = value;
  return all;
}

let small: HTMLCanvasElement | null = null;
/** A painted game as a small photo. */
function photo(canvas: HTMLCanvasElement): string {
  try {
    small ??= document.createElement('canvas');
    small.width = Math.min(560, canvas.width);
    small.height = Math.round((small.width * canvas.height) / Math.max(1, canvas.width));
    small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height);
    return small.toDataURL('image/jpeg', 0.6);
  } catch {
    return '';
  }
}

function copy(node: Node): Twig | null {
  if (node.nodeType === Node.TEXT_NODE) return (node as Text).data || null;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  if (NEVER.has(el.localName) || el.hasAttribute('data-tv-skip')) return null;
  const attrs = attributes(el);
  if (el instanceof HTMLCanvasElement) return [numberOf(el), 'img', { ...attrs, src: photo(el), alt: '' }, []];
  if (el instanceof HTMLInputElement && el.type !== 'range') {
    // What is typed is nobody else's business, and it may be the answer.
    attrs.value = '•'.repeat(Math.min(12, el.value.length));
  }
  // The TV builds no forms (see guard.ts), and there is nothing to send on a TV.
  const tag = el.localName === 'form' ? 'div' : el.localName;
  if (el.hasAttribute('data-tv-hide')) return [numberOf(el), tag, attrs, ['🤫']];
  const kids: Twig[] = [];
  el.childNodes.forEach((child) => {
    const twig = copy(child);
    if (twig !== null) kids.push(twig);
  });
  return [numberOf(el), tag, attrs, kids];
}

/**
 * The part of the page that shows the game, without the empty space around it,
 * and how far the TV scrolls to see it. On a small tablet a child scrolls down
 * to a button (`scrolled`), and the room still wants to see the game.
 */
function viewOf(w: number, h: number, scrolled: number): Pick<Picture, 'y' | 'view'> {
  const all: Pick<Picture, 'y' | 'view'> = { y: scrolled, view: [0, 0, w, h] };
  if (document.querySelector('[data-tv-card]')) {
    // It fills the window, with its text in the middle. A whole upright window would be a narrow strip on the TV.
    const tall = Math.min(h, Math.round(w * 0.6));
    return { y: scrolled, view: [0, Math.round((h - tall) / 2), w, tall] };
  }
  const marks = document.querySelectorAll('[data-tv-view]');
  const mark = marks[marks.length - 1];
  if (!mark) return all;
  // The boxes of a game stand in one stretched box: look at what is in it.
  const filled = mark.hasAttribute('data-tv-fill') && mark.firstElementChild;
  const boxes: DOMRect[] = [];
  const asides: DOMRect[] = [];
  for (const el of filled ? Array.from(filled.children) : [mark]) {
    if (el.classList.contains('fixed')) continue;
    const box = el.getBoundingClientRect();
    // A sign that stays in sight while a child scrolls: its place is above the others.
    if (filled && el.classList.contains('sticky')) box.y = filled.getBoundingClientRect().top;
    if (box.width > 0 && box.height > 0) (el.hasAttribute('data-tv-aside') ? asides : boxes).push(box);
  }
  if (boxes.length === 0) return all;
  // In steps, so a line of text that changes does not make the picture breathe. One box keeps its size.
  const step = filled ? 24 : 1;
  const edge = filled ? 8 : 4;
  let top = Math.min(...boxes.map((b) => b.top));
  let bottom = Math.max(...boxes.map((b) => b.bottom));
  // As little as possible, until all of it is in the window, or the window is full of it.
  const high = top - edge;
  const low = bottom + edge - h;
  const shift = Math.round(Math.max(-scrolled, Math.min(Math.max(high, low), Math.max(Math.min(high, low), 0))));
  const before = asides.filter((b) => b.bottom <= top).map((b) => Math.ceil(b.bottom - shift));
  const after = asides.filter((b) => b.top >= bottom).map((b) => Math.floor(b.top - shift));
  top -= shift;
  bottom -= shift;
  const x = Math.max(0, Math.floor((Math.min(...boxes.map((b) => b.left)) - edge) / step) * step);
  const right = Math.min(w, Math.ceil((Math.max(...boxes.map((b) => b.right)) + edge) / step) * step);
  // The edge of a button does not peep into the picture.
  const y = Math.max(0, Math.floor((top - edge) / step) * step, ...before);
  const end = Math.min(h, Math.ceil((bottom + edge) / step) * step, ...after);
  return right - x < 80 || end - y < 80 ? all : { y: scrolled + shift, view: [x, y, right - x, end - y] };
}

/** Copy the page as it is now. */
export function takePicture(): Picture {
  // The station lives on when somebody goes on to another page of this site. What stands there is nobody's business.
  if (!/^\/christmas\/?$/.test(window.location.pathname)) throw new Error('This is not a game.');
  const root = document.documentElement;
  // While somebody zooms, the inner size shrinks on an iPad. The boxes of the page keep theirs.
  const zoom = Math.max(1, root.clientWidth / window.innerWidth);
  const w = Math.round(window.innerWidth * zoom);
  const h = Math.round(window.innerHeight * zoom);
  const page: Twig[] = [];
  document.body.childNodes.forEach((child) => {
    const twig = copy(child);
    if (twig !== null && typeof twig !== 'string') page.push(twig);
  });
  return { w, h, ...viewOf(w, h, Math.round(-root.getBoundingClientRect().top)), html: attributes(root), body: attributes(document.body), page };
}

// ── On the TV ────────────────────────────────────────────────────

/** What the marks do. */
const MARKS = '[data-tv-card]{display:block!important}[data-tv-hide]{font-size:6rem;line-height:1.7;text-align:center}[data-tv-blank]{visibility:hidden!important}html,body,[data-tv-bare]{background:none!important}';
/** Hundreds of lights that glow for ever would keep a laptop busy with nothing else. And between two pictures a snowball glides. */
const CALM = '.xmas-glow{animation:none!important}circle{transition:cx .2s linear,cy .2s linear}svg g[transform]{transition:transform .2s linear}';

/** The empty page in the frame: our own style sheets, and nothing may be loaded from elsewhere. */
function emptyPage(): string {
  const own = window.location.origin;
  const rules = `default-src 'none'; img-src data:; font-src ${own}; style-src ${own} 'unsafe-inline'; base-uri 'none'; form-action 'none'`;
  // The TV has larger letters than a tablet: that rule stays here.
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style:not([data-tv-only])'))
    .map((el) => (el instanceof HTMLLinkElement ? `<link rel="stylesheet" href="${el.href}">` : `<style>${el.textContent ?? ''}</style>`))
    .join('');
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${rules}">${styles}<style>html{overflow:hidden!important;scroll-behavior:auto!important}::-webkit-scrollbar{display:none}${MARKS}${CALM}</style></head><body></body></html>`;
}

/** Shows the pictures of one group in a frame. */
export class Mirror {
  private doc: Document | null = null;
  private waiting: Picture | null = null;
  private elements = new Map<number, Element>();
  private before = new Map<number, Record<string, string>>();
  private seen = new Set<number>();

  constructor(private readonly frame: HTMLIFrameElement) {
    // No scripts in there: never add allow-scripts. The page around it may still build the picture.
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.addEventListener('load', this.loaded);
    frame.srcdoc = emptyPage();
  }

  private readonly loaded = () => {
    this.doc = this.frame.contentDocument;
    this.elements.clear();
    this.before.clear();
    if (!this.waiting) return;
    this.show(this.waiting);
    // The first picture can be an old one: its confetti fell long ago.
    for (const a of this.doc?.getAnimations?.() ?? []) {
      try {
        a.finish();
      } catch {
        // This one goes on for ever.
      }
    }
  };

  /** Build this picture, changing only what is new since the last one. */
  show(p: Picture): void {
    this.waiting = p;
    const doc = this.doc;
    if (!doc?.body) return;
    this.frame.style.width = `${p.w}px`;
    this.frame.style.height = `${p.h}px`;
    this.seen.clear();
    this.dress(doc.documentElement, -1, p.html);
    this.dress(doc.body, -2, p.body);
    this.fill(doc, doc.body, p.page, HTML);
    this.elements.forEach((_, n) => {
      if (this.seen.has(n)) return;
      this.elements.delete(n);
      this.before.delete(n);
    });
    const win = this.frame.contentWindow;
    if (win && Math.abs(win.scrollY - p.y) > 1) win.scrollTo(0, p.y);
  }

  close(): void {
    this.frame.removeEventListener('load', this.loaded);
    this.doc = null;
  }

  private dress(el: Element, n: number, attrs: Record<string, string>): void {
    const old = this.before.get(n) ?? {};
    for (const [name, value] of Object.entries(attrs)) {
      if (old[name] === value) continue;
      const safe = allowed(el.localName, name, value);
      try {
        if (safe === null) el.removeAttribute(name);
        else el.setAttribute(name, safe);
      } catch {
        // A name that no attribute can have: leave it out.
      }
    }
    for (const name of Object.keys(old)) if (!(name in attrs)) el.removeAttribute(name);
    this.before.set(n, attrs);
  }

  private fill(doc: Document, parent: Element, kids: readonly Twig[], space: string): void {
    // First take away what is gone. What stays is then in its place already and
    // is not moved: moving an element starts its animation again.
    const wanted = new Set<Node>();
    for (const kid of kids) if (typeof kid !== 'string') wanted.add(this.elements.get(kid[0])!);
    let at = parent.firstChild;
    while (at) {
      const next = at.nextSibling;
      if (at.nodeType === Node.ELEMENT_NODE && !wanted.has(at)) parent.removeChild(at);
      at = next;
    }
    at = parent.firstChild;
    for (const kid of kids) {
      if (typeof kid === 'string') {
        if (at?.nodeType === Node.TEXT_NODE) {
          if ((at as Text).data !== kid) (at as Text).data = kid;
          at = at.nextSibling;
        } else parent.insertBefore(doc.createTextNode(kid), at);
        continue;
      }
      const [n, tag, attrs, inside] = kid;
      if (!TAGS.has(tag)) continue;
      while (at?.nodeType === Node.TEXT_NODE) {
        const next: ChildNode | null = at.nextSibling;
        parent.removeChild(at);
        at = next;
      }
      const own = tag === 'svg' ? SVG : space;
      let el = this.elements.get(n);
      if (!el || el.localName !== tag) {
        el = doc.createElementNS(own, tag);
        this.elements.set(n, el);
        this.before.delete(n);
      }
      this.seen.add(n);
      if (el === at) at = at.nextSibling;
      else parent.insertBefore(el, at);
      this.dress(el, n, attrs);
      this.fill(doc, el, inside, own);
    }
    while (at) {
      const next = at.nextSibling;
      parent.removeChild(at);
      at = next;
    }
  }
}

/** Where the frame belongs, so that the part worth looking at fills the tile. The rest is cut off: it may give the answer away. */
export function fit(p: Pick<Picture, 'view' | 'w' | 'h'>, width: number, height: number): { transform: string; clipPath: string } {
  const [x, y, w, h] = p.view;
  const scale = Math.min(width / w, height / h);
  const left = (width - w * scale) / 2 - x * scale;
  const top = (height - h * scale) / 2 - y * scale;
  return {
    transform: `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) scale(${scale.toFixed(4)})`,
    clipPath: `inset(${y}px ${p.w - x - w}px ${p.h - y - h}px ${x}px)`,
  };
}
