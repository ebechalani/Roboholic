import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { TAGS, allowed, isPicture } from '@/components/christmas/tv/guard';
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
    // A canvas becomes a photo, and a style sheet is not part of the picture.
    expect(ours.filter((t) => !TAGS.has(t) && t !== 'canvas' && t !== 'style')).toEqual([]);
  });

  it('no script, no address, no strobe', () => {
    for (const bad of ['script', 'style', 'iframe', 'object', 'animate', 'set', 'foreignObject', 'image', 'video', 'link', 'meta', 'marquee']) expect(TAGS.has(bad), bad).toBe(false);
    expect(allowed('div', 'onclick', 'x()')).toBeNull();
    expect(allowed('a', 'href', 'https://example.com')).toBeNull();
    expect(allowed('a', 'xlink:href', 'javascript:x()')).toBeNull();
    expect(allowed('use', 'href', '#flake')).toBe('#flake');
    expect(allowed('img', 'src', '/\\example.com/x.png')).toBeNull();
    expect(allowed('img', 'src', 'data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(allowed('img', 'src', 'data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(allowed('div', 'style', 'width: 5px; background: url(//x); animation: a 0.1s infinite; animation-duration: 0.1s; color: red')).toBe('width: 5px; color: red');
    expect(allowed('span', 'style', 'left: 5%; animation-delay: -3s; animation-duration: 14s')).toBe('left: 5%; animation-delay: -3s; animation-duration: 14s');
  });

  it('a picture that would break the TV is refused', () => {
    const picture = (page: unknown) => ({ w: 800, h: 600, y: 0, view: [0, 0, 800, 600], html: {}, body: { class: 'x' }, page });
    const deep = (n: number): unknown => (n === 0 ? 'end' : [n, 'div', {}, [deep(n - 1)]]);
    expect(isPicture(picture([[1, 'div', {}, ['Hello', [2, 'p', { class: 'a' }, []]]]]))).toBe(true);
    expect(isPicture(picture([deep(30)]))).toBe(true);
    expect(isPicture(picture([deep(3000)]))).toBe(false);
    expect(isPicture(picture(Array.from({ length: 7000 }, (_, i) => [i, 'p', {}, []])))).toBe(false);
    expect(isPicture(picture([[1, 'p', {}, []], [1, 'p', {}, []]]))).toBe(false);
    expect(isPicture(picture([[1, 'p', { style: 5 }, []]]))).toBe(false);
    for (const bad of [null, 5, 'x', [], {}, { ...picture([]), w: -1 }, { ...picture([]), view: [0, 0, 1] }]) expect(isPicture(bad)).toBe(false);
  });
});
