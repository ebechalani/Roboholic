import { createHash, randomBytes, randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
  BOARD_HOURS,
  BUDGET,
  CALL_AGAIN,
  CODE_LENGTH,
  EMPTY_SEAT,
  MOST_PIC,
  MOST_SAID,
  MOST_STARS,
  ONE_BOARD,
  STOP_CALLS,
  STOP_PICTURES,
  byHand,
  cleanBest,
  cleanNews,
  cleanShow,
  groupById,
  isCode,
  readSeat,
  restBetween,
  starsOf,
  type Crowd,
  type GroupId,
  type Seat,
} from '@/lib/christmas/tv';
import { CHALLENGE_DOC, LEAD_IN, prizes, readChallenge, readLevel, readRanks, versusOf, type Challenge } from '@/lib/christmas/challenge';
import type { GameId } from '@/lib/christmas/games';

// ════════════════════════════════════════════════════════════════
//  The live TV of the Christmas camp: the only door to its data.
//  Public, like the games: camp children have no accounts. A number from the
//  TV opens one board for one day, and nothing but colours, stars and game
//  results can be stored: no names, and only the words of our own games.
//  (Pictures and calls are locked, so this file cannot look into them. The TV
//  does it: see guard.ts.)
//
//  programs/christmas-tv/boards/{id}/groups/{colour}   what the TV shows
//  programs/christmas-tv/boards/{id}/groups/challenge  the game that all
//      groups play against each other now, and who has won it
//  programs/christmas-tv/boards/{id}/links/{tv-colour} how a TV and a tablet
//      find each other; locked with the key of the board (IP addresses)
//  christmasCodes/{code}   which board a code opens, and its keys. No rule
//      names this collection, so no browser can read it.
//
//  Everything under programs/ is readable by everybody (firestore.rules), so
//  the TV listens to it directly.
// ════════════════════════════════════════════════════════════════

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function connect(): Firestore {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) throw new Error('admin-config-missing');
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  }
  return getFirestore();
}

type Body = Record<string, unknown>;

interface Board {
  board: string;
  /** Locks the notes in links/. Everybody who knows the code gets it. */
  lineKey: string;
  /** Hash of the key of the TV that opened the board. */
  lock: string;
  closes: number;
}

const HOUR = 3_600_000;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const secret = (bytes: number) => randomBytes(bytes).toString('base64url');
const text = (v: unknown, most: number) => (typeof v === 'string' && v.length <= most ? v : '');
/** Something that a tablet or a TV has locked: only the letters of base64. */
const locked = (v: unknown, most: number) => (/^[A-Za-z0-9+/=]*$/.test(text(v, most)) ? text(v, most) : '');
const no = (error: string, status: number, more: object = {}) => NextResponse.json({ error, ...more }, { status });

const boardRef = (db: Firestore, id: string) => db.collection('programs').doc('christmas-tv').collection('boards').doc(id);
const codeRef = (db: Firestore, code: string) => db.collection('christmasCodes').doc(code);

// ── Brakes ───────────────────────────────────────────────────────
// They live in the memory of one server: enough against a browser that went
// wild and against guessing codes, and they cost nothing.

const counts = new Map<string, { n: number; until: number }>();
function tooMany(what: string, most: number, ms = 60_000, n = 1): boolean {
  const now = Date.now();
  if (counts.size > 5000) counts.clear();
  let c = counts.get(what);
  if (!c || c.until < now) counts.set(what, (c = { n: 0, until: now + ms }));
  c.n += n;
  return c.n > most;
}

/** Whether it was too many already, without counting. */
function full(what: string, most: number): boolean {
  const c = counts.get(what);
  return c !== undefined && c.until > Date.now() && c.n >= most;
}

