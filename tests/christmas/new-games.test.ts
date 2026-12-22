import { describe, expect, it } from 'vitest';
import { ACT_LEVELS, actDeck, cardAt, otherCard, type ActLevel } from '@/lib/christmas/act';
import { BALL, CANNON_FIELD, CANNON_LEVELS, shoot } from '@/lib/christmas/cannon';
import { FLAKE_R, FLAKE_TURNS, strokePath, surpriseFlake } from '@/lib/christmas/flake';
import { MAZE_LEVELS, follow, makeMaze, neighbour, route, type MazeLevel } from '@/lib/christmas/maze';
import { PAPER_GAMES } from '@/lib/christmas/paper';
import { RUDE, WORD_LEVELS, boxWidth, countWord, makeCountSheet, makeSudoku, makeWordSearch, solveSudoku, type WordLevel } from '@/lib/christmas/puzzles';
import { MERCY, RACE_LENGTH, SLIP, newRace, passTime, tap } from '@/lib/christmas/race';
import { seededRng } from '@/lib/christmas/rng';
import { isSnap, nextTurn, snapPictures } from '@/lib/christmas/snap';
import { TOWER_W, drop, newTower, slideX, towerHeight, type TowerLevel } from '@/lib/christmas/tower';

describe('Santa’s Maze', () => {
  it.each(Object.keys(MAZE_LEVELS) as MazeLevel[])('%s: every square can be reached and no walk goes in circles', (level) => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = makeMaze(level, seededRng(seed));
      const size = m.cols * m.rows;
      // A tree: one opening fewer than squares, and all of them connected.
      expect([...m.right, ...m.below].filter(Boolean)).toHaveLength(size - 1);
      for (let c = 0; c < size; c++) expect(route(m, m.start, c).length).toBeGreaterThan(0);
      expect(new Set(m.gifts).size).toBe(MAZE_LEVELS[level].gifts);
      expect(m.gifts).not.toContain(m.start);
      expect(m.gifts).not.toContain(m.home);
    }
  });

  it('a finger never walks through a wall', () => {
    const m = makeMaze('middle', seededRng(4));
    for (let from = 0; from < m.cols * m.rows; from++) {
      for (let to = 0; to < m.cols * m.rows; to++) {
        let here = from;
        for (const next of follow(m, from, to)) {
          expect((['up', 'down', 'left', 'right'] as const).map((d) => neighbour(m, here, d))).toContain(next);
          here = next;
        }
      }
    }
  });
});

describe('Reindeer Race', () => {
  it('runs on GO, slips on STOP, and forgives a late finger', () => {
    const rng = seededRng(1);
    let s = newRace(2, rng);
    for (let i = 0; i < 6; i++) s = tap(s, 0).state;
    expect(s.places).toEqual([6, 0]);
    while (s.go) s = passTime(s, 0.1, rng);
    expect(tap(s, 0).result).toBe('nothing');
    s = { ...s, since: MERCY + 0.01 };
    const slip = tap(s, 0);
    expect(slip.result).toBe('slip');
    expect(slip.state.places[0]).toBe(6 - SLIP);
    expect(tap(s, 1).state.places[1]).toBe(0);
  });

  it.each([
    ['children of four, who notice the light after a second', 3, 4.5, 0.8, 1.3, 70],
    ['older ones', 5, 7, 0.6, 1.2, 35],
    ['children who never stop tapping', 3, 5, 99, 99, 120],
  ])('comes to an end for %s', (_, slow, fast, soonest, latest, usual) => {
    const lengths: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const rng = seededRng(seed);
      const pace = [0, 1].map(() => slow + rng() * (fast - slow));
      const due = [0, 0];
      let late = soonest;
      let s = newRace(2, rng);
      let time = 0;
      while (s.winner === null && time < 600) {
        const was = s.go;
        s = passTime(s, 0.05, rng);
        if (s.go !== was) late = soonest + rng() * (latest - soonest);
        time += 0.05;
        // They tap in the rhythm of GO until they notice that it says STOP.
        pace.forEach((p, i) => {
          if (time < due[i] || (!s.go && s.since > late)) return;
          due[i] = time + 1 / p;
          s = tap(s, i).state;
        });
      }
      lengths.push(time);
    }
    lengths.sort((a, b) => a - b);
    expect(lengths[30]).toBeLessThan(usual);
    expect(lengths[59]).toBeLessThan(usual * 2.5);
  });

  it('ends when the first one is home', () => {
    let s = newRace(3, seededRng(1));
    for (let i = 0; i < RACE_LENGTH; i++) s = tap(s, 2).state;
    expect(s.winner).toBe(2);
    expect(tap(s, 0)).toEqual({ state: s, result: 'nothing' });
  });
});

