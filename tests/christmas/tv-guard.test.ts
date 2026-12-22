import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DASHES, TAGS, allowed, isPicture } from '@/components/christmas/tv/guard';
import { pack, unpack } from '@/components/christmas/tv/line';
import { FLAKE_TURNS } from '@/lib/christmas/flake';
import { MAZE_LEVELS } from '@/lib/christmas/maze';
import { PICTURES } from '@/lib/christmas/pictures';
import { LEVELS } from '@/lib/christmas/reindeer';
import { cleanNews, cleanShow } from '@/lib/christmas/tv';

const DIR = 'src/components/christmas/';
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => ({ f, tree: ts.createSourceFile(f, readFileSync(DIR + f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));

function each(node: ts.Node, look: (n: ts.Node) => void): void {
  // `phase === 'over'` says nothing.
  if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind)) return;
  look(node);
  node.forEachChild((n) => each(n, look));
}

/** The text pieces of every sentence that the games send to the TV. */
function sentences(): string[] {
  const all: string[] = [];
  for (const { tree } of files) {
    each(tree, (call) => {
      if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return;
      const name = call.expression.text;
      const args = /^(useStatus|setStatus)$/.test(name) ? call.arguments.slice(0, 1) : /^(useAward|award|useSteps)$/.test(name) ? call.arguments.slice(-1) : [];
      for (const arg of args) each(arg, (n) => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && all.push(n.text));
    });
  }
  return all.filter((t) => /[a-z]/i.test(t));
}

const show = (line: string) => cleanShow({ line }).line;

describe('Words on the TV', () => {
  it('every sentence of the games is allowed', () => {
    const all = sentences();
    expect(all.length).toBeGreaterThan(50);
    for (const t of all) expect(show(t), t).toBe(t.trim());
  });

  it('and so are the names in them', () => {
    const songs = Array.from(readFileSync(`${DIR}CandyPiano.tsx`, 'utf8').matchAll(/title: '([^']+)'/g), (m) => m[1]);
    expect(songs.length).toBeGreaterThan(1);
    const names = [...songs, ...LEVELS.map((l) => l.title), ...PICTURES.map((p) => p.word), ...Object.values(MAZE_LEVELS).map((l) => l.label)];
    for (const n of names) expect(show(n), n).toBe(n);
  });

  it('nothing else gets through', () => {
    for (const bad of ['You are stupid', 'Call me 70 123 456', 'www.example.com', 'Marie finished first', 'يا هلا', '🖕', '<b>maze</b>', 'maze & race']) {
      expect(show(bad), bad).toBe('');
      expect(cleanNews({ n: 1, text: bad, stars: 3 }), bad).toBeNull();
    }
    expect(cleanNews({ n: 5, text: 'finished the big maze in 10:42', stars: 3 })).toEqual({ n: 5, text: 'finished the big maze in 10:42', stars: 3 });
  });
});