// What the TV used today of its part of the free plan (BUDGET).
type Cost = keyof typeof BUDGET;
const EVERYBODY = '';
let day = '';
const bills = new Map<string, Record<Cost, number>>();
function bill(board: string): Record<Cost, number> {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today || bills.size > 5000) bills.clear();
  day = today;
  const b = bills.get(board) ?? { writes: 0, reads: 0 };
  bills.set(board, b);
  return b;
}
/** What the database really had to do. A call that is refused before that costs nothing. */
function spend(board: string, what: Cost, n = 1): void {
  bill(EVERYBODY)[what] += n;
  if (board !== EVERYBODY) bill(board)[what] += n;
}
/** A group changed: one write, and every TV that listens reads it. */
function spendOnGroup(board: string): void {
  spend(board, 'writes');
  spend(board, 'reads', Math.max(1, tvsOn(board)));
}
/** Whether this board, or all of them together, had enough today: all of its budget, or this part of it. */
const over = (board: string, what: Cost, part = 1) => bill(EVERYBODY)[what] >= BUDGET[what] * part || (board !== EVERYBODY && bill(board)[what] >= BUDGET[what] * part * ONE_BOARD);
/** Enough for coming in, for direct lines and for stars, which always go first. */
const spent = (board: string) => over(board, 'writes') || over(board, 'reads');
/** For a person who reads it: what still works. */
const usedUp = () =>
  no(spent(EVERYBODY) ? 'The live TV is used up for today. All the games go on without it.' : 'This number is used up for today. On the TV: Finish, then Start. The new number works, and its stars begin at 0.', 429);

/** So many documents one address may ask for in a minute: five times what a camp needs in which every device has to ask. */
const MOST_DOCS = 1500;
const askedALot = (ip: string) => full(`docs ${ip}`, MOST_DOCS);
/** Documents for somebody who asked for them. */
function handOut(board: string, ip: string, docs: number): void {
  const n = Math.max(1, docs); // An empty answer costs one read too.
  spend(board, 'reads', n);
  tooMany(`docs ${ip}`, MOST_DOCS, 60_000, n);
}

/**
 * When the database does not answer (the free plan is used up, or it has a bad
 * minute), its library would try again for minutes. So nobody waits longer
 * than a few seconds, and after that the database gets a rest.
 */