describe('Santa Snap', () => {
  it('has a pair often enough, but not always', () => {
    const rng = seededRng(9);
    const pictures = snapPictures(rng);
    let since = 0;
    let pairs = 0;
    for (let i = 0; i < 2000; i++) {
      const t = nextTurn(pictures, since, rng);
      since = isSnap(t) ? 0 : since + 1;
      if (since === 0) pairs++;
      expect(since).toBeLessThanOrEqual(5);
    }
    expect(pairs / 2000).toBeGreaterThan(0.25);
    expect(pairs / 2000).toBeLessThan(0.45);
  });
});

describe('Present Tower', () => {
  it.each(['calm', 'quick'] as TowerLevel[])('%s: the present passes over the tower and stays in the field', (level) => {
    for (const s of [newTower(level), drop(level, newTower(level), 60)]) {
      const xs = Array.from({ length: 1200 }, (_, i) => slideX(level, s, i / 100));
      const top = s.boxes[s.boxes.length - 1];
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs) + top.w).toBeLessThanOrEqual(TOWER_W);
      expect(Math.min(...xs.map((x) => Math.abs(x - top.x)))).toBeLessThan(5);
    }
  });

  it('cuts what hangs over, and ends when nothing is left', () => {
    const s = newTower('quick'); // one present from 120 to 280
    const right = drop('quick', s, 150);
    expect(right.boxes[1]).toEqual({ x: 150, w: 130 });
    expect(right.cut).toEqual({ x: 280, w: 30 });
    const left = drop('quick', s, 90);
    expect(left.boxes[1]).toEqual({ x: 120, w: 130 });
    expect(left.cut).toEqual({ x: 90, w: 30 });
    expect(drop('quick', right, 0)).toMatchObject({ over: true, cut: { x: 0, w: 130 } });
  });

  it('is over after a miss', () => {
    const thin = { boxes: [{ x: 200, w: 20 }], over: false, streak: 0, cut: null };
    const s = drop('quick', thin, 240);
    expect(s.over).toBe(true);
    expect(towerHeight(s)).toBe(0);
  });

  it('three exact drops in a row make it wider again, but never wider than at the start', () => {
    let s = drop('quick', newTower('quick'), 170);
    const thin = s.boxes[1].w;
    for (let i = 0; i < 3; i++) s = drop('quick', s, s.boxes[s.boxes.length - 1].x);
    expect(s.boxes[4].w).toBe(thin + 24);
    for (let i = 0; i < 30; i++) s = drop('quick', s, s.boxes[s.boxes.length - 1].x);
    expect(Math.max(...s.boxes.map((b) => b.w))).toBe(160);
  });
});

describe('Snowball Cannon', () => {
  it.each(CANNON_LEVELS.map((l, i) => [i + 1, l.title, l] as const))('level %i, %s: every piece of coal can be hit with several aims', (_n, _t, level) => {
    const ways = level.coal.map(() => 0);
    // Alone in the field too: the other pieces may still stand or be gone.
    for (let angle = 5; angle <= 85; angle += 2) {
      for (let power = 20; power <= 100; power += 2) {
        const { hit, path } = shoot(level, angle, power);
        if (hit !== null) ways[hit]++;
        expect(path[path.length - 1].y).toBeLessThanOrEqual(CANNON_FIELD.ground + BALL);
      }
    }
    for (const w of ways) expect(w).toBeGreaterThan(12);
    expect(level.shots).toBeGreaterThanOrEqual(level.coal.length + 3);
  });

  it('the wall really is in the way of a flat shot', () => {
    for (let power = 20; power <= 100; power += 2) expect(shoot(CANNON_LEVELS[2], 15, power).hit).toBeNull();
  });
});