describe('Pictures from a tablet', () => {
  it('every tag of the games can be built', () => {
    const used = new Set<string>();
    for (const { tree } of files) each(tree, (n) => (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && used.add(n.tagName.getText()));
    const ours = Array.from(used).filter((t) => /^[a-z]/.test(t));
    expect(ours.length).toBeGreaterThan(20);
    // A canvas becomes a photo, a form a plain box, and a style sheet is not part of the picture.
    expect(ours.filter((t) => !TAGS.has(t) && t !== 'canvas' && t !== 'style' && t !== 'form')).toEqual([]);
  });

  it('the dashed lines of the games stay dashed, and nothing else is', () => {
    const ours = files.flatMap(({ tree }) => Array.from(tree.text.matchAll(/strokeDasharray=(\S+ [^"]*"|\S+)/g), (m) => m[1]));
    expect(ours.length).toBeGreaterThan(2);
    for (const d of ours) expect(DASHES.has(d.replace(/"/g, '')), d).toBe(true);
    // They have what the TV wants to know, and nothing that could change it.
    for (const { tree } of files)
      each(tree, (n) => {
        if (!ts.isJsxOpeningElement(n) && !ts.isJsxSelfClosingElement(n)) return;
        const names = n.attributes.properties.map((a) => (ts.isJsxAttribute(a) ? a.name.getText() : '...'));
        if (names.includes('strokeDasharray')) expect(names.filter((name) => /^(id|className|style|\.\.\.)$/.test(name))).toEqual([]);
      });
    const drawn = (tag: string, attrs: Record<string, string>) => isPicture({ w: 800, h: 600, y: 0, view: [0, 0, 800, 600], html: {}, body: {}, page: [[1, 'svg', {}, [[2, tag, { 'stroke-dasharray': '9 8', ...attrs }, []]]]] });
    expect(drawn('path', { d: 'M8 30 V-10 A14 14 0 0 0 -20 -10 V-4' })).toBe(true);
    expect(drawn('polyline', { points: '12.5,400.0 1000.0,480.0' })).toBe(true);
    expect(drawn('ellipse', { rx: '27', ry: '32' })).toBe(true);
    // A million dashes, and dashes for everything inside.
    for (const d of ['M0 0H99999', 'M0 0H1e6', 'M0 0H-20000.5']) expect(drawn('path', { d }), d).toBe(false);
    expect(drawn('g', {})).toBe(false);
    for (const [name, value] of [['rx', '9999in'], ['rx', '50%'], ['ry', '1e9'], ['style', 'rx:2300000px'], ['class', 'x'], ['id', 'a']]) expect(drawn('ellipse', { rx: '27', ry: '32', [name]: value }), value).toBe(false);
    const canes = (n: number) => isPicture({ w: 800, h: 600, y: 0, view: [0, 0, 800, 600], html: {}, body: {}, page: Array.from({ length: n }, (_, i) => [i, 'path', { 'stroke-dasharray': '9 11', d: 'M8 30 V-10 A14 14 0 0 0 -20 -10 V-4' }, []]) });
    const { MOST = 0 } = readFileSync(`${DIR}TreeDecorator.tsx`, 'utf8').match(/const MOST = (?<MOST>\d+);/)?.groups ?? {};
    expect(Number(MOST)).toBeGreaterThan(100);
    expect(canes(Number(MOST))).toBe(true);
    expect(canes(400)).toBe(false);
    for (const d of ['.0002', '1 1', '9 8 0 0']) expect(allowed('path', 'stroke-dasharray', d), d).toBeNull();
    expect(allowed('path', 'style', 'fill:none;stroke-dasharray:.0002')).toBe('fill:none');
    expect(allowed('path', 'pathLength', '1000000')).toBeNull();
  });

  it('no script, no address, no strobe', () => {
    for (const bad of ['script', 'style', 'form', 'iframe', 'object', 'animate', 'set', 'foreignObject', 'image', 'video', 'link', 'meta', 'marquee', 'pattern', 'mask', 'clipPath', 'filter', 'symbol']) expect(TAGS.has(bad), bad).toBe(false);
    expect(allowed('div', 'onclick', 'x()')).toBeNull();
    // Names that would hide what a page or a form has of its own.
    for (const name of ['name', 'NAME', 'form']) expect(allowed('img', name, 'nextSibling'), name).toBeNull();
    expect(allowed('circle', 'filter', 'blur(20px)')).toBeNull();
    expect(allowed('a', 'href', 'https://example.com')).toBeNull();
    expect(allowed('a', 'xlink:href', 'javascript:x()')).toBeNull();
    expect(allowed('use', 'href', '#flake')).toBe('#flake');
    expect(allowed('img', 'src', '/\\example.com/x.png')).toBeNull();
    expect(allowed('img', 'src', 'data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(allowed('img', 'src', 'data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(allowed('div', 'style', 'width: 5px; background: url(//x); animation: a 0.1s infinite; animation-duration: 0.1s; color: red')).toBe('width: 5px; color: red');
    expect(allowed('div', 'style', 'filter: blur(90px); background-image: image-set("a.png" 1x); height: 1px')).toBe(' height: 1px');
    expect(allowed('p', 'style', `text-shadow: 0 0 200px red; box-shadow: ${Array(300).fill('inset 0 0 200px red').join(', ')}; color: red`)).toBe(' color: red');
    // The pairs that a team has found, in Elf Memory.
    expect(allowed('div', 'style', 'box-shadow: rgb(215, 38, 61) 0px 0px 0px 6px inset;')).toBe('box-shadow: rgb(215, 38, 61) 0px 0px 0px 6px inset;');
    expect(allowed('rect', 'fill', 'url(#a)')).toBeNull();
    expect(allowed('rect', 'fill', '\\75rl(data:image/svg+xml,x)')).toBeNull();
    // Older iPads write a gradient like this.
    expect(allowed('div', 'style', 'background-image: linear-gradient(red, white)')).toBe('background-image: linear-gradient(red, white)');
    expect(allowed('span', 'style', 'left: 5%; animation-delay: -3s; animation-duration: 14s')).toBe('left: 5%; animation-delay: -3s; animation-duration: 14s');
  });

  it('a few soft and moving things, as in our games, but not thousands', () => {
    const many = (n: number, attrs: Record<string, string>) => isPicture({ w: 800, h: 600, y: 0, view: [0, 0, 800, 600], html: {}, body: {}, page: Array.from({ length: n }, (_, i) => [i, 'div', attrs, []]) });
    for (const [ours, attrs] of [
      [25, { class: 'flex text-2xl opacity-30 grayscale' }],
      [150, { class: 'rounded-2xl bg-xmas-cream shadow-md' }],
      [200, { class: 'transition-transform duration-200' }],
      [200, { class: 'xmas-confetti absolute', style: 'animation-delay: 0.3s; animation-duration: 3s' }],
    ] as const) {
      expect(many(ours, attrs), attrs.class).toBe(true);
      expect(many(3000, attrs), attrs.class).toBe(false);
    }
    expect(many(3000, { style: 'transition: all 999s linear' })).toBe(false);
    // The colours of the site and the lights that stand still on a TV cost nothing.
    expect(many(3000, { class: 'xmas-glow bg-xmas-cream text-xmas-ink' })).toBe(true);
    for (const style of ['column-count: 100000', 'columns: 9', '-webkit-mask-image: linear-gradient(red, transparent)', 'width: 5px !important']) expect(allowed('div', 'style', style), style).toBe('');
    expect(allowed('div', 'style', 'grid-template-columns: repeat(8, 1fr)')).toBe('grid-template-columns: repeat(8, 1fr)');
  });

  const picture = (page: unknown) => ({ w: 800, h: 600, y: 0, view: [0, 0, 800, 600], html: {}, body: { class: 'x' }, page });

  it('a snowflake with many long lines reaches the TV', async () => {
    /** The page as SnowflakeMaker draws it: every line once, and eleven copies. */
    const flake = (lines: number, points: number) => {
      let n = 1;
      const d = `M${Array.from({ length: points }, (_, i) => `${(i * 7.3) % 300} ${(i * 3.1) % 300}`).join('L')}`;
      return picture([
        [
          n++,
          'svg',
          {},
          Array.from({ length: lines }, (_, i) => [
            n++,
            'g',
            { stroke: '#FFFFFF', 'stroke-width': '4' },
            [[n++, 'path', { id: `:r${i}:`, d }, []], ...FLAKE_TURNS.slice(1).map((transform) => [n++, 'use', { href: `#:r${i}:`, transform }, []])],
          ]),
        ],
      ]);
    };
    for (const p of [flake(100, 200), flake(900, 1)]) {
      expect(isPicture(p)).toBe(true);
      expect(isPicture(JSON.parse(await unpack(await pack(JSON.stringify(p)))))).toBe(true);
    }
  });

  it('copies of copies are refused: with ten of them one in the other, the TV would draw for hours', () => {
    const line = (id: string) => [`${id}`.length + 100, 'path', { id, d: 'M0 0L9 9' }, []];
    const copy = (n: number, href: string) => [n, 'use', { href }, []];
    expect(isPicture(picture([line('a'), copy(1, '#a')]))).toBe(true);
    // Something with a copy in it, something that nobody knows, and a name that means two things.
    expect(isPicture(picture([line('a'), [2, 'g', { id: 'bb' }, [copy(1, '#a')]], copy(3, '#bb')]))).toBe(false);
    expect(isPicture(picture([copy(1, '#a'), line('a')]))).toBe(false);
    expect(isPicture(picture([[2, 'g', { id: 'a' }, [[3, 'path', {}, []]]], line('a'), copy(1, '#a')]))).toBe(false);
    expect(isPicture(picture([[2, 'g', { id: 'a' }, []], line('%61'), copy(1, '#%61')]))).toBe(false);
    expect(isPicture(picture([[2, 'use', { 'xlink:href': '#a' }, []]]))).toBe(false);
    // One endless line, copied thousands of times.
    const long = [1, 'path', { id: 'x', d: 'M0 0'.repeat(50_000) }, []];
    expect(isPicture(picture([long, ...Array.from({ length: 500 }, (_, i) => copy(i + 2, '#x'))]))).toBe(false);
  });

  it('a picture that would break the TV is refused', () => {
    const deep = (n: number): unknown => (n === 0 ? 'end' : [n, 'div', {}, [deep(n - 1)]]);
    expect(isPicture(picture([[1, 'div', {}, ['Hello', [2, 'p', { class: 'a' }, []]]]]))).toBe(true);
    expect(isPicture(picture([deep(30)]))).toBe(true);
    expect(isPicture(picture([deep(3000)]))).toBe(false);
    expect(isPicture(picture(Array.from({ length: 13_000 }, (_, i) => [i, 'p', {}, []])))).toBe(false);
    expect(isPicture(picture([[1, 'p', {}, Array.from({ length: 13_000 }, () => 'a')]]))).toBe(false);
    expect(isPicture(picture([[1, 'p', Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`data-${i}`, ''])), []]]))).toBe(false);
    expect(isPicture(picture([[1, 'p', {}, []], [1, 'p', {}, []]]))).toBe(false);
    expect(isPicture(picture([[1, 'p', { style: 5 }, []]]))).toBe(false);
    for (const bad of [null, 5, 'x', [], {}, { ...picture([]), w: -1 }, { ...picture([]), view: [0, 0, 1] }]) expect(isPicture(bad)).toBe(false);
  });
});