let restUntil = 0;
/** So many calls in a row got no answer. A single one can have a reason of its own. */
let late = 0;
async function soon(work: Promise<NextResponse>): Promise<NextResponse> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      if (++late >= 3) restUntil = Date.now() + 30_000;
      reject(new Error('The database does not answer.'));
    }, 7000);
  });
  work.catch(() => undefined);
  try {
    const answer = await Promise.race([work, tooLate]);
    if (answer.ok) late = 0;
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One change after the other for each group. Two at the same moment (a coach
 * who taps quickly, two tablets that want the same animal) would stop each
 * other for seconds. Nobody waits long for a change that hangs.
 */
const turns = new Map<string, Promise<void>>();
async function inTurn<T>(ref: DocumentReference, work: () => Promise<T>): Promise<T> {
  const before = turns.get(ref.path);
  let done = () => {};
  const mine = new Promise<void>((go) => (done = go));
  turns.set(ref.path, mine);
  try {
    if (before) await Promise.race([before, new Promise((go) => setTimeout(go, 3000))]);
    return await work();
  } finally {
    done();
    if (turns.get(ref.path) === mine) turns.delete(ref.path);
  }
}

// ── Boards ───────────────────────────────────────────────────────

const known = new Map<string, { board: Board; until: number }>();
const REMEMBER = 3 * HOUR;
const remember = (code: string, board: Board) => known.set(code, { board, until: Date.now() + REMEMBER });

/** `sure`: ask the database. Another copy of this server may have closed the board, and this one would not know it. */
async function findBoard(db: Firestore, code: unknown, ip: string, sure = false): Promise<Board | NextResponse> {
  if (!isCode(code)) return no(`The number has ${CODE_LENGTH} digits. It is on the TV.`, 400);
  const now = Date.now();
  const memory = known.get(code);
  const inUse = memory !== undefined && memory.until > now && memory.board.closes > now;
  if (inUse && !sure) {
    memory.until = now + REMEMBER;
    return memory.board;
  }
  if (over(memory?.board.board ?? EVERYBODY, 'reads')) return usedUp();
  // Only wrong numbers count: a whole camp sits behind one address. A board that
  // is in use is remembered, so these brakes do not stop it. (A question counts
  // until the answer is there: of a thousand guesses at once none slips through.)
  const guess = (n: number) => tooMany(`wrong ${ip}`, 100, 600_000, n) || tooMany('wrong', 300, 600_000, n);
  if (!inUse && guess(1)) return no('Too many wrong numbers. Wait ten minutes.', 429);
  spend(memory?.board.board ?? EVERYBODY, 'reads');
  const board = await codeRef(db, code)
    .get()
    .then((d) => d.data() as Board | undefined)
    .finally(() => !inUse && guess(-1));
  if (!board || board.closes < now) {
    known.delete(code);
    guess(1);
    return no('No TV has this number. Look at the TV again.', 404);
  }
  remember(code, board);
  return board;
}

/** Take a board away with everything on it. */
async function erase(db: Firestore, code: string, id: string): Promise<void> {
  const ref = boardRef(db, id);
  const [groups, links] = await Promise.all([ref.collection('groups').listDocuments(), ref.collection('links').listDocuments()]);
  const all = [...groups, ...links, codeRef(db, code)];
  spend(EVERYBODY, 'reads', all.length);
  known.delete(code);
  // The code goes last: whatever stops this, the next new board finds the rest and goes on.
  for (let i = 0; i < all.length; i += 400) {
    const batch = db.batch();
    all.slice(i, i + 400).forEach((d) => batch.delete(d));
    await batch.commit();
  }
}

async function open(db: Firestore, ip: string) {
  // A camp with a TV in every room, all behind one address, and coaches who are still trying it out.
  if (spent(EVERYBODY)) return usedUp();
  if (tooMany(`open ${ip}`, 30, HOUR) || tooMany('open', 60, HOUR)) return no('Too many new boards. Wait a little.', 429);
  const now = Date.now();
  // Yesterday's boards go away now; nobody has to think of it.
  const old = await db.collection('christmasCodes').where('closes', '<', now).limit(4).get();
  for (const d of old.docs) await erase(db, d.id, (d.data() as Board).board).catch(() => undefined);

  const key = secret(18);
  const board: Board = { board: secret(12), lineKey: randomBytes(16).toString('base64'), lock: hash(key), closes: now + BOARD_HOURS * HOUR };
  for (let tries = 0; tries < 8; tries++) {
    const code = String(randomInt(10 ** (CODE_LENGTH - 1), 10 ** CODE_LENGTH));
    try {
      await codeRef(db, code).create({ ...board });
      spend(EVERYBODY, 'writes');
      remember(code, board);
      return NextResponse.json({ code, key, board: board.board, lineKey: board.lineKey, closes: board.closes, now });
    } catch {
      // This number is taken: another one.
    }
  }
  return no('That did not work. Try again.', 503);
}

/** Whether a colour belongs to somebody: a tablet plays for it, or it has stars already. */
const isTaken = (s: Seat) => (s.seat !== '' && !s.left) || starsOf(s.best, s.extra) > 0;

async function look(db: Firestore, board: Board, ip: string) {
  const groups = await boardRef(db, board.board).collection('groups').get();
  handOut(board.board, ip, groups.size);
  const taken = groups.docs.filter((d) => groupById(d.id) && isTaken(readSeat(d.data()))).map((d) => d.id);
  return NextResponse.json({ board: board.board, lineKey: board.lineKey, closes: board.closes, now: Date.now(), taken });
}

// ── Groups ───────────────────────────────────────────────────────

const groupRef = (db: Firestore, board: Board, group: GroupId) => boardRef(db, board.board).collection('groups').doc(group);

async function join(db: Firestore, board: Board, group: GroupId, body: Body) {
  if (spent(board.board)) return usedUp();
  spend(board.board, 'reads');
  const ref = groupRef(db, board, group);
  const seat = secret(6);
  const mine = text(body.key, 60);
  // After a reload the same tablet comes back with the key that it had. It keeps
  // it: should this answer get lost on the way, it can ask once more.
  const key = mine || secret(18);
  const now = Date.now();
  const before = await inTurn(ref, () =>
    db.runTransaction(async (t) => {
      const old = (await t.get(ref)).data();
      const same = mine !== '' && old?.lock === hash(mine);
      if (mine && !same) return null;
      const was = old ? readSeat(old) : EMPTY_SEAT;
      if (isTaken(was) && !same && body.force !== true) return null;
      // A new tablet goes on where the old one was: the stars belong to the group.
      const next: Seat = { ...EMPTY_SEAT, seat, best: was.best, extra: was.extra, seen: now, at: now };
      t.set(ref, { ...next, lock: hash(key), said: saidBy(old) });
      return was;
    }),
  );
  if (!before && mine) return no('This tablet is off the TV now. Another one plays, or the coach took it off.', 410);
  if (!before) return no('This group is on the TV already.', 409, { taken: true });
  spendOnGroup(board.board);
  return NextResponse.json({ board: board.board, lineKey: board.lineKey, closes: board.closes, seat, key, best: before.best, extra: before.extra, now });
}

/** How often this group wrote today: the brake that a reload does not loosen. */
const saidBy = (data: Record<string, unknown> | undefined) => (typeof data?.said === 'number' ? data.said : 0);

/** The device that speaks must be the one that plays for the group now. */
async function seatOf(board: Board, ref: DocumentReference, body: Body): Promise<(Seat & { said: number }) | NextResponse> {
  if (over(board.board, 'reads')) return no('Enough for today.', 429, { rest: HOUR });
  spend(board.board, 'reads');
  const data = (await ref.get()).data();
  if (!data?.seat) return no('The coach took this tablet off the TV.', 410, { gone: 'off' });
  if (data.lock !== hash(text(body.key, 60))) return no('Another tablet plays for this group now.', 410, { gone: 'taken' });
  // The same tablet, loaded twice in a hurry, and the first call came in last.
  if (data.seat !== body.seat) return no('Come in again.', 410, { gone: 'again' });
  return { ...readSeat(data), said: saidBy(data) };
}

/** The tablets that send pictures through the database, and when they did it last. */
const speakers = new Map<string, { board: string; at: number }>();
function crowdOn(board: string, group: GroupId): Crowd {
  const now = Date.now();
  speakers.set(`${board} ${group}`, { board, at: now });
  let here = 0;
  speakers.forEach((s, who) => {
    if (now - s.at > 700_000) speakers.delete(who);
    else if (s.board === board) here++;
  });
  return { all: speakers.size, here, tvs: tvsOn(board) };
}

async function say(db: Firestore, board: Board, group: GroupId, body: Body) {
  const ref = groupRef(db, board, group);
  const was = await seatOf(board, ref, body);
  if (was instanceof NextResponse) return was;
  const now = Date.now();
  const left = body.left === true;
  if (!left && now - was.seen < 1500) return no('Not so fast.', 429, { rest: 3000 });
  const best = cleanBest(body.best);
  for (const [game, n] of Object.entries(was.best) as [GameId, number][]) best[game] = Math.max(n, best[game] ?? 0);
  const pic = locked(body.pic, MOST_PIC);
  // `slow`: a TV waits for pictures of this tablet and cannot get them directly.
  const rest = body.slow === true ? restBetween(was.said, crowdOn(board.board, group)) : 8000;
  // New stars always get through, and there are only so many of them. Everything else has a daily limit.
  const stars = starsOf(best, 0) > starsOf(was.best, 0);
  const full = was.said >= MOST_SAID || over(board.board, 'writes', STOP_PICTURES) || over(board.board, 'reads', STOP_PICTURES);
  if (full && !stars && !(left && !spent(board.board))) return no('Enough for today.', 429, { rest: 600_000 });
  spendOnGroup(board.board);
  await ref.update({ ...cleanShow(body), best, news: cleanNews(body.news) ?? was.news, ...(pic ? { pic } : {}), seen: now, at: now, said: was.said + 1, left });
  return NextResponse.json({ ok: true, extra: was.extra, rest });
}

// ── The direct line ──────────────────────────────────────────────

/** So many new TVs in ten minutes, from one address. Each of them wants a line to every tablet, and after a reload a TV is a new one. */
const MOST_TVS = 24;
/** So often in ten minutes one TV may call one tablet. When no line opens, it calls about six times. */
const MOST_CALLS = 30;
/** The TVs of every board, and when each of them called last. One that reaches its tablets directly is quiet. */
const tvs = new Map<string, Map<string, number>>();
/** How many there are now that cannot reach a tablet: those call again and again. */
const tvsOn = (board: string) => Array.from(tvs.get(board)?.values() ?? []).filter((at) => Date.now() - at < CALL_AGAIN * 1.5).length;

async function link(db: Firestore, board: Board, group: GroupId, body: Body, ip: string) {
  // `slow`: this TV cannot be reached directly. The tablet then also sends a picture now and then through the database.
  const viewer = text(body.viewer, 24);
  const seat = text(body.seat, 24);
  if (!/^[\w-]{4,24}$/.test(viewer) || !/^[\w-]{4,24}$/.test(seat)) return no('Bad request', 400);
  if (spent(board.board)) return no('Enough for today.', 429);
  if (!body.answer && (over(board.board, 'writes', STOP_CALLS) || over(board.board, 'reads', STOP_CALLS))) return no('Enough for today.', 429);
  if (tvs.size > 200) tvs.clear();
  const here = tvs.get(board.board) ?? new Map<string, number>();
  // One that got in stays in, however many come after it. (The brakes count each address for itself: a stranger with the number uses up his own.)
  if (!here.has(viewer) && tooMany(`tvs ${board.board} ${ip}`, MOST_TVS, 600_000)) return no('This board is on many TVs already.', 429);
  tvs.set(board.board, here);
  const n = typeof body.n === 'number' && Number.isFinite(body.n) ? body.n : 0;
  const ref = boardRef(db, board.board).collection('links').doc(`${viewer}-${group}`);
  const call = locked(body.call, 12_000);
  const answer = locked(body.answer, 12_000);
  if (answer) {
    if (!here.has(viewer)) here.set(viewer, Date.now());
    // Only the tablet of the group can answer for it.
    const mine = await seatOf(board, groupRef(db, board, group), body);
    if (mine instanceof NextResponse) return mine;
    // The TV reads it, and so does the tablet itself.
    spend(board.board, 'writes');
    spend(board.board, 'reads', 2);
    await ref.update({ answer, answered: n });
    return NextResponse.json({ ok: true });
  }
  if (tooMany(`call ${board.board} ${viewer} ${group} ${ip}`, MOST_CALLS, 600_000)) return no('Not so often.', 429);
  here.set(viewer, Date.now());
  spend(board.board, 'writes');
  spend(board.board, 'reads', 2);
  await ref.set({ viewer, group, seat, n, call, answer: '', answered: 0, slow: body.slow === true ? Date.now() : 0 });
  return NextResponse.json({ ok: true });
}

// ── For the coach ────────────────────────────────────────────────

const coaches = new Map<string, number>();

/** The TV that opened the board, or a coach who is signed in. */
async function mayLead(db: Firestore, board: Board, body: Body, req: Request): Promise<boolean> {
  if (body.lead && board.lock === hash(text(body.lead, 60))) return true;
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  try {
    const { uid } = await getAuth().verifyIdToken(token);
    if ((coaches.get(uid) ?? 0) > Date.now()) return true;
    const user = (await db.collection('users').doc(uid).get()).data();
    if (user?.role !== 'admin' && !(user?.role === 'coach' && (user.status ?? 'approved') === 'approved')) return false;
    coaches.set(uid, Date.now() + 600_000);
    return true;
  } catch {
    return false;
  }
}

/** Stars by hand: for paper games, robots and good teamwork. Also puts a group without a tablet on the TV (add 0). */
async function stars(db: Firestore, board: Board, group: GroupId, add: unknown) {
  const more = typeof add === 'number' && Number.isInteger(add) && Math.abs(add) <= MOST_STARS ? add : 0;
  const ref = groupRef(db, board, group);
  const now = Date.now();
  await inTurn(ref, () =>
    db.runTransaction(async (t) => {
      const old = (await t.get(ref)).data();
      const { best, extra } = old ? readSeat(old) : EMPTY_SEAT;
      if (!old) t.set(ref, { ...EMPTY_SEAT, extra: byHand(best, extra, more), seen: now, at: now });
      else t.update(ref, { extra: byHand(best, extra, more), at: now });
    }),
  );
}

/** Take the tablet away. The group keeps its stars, and another tablet can go on. */
const free = (db: Firestore, board: Board, group: GroupId) =>
  groupRef(db, board, group).update({ seat: '', lock: '', pic: '', line: '', done: 0, of: 0, round: 0, score: 0, finished: false, news: null, left: true, at: Date.now() });

// ── The challenge ────────────────────────────────────────────────
// One game for all groups at the same moment. The note about it lies among the
// groups, where every TV listens already, and every tablet listens for it alone.

const challengeRef = (db: Firestore, board: Board) => boardRef(db, board.board).collection('groups').doc(CHALLENGE_DOC);
/** The note changed: one write, and every TV and every tablet reads it. Nobody counts the tablets, so it is a full room. */
function spendOnChallenge(board: string, writes = 1): void {
  spend(board, 'writes', writes);
  spend(board, 'reads', 12 + writes * Math.max(1, tvsOn(board)));
}

async function challenge(db: Firestore, board: Board, body: Body) {
  const ref = challengeRef(db, board);
  const now = Date.now();
  if (body.act === 'start') {
    const game = versusOf(body.game);
    if (!game) return no('Bad request', 400);
    if (tooMany(`challenge ${board.board}`, 40, HOUR)) return no('Too many challenges. Wait a little.', 429);
    const starts = now + LEAD_IN;
    const next: Challenge = { n: now, game: game.game, seed: randomInt(1, 2 ** 31 - 1), level: readLevel(body.level), starts, ends: starts + game.seconds * 1000, result: null, off: false };
    spendOnChallenge(board.board);
    spend(board.board, 'reads');
    const made = await inTurn(ref, () =>
      db.runTransaction(async (t) => {
        const old = readChallenge((await t.get(ref)).data());
        // Two taps, or two TVs at the same moment, are one challenge. And a start that hung on its way does not take a later one back.
        if (old && (old.n >= now || (!old.off && !old.result && old.n > now - 3000))) return old;
        t.set(ref, { kind: 'challenge', ...next, at: now });
        return next;
      }),
    );
    return NextResponse.json({ ok: true, challenge: made, now });
  }
  if (body.act !== 'stop' && body.act !== 'end') return no('Bad request', 400);

  const ranks = readRanks(body.ranks);
  spend(board.board, 'reads', 4);
  const after = await inTurn(ref, () =>
    db.runTransaction(async (t) => {
      const c = readChallenge((await t.get(ref)).data());
      // Another one runs by now, or two TVs said the same: the first word counts.
      if (!c || c.n !== body.n || c.result || c.off) return c;
      const ends = Math.min(c.ends, now);
      if (body.act === 'stop' || now < c.starts) {
        // Stopped before GO: then it never started later than it ended.
        const starts = Math.min(c.starts, ends);
        t.update(ref, { off: true, starts, ends, at: now });
        return { ...c, off: true, starts, ends };
      }
      const result = prizes(ranks);
      const winners = result.filter((p) => p.stars > 0);
      const seats = await Promise.all(winners.map((p) => t.get(groupRef(db, board, p.group))));
      seats.forEach((seat, i) => {
        const data = seat.data();
        // A group that the coach removed meanwhile wins nothing.
        if (!data) return;
        const { best, extra } = readSeat(data);
        t.update(seat.ref, { extra: byHand(best, extra, winners[i].stars), at: now });
      });
      t.update(ref, { result, ends, at: now });
      return { ...c, result, ends };
    }),
  );
  if (!after || after.n !== body.n) return no('This challenge is over.', 409);
  spendOnChallenge(board.board, 1 + (after.result?.filter((p) => p.stars > 0).length ?? 0));
  return NextResponse.json({ ok: true, challenge: after, now });
}

/** What everybody asks for, from one address or another. */
async function answer(db: Firestore, body: Body, ip: string, req: Request): Promise<NextResponse> {
  // What time it is here: a challenge starts at the same moment on every screen, whatever its own clock says.
  if (body.op === 'now') return NextResponse.json({ now: Date.now() });
  if (body.op === 'open') return open(db, ip);
  if (body.op === 'look' && askedALot(ip)) return no('Too many calls. Wait a minute.', 429);
  const board = await findBoard(db, body.code, ip, body.op === 'look');
  if (board instanceof NextResponse) return board;
  if (body.op === 'look') return look(db, board, ip);

  const group = groupById(body.group)?.id;
  if (group && body.op === 'join') return join(db, board, group, body);
  if (group && body.op === 'say') return say(db, board, group, body);
  if (group && body.op === 'link') return link(db, board, group, body, ip);

  if (body.op === 'stars' || body.op === 'free' || body.op === 'drop' || body.op === 'close' || body.op === 'challenge') {
    if (!(await mayLead(db, board, body, req))) return no('Only the TV that started the board can do this, or a coach who is signed in.', 403);
    if (body.op === 'close') await erase(db, String(body.code), board.board);
    else if (body.op === 'challenge') return spent(board.board) ? usedUp() : challenge(db, board, body);
    else if (!group) return no('Bad request', 400);
    else if (body.op === 'drop') await groupRef(db, board, group).delete();
    else if (spent(board.board)) return usedUp();
    else {
      spend(board.board, 'reads');
      spendOnGroup(board.board);
      if (body.op === 'free') await free(db, board, group);
      else await stars(db, board, group, body.add);
    }
    return NextResponse.json({ ok: true });
  }
  return no('Bad request', 400);
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return no('Bad request', 400);
  }
  if (typeof body !== 'object' || body === null) return no('Bad request', 400);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'here';
  if (tooMany(ip, 600)) return no('Too many calls. Wait a minute.', 429);

  let db: Firestore;
  try {
    db = connect();
  } catch {
    return no('The TV works on the real website only.', 503);
  }

  if (restUntil > Date.now()) return no('The TV needs a minute. Try again.', 503);
  try {
    return await soon(answer(db, body, ip, req));
  } catch (e) {
    console.error('christmas tv:', e instanceof Error ? e.message : e);
    return no('That did not work. Try again.', 500);
  }
}