describe('Act It or Draw It', () => {
  it.each([2, 3, 4])('%i teams: every team acts and draws, and no card comes twice', (teams) => {
    const deck = actDeck('little', seededRng(3));
    const places = Array.from({ length: teams * 3 }, (_, turn) => cardAt(turn, teams, deck.length));
    expect(new Set(places).size).toBe(places.length);
    for (let team = 0; team < teams; team++) {
      const how = places.filter((_, turn) => turn % teams === team).map((p) => deck[p].how);
      expect(new Set(how).size).toBe(2);
    }
  });

  it('another card is of the same kind, and all of them come before one comes again', () => {
    let deck = actDeck('big', seededRng(4));
    const all = [...deck];
    const seen = [deck[3].word];
    for (let i = 0; i < 9; i++) {
      deck = otherCard(deck, 3);
      expect(deck[3].how).toBe(all[3].how);
      seen.push(deck[3].word);
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(deck.slice(0, 3)).toEqual(all.slice(0, 3));
    expect(new Set(deck.map((c) => c.word))).toEqual(new Set(all.map((c) => c.word)));
  });

  it.each(Object.keys(ACT_LEVELS) as ActLevel[])('%s: enough different cards for four teams and three rounds', (level) => {
    const deck = actDeck(level, seededRng(2));
    expect(deck.length).toBeGreaterThanOrEqual(12);
    expect(new Set(deck.map((c) => c.word)).size).toBe(deck.length);
    deck.forEach((c, i) => expect(c.how).toBe(i % 2 === 0 ? 'act' : 'draw'));
    if (level === 'little') for (const c of deck) expect(c.emoji).toBeTruthy();
  });
});

describe('Snowflake Maker', () => {
  it('repeats a stroke twelve times and surprises stay on the paper', () => {
    expect(new Set(FLAKE_TURNS).size).toBe(12);
    expect(strokePath([[1, 2]])).toBe('M1.0 2.0 h0.1');
    for (let seed = 1; seed <= 100; seed++) {
      const flake = surpriseFlake(seededRng(seed), ['a', 'b']);
      expect(flake.length).toBeGreaterThan(2);
      for (const s of flake) for (const [x, y] of s.points) expect(Math.hypot(x, y)).toBeLessThan(FLAKE_R);
    }
  });
});

describe('puzzles to print', () => {
  it('no hidden word holds a rude one', () => {
    // Otherwise no grid would ever be good enough, and the page would hang.
    for (const { words } of Object.values(WORD_LEVELS)) {
      for (const w of words) for (const r of RUDE) expect(w.includes(r) || [...w].reverse().join('').includes(r), `${r} in ${w}`).toBe(false);
    }
  });

  it.each(Object.keys(WORD_LEVELS) as WordLevel[])('word search %s: every word is there exactly once, and no rude one', (level) => {
    for (let seed = 1; seed <= 200; seed++) {
      const { size, words, letters } = makeWordSearch(level, seededRng(seed));
      expect(RUDE.filter((r) => countWord(letters, size, r) > 0), `seed ${seed}`).toEqual([]);
      for (const word of words) {
        const found = countWord(letters, size, word);
        expect(Array.from(word).length).toBeLessThanOrEqual(size);
        expect(found, `${word}, seed ${seed}`).toBe(1);
      }
    }
  });

  it.each([4, 6] as const)('picture sudoku %i × %i: one solution, and it is the answer', (size) => {
    for (let seed = 1; seed <= 15; seed++) {
      const s = makeSudoku(size, seededRng(seed));
      expect(solveSudoku(s.given, size, 5)).toEqual([s.answer]);
      expect(s.given.filter((g) => g === null).length).toBeGreaterThanOrEqual(size === 4 ? 8 : 16);
      expect(new Set(s.pictures.map((p) => p.id)).size).toBe(size);
      const bw = boxWidth(size);
      for (let k = 0; k < size; k++) {
        const row = s.answer.filter((_, i) => Math.floor(i / size) === k);
        const col = s.answer.filter((_, i) => i % size === k);
        const box = s.answer.filter((_, i) => Math.floor((i % size) / bw) + 2 * Math.floor(Math.floor(i / size) / 2) === k);
        for (const part of [row, col, box]) expect(new Set(part).size).toBe(size);
      }
    }
  });

  it.each([5, 10] as const)('counting up to %i: the scene holds what the answers say', (most) => {
    for (let seed = 1; seed <= 50; seed++) {
      const { scene, counts } = makeCountSheet(most, seededRng(seed));
      expect(counts).toHaveLength(4);
      expect(new Set(counts.map((c) => c.n)).size).toBe(4);
      for (const c of counts) {
        expect(c.n).toBeLessThanOrEqual(most);
        expect(scene.filter((p) => p.id === c.picture.id)).toHaveLength(c.n);
      }
      expect(scene).toHaveLength(counts.reduce((n, c) => n + c.n, 0));
    }
  });

  it('has ten complete paper games', () => {
    expect(new Set(PAPER_GAMES.map((g) => g.title)).size).toBe(10);
    for (const g of PAPER_GAMES) expect(g.steps.length, g.title).toBeGreaterThanOrEqual(3);
  });
});