/** For a TV or a tablet that may not listen to the database itself: it asks now and then what is new. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'here';
  const what = searchParams.get('what');
  const asked = searchParams.get('field');
  // `kind`: the note about the challenge, which lies among the groups.
  const field = asked === 'viewer' || asked === 'kind' ? asked : 'seat';
  const is = searchParams.get('is');
  const since = Number(searchParams.get('since')) || 0;
  // Calls are for one device: nobody needs all of them.
  if (what !== 'groups' && !(what === 'links' && is)) return no('Bad request', 400);
  if (askedALot(ip)) return no('Too many calls. Wait a minute.', 429);
  if (restUntil > Date.now()) return no('The TV needs a minute. Try again.', 503);
  try {
    const db = connect();
    return await soon(
      (async () => {
        const board = await findBoard(db, searchParams.get('code'), ip);
        if (board instanceof NextResponse) return board;
        if (over(board.board, 'reads')) return usedUp();
        const all = boardRef(db, board.board).collection(what);
        const now = Date.now();
        // One field for each question, so the database needs no index for it.
        const found = await (is ? all.where(field, '==', is) : since ? all.where('at', '>', since) : all).limit(40).get();
        handOut(board.board, ip, found.size);
        return NextResponse.json({ docs: found.docs.map((d) => ({ id: d.id, data: d.data() })), now });
      })(),
    );
  } catch {
    return no('That did not work. Try again.', 503);
  }
}
