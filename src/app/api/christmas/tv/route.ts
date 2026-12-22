import { createHash, randomBytes, randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
  BOARD_HOURS,
  CODE_LENGTH,
  EMPTY_SEAT,
  MOST_PIC,
  MOST_SAID,
  MOST_STARS,
  byHand,
  cleanBest,
  cleanNews,
  cleanShow,
  groupById,
  isCode,
  readSeat,
  restBetween,
  starsOf,
  type GroupId,
  type Seat,
} from '@/lib/christmas/tv';
import type { GameId } from '@/lib/christmas/games';

// ════════════════════════════════════════════════════════════════
//  The live TV of the Christmas camp: the only door to its data.
//  Public, like the games: camp children have no accounts. A number from the
//  TV opens one board for one day, and nothing but colours, stars and game
//  results can be stored: no names, and only the words of our own games.
//
//  programs/christmas-tv/boards/{id}/groups/{colour}   what the TV shows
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
  opened: number;
  closes: number;
}

const HOUR = 3_600_000;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const secret = (bytes: number) => randomBytes(bytes).toString('base64url');
const text = (v: unknown, most: number) => (typeof v === 'string' && v.length <= most ? v : '');
const no = (error: string, status: number, more: object = {}) => NextResponse.json({ error, ...more }, { status });

const boardRef = (db: Firestore, id: string) => db.collection('programs').doc('christmas-tv').collection('boards').doc(id);
const codeRef = (db: Firestore, code: string) => db.collection('christmasCodes').doc(code);

// ── Brakes ───────────────────────────────────────────────────────
// They live in the memory of one server: enough against a browser that went
// wild and against guessing codes, and they cost nothing.

const counts = new Map<string, { n: number; until: number }>();
function tooMany(what: string, most: number, ms = 60_000): boolean {
  const now = Date.now();
  if (counts.size > 5000) counts.clear();
  const c = counts.get(what);
  if (!c || c.until < now) {
    counts.set(what, { n: 1, until: now + ms });
    return false;
  }
  return ++c.n > most;
}

/** Whether it was too many already, without counting. */
function full(what: string, most: number): boolean {
  const c = counts.get(what);
  return c !== undefined && c.until > Date.now() && c.n >= most;
}

/** The free plan allows 20,000 writes and 50,000 reads a day for the whole academy. The TV may never use them up. */
const MOST_WRITES = 8000;
const MOST_READS = 15_000;
let spent = { day: '', writes: 0, reads: 0 };
function today(): typeof spent {
  const day = new Date().toISOString().slice(0, 10);
  if (spent.day !== day) spent = { day, writes: 0, reads: 0 };
  return spent;
}
const overBudget = (writes = 1) => (today().writes += writes) > MOST_WRITES;
const overRead = (reads = 0) => (today().reads += reads) > MOST_READS;

/**
 * When the database does not answer (the free plan is used up, or it has a bad
 * minute), its library would try again for minutes. So nobody waits longer
 * than a few seconds, and after that the database gets a rest.
 */
let restUntil = 0;
async function soon<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      restUntil = Date.now() + 30_000;
      reject(new Error('The database does not answer.'));
    }, 7000);
  });
  work.catch(() => undefined);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

// ── Boards ───────────────────────────────────────────────────────

const known = new Map<string, { board: Board; until: number }>();
const REMEMBER = 3 * HOUR;
const remember = (code: string, board: Board) => known.set(code, { board, until: Date.now() + REMEMBER });

async function findBoard(db: Firestore, code: unknown, ip: string): Promise<Board | NextResponse> {
  if (!isCode(code)) return no(`The number has ${CODE_LENGTH} digits. It is on the TV.`, 400);
  const now = Date.now();
  const memory = known.get(code);
  if (memory && memory.until > now && memory.board.closes > now) {
    memory.until = now + REMEMBER;
    return memory.board;
  }
  // Only wrong numbers count: a whole camp sits behind one address. A board that
  // is in use is remembered, so these brakes do not stop it.
  if (full(`wrong ${ip}`, 100) || full('wrong', 300)) return no('Too many wrong numbers. Wait ten minutes.', 429);
  const board = (await codeRef(db, code).get()).data() as Board | undefined;
  if (!board || board.closes < now) {
    tooMany(`wrong ${ip}`, 100, 600_000);
    tooMany('wrong', 300, HOUR);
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
  known.delete(code);
  // The code goes last: whatever stops this, the next new board finds the rest and goes on.
  for (let i = 0; i < all.length; i += 400) {
    const batch = db.batch();
    all.slice(i, i + 400).forEach((d) => batch.delete(d));
    await batch.commit();
  }
}

async function open(db: Firestore, ip: string) {
  if (tooMany(`open ${ip}`, 12, HOUR) || tooMany('open', 40, HOUR) || overBudget(2)) return no('Too many new boards. Wait a little.', 429);
  const now = Date.now();
  // Yesterday's boards go away now; nobody has to think of it.
  const old = await db.collection('christmasCodes').where('closes', '<', now).limit(4).get();
  for (const d of old.docs) await erase(db, d.id, (d.data() as Board).board).catch(() => undefined);

  const key = secret(18);
  const board: Board = { board: secret(12), lineKey: randomBytes(16).toString('base64'), lock: hash(key), opened: now, closes: now + BOARD_HOURS * HOUR };
  for (let tries = 0; tries < 8; tries++) {
    const code = String(randomInt(10 ** (CODE_LENGTH - 1), 10 ** CODE_LENGTH));
    try {
      await codeRef(db, code).create({ ...board });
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

async function look(db: Firestore, board: Board) {
  if (overRead()) return no('The TV is full for today.', 429);
  const groups = await boardRef(db, board.board).collection('groups').get();
  overRead(groups.size + 1);
  const taken = groups.docs.filter((d) => isTaken(readSeat(d.data()))).map((d) => d.id);
  return NextResponse.json({ board: board.board, lineKey: board.lineKey, closes: board.closes, now: Date.now(), taken });
}

// ── Groups ───────────────────────────────────────────────────────

const groupRef = (db: Firestore, board: Board, group: GroupId) => boardRef(db, board.board).collection('groups').doc(group);

async function join(db: Firestore, board: Board, group: GroupId, body: Body) {
  if (overBudget()) return no('The TV is full for today.', 429);
  const ref = groupRef(db, board, group);
  const seat = secret(6);
  const mine = text(body.key, 60);
  // After a reload the same tablet comes back with the key that it had. It keeps
  // it: should this answer get lost on the way, it can ask once more.
  const key = mine || secret(18);
  const now = Date.now();
  const before = await db.runTransaction(async (t) => {
    const old = (await t.get(ref)).data();
    const same = mine !== '' && old?.lock === hash(mine);
    if (mine && !same) return null;
    const was = old ? readSeat(old) : EMPTY_SEAT;
    if (isTaken(was) && !same && body.force !== true) return null;
    // A new tablet goes on where the old one was: the stars belong to the group.
    const next: Seat = { ...EMPTY_SEAT, seat, best: was.best, extra: was.extra, seen: now, at: now };
    t.set(ref, { ...next, lock: hash(key), said: saidBy(old) });
    return was;
  });
  if (!before && mine) return no('This tablet is off the TV now. Another one plays, or the coach took it off.', 410);
  if (!before) return no('This group is on the TV already.', 409, { taken: true });
  return NextResponse.json({ board: board.board, lineKey: board.lineKey, closes: board.closes, seat, key, best: before.best, extra: before.extra, now });
}

/** How often this group wrote today: the brake that a reload does not loosen. */
const saidBy = (data: Record<string, unknown> | undefined) => (typeof data?.said === 'number' ? data.said : 0);

/** The device that speaks must be the one that plays for the group now. */
async function seatOf(ref: DocumentReference, body: Body): Promise<(Seat & { said: number }) | NextResponse> {
  const data = (await ref.get()).data();
  if (!data?.seat) return no('The coach took this tablet off the TV.', 410, { gone: 'off' });
  if (data.seat !== body.seat || data.lock !== hash(text(body.key, 60))) return no('Another tablet plays for this group now.', 410, { gone: 'taken' });
  return { ...readSeat(data), said: saidBy(data) };
}

async function say(db: Firestore, board: Board, group: GroupId, body: Body) {
  const ref = groupRef(db, board, group);
  const was = await seatOf(ref, body);
  if (was instanceof NextResponse) return was;
  const now = Date.now();
  const left = body.left === true;
  if (!left && now - was.seen < 1500) return no('Not so fast.', 429, { rest: 3000 });
  const best = cleanBest(body.best);
  for (const [game, n] of Object.entries(was.best) as [GameId, number][]) best[game] = Math.max(n, best[game] ?? 0);
  // New stars always get through, and there are only so many of them. Everything else has a daily limit.
  const stars = starsOf(best, 0) > starsOf(was.best, 0);
  const rest = restBetween(was.said);
  if (((was.said >= MOST_SAID && !left) || overBudget()) && !stars) return no('Enough for today.', 429, { rest });
  const pic = text(body.pic, MOST_PIC);
  await ref.update({ ...cleanShow(body), best, news: cleanNews(body.news) ?? was.news, ...(pic ? { pic } : {}), seen: now, at: now, said: was.said + 1, left });
  return NextResponse.json({ ok: true, extra: was.extra, rest });
}

// ── The direct line ──────────────────────────────────────────────

/** So many new TVs in ten minutes. Each of them wants a line to every tablet, and after a reload a TV is a new one. */
const MOST_TVS = 24;
const tvs = new Map<string, Set<string>>();

async function link(db: Firestore, board: Board, group: GroupId, body: Body) {
  if (overBudget()) return no('Enough for today.', 429);
  // `slow`: this TV cannot be reached directly. The tablet then also sends a picture now and then through the database.
  const viewer = text(body.viewer, 24);
  const seat = text(body.seat, 24);
  if (!/^[\w-]{4,24}$/.test(viewer) || !seat) return no('Bad request', 400);
  if (tvs.size > 200) tvs.clear();
  const here = tvs.get(board.board) ?? new Set<string>();
  // One that got in stays in, however many come after it.
  if (!here.has(viewer) && tooMany(`tvs ${board.board}`, MOST_TVS, 600_000)) return no('This board is on many TVs already.', 429);
  tvs.set(board.board, here.add(viewer));
  const n = typeof body.n === 'number' && Number.isFinite(body.n) ? body.n : 0;
  const ref = boardRef(db, board.board).collection('links').doc(`${viewer}-${group}`);
  const call = text(body.call, 12_000);
  const answer = text(body.answer, 12_000);
  if (answer) {
    // Only the tablet of the group can answer for it.
    const mine = await seatOf(groupRef(db, board, group), body);
    if (mine instanceof NextResponse) return mine;
    await ref.update({ answer, answered: n });
  } else await ref.set({ viewer, group, seat, n, call, answer: '', answered: 0, slow: body.slow === true ? Date.now() : 0 });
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
  if (overBudget()) return no('Enough for today.', 429);
  const more = typeof add === 'number' && Number.isInteger(add) && Math.abs(add) <= MOST_STARS ? add : 0;
  const ref = groupRef(db, board, group);
  const now = Date.now();
  await db.runTransaction(async (t) => {
    const old = (await t.get(ref)).data();
    const { best, extra } = old ? readSeat(old) : EMPTY_SEAT;
    if (!old) t.set(ref, { ...EMPTY_SEAT, extra: byHand(best, extra, more), seen: now, at: now });
    else t.update(ref, { extra: byHand(best, extra, more), at: now });
  });
  return NextResponse.json({ ok: true });
}

/** Take the tablet away. The group keeps its stars, and another tablet can go on. */
const free = (db: Firestore, board: Board, group: GroupId) => groupRef(db, board, group).update({ seat: '', lock: '', pic: '', line: '', done: 0, of: 0, news: null, left: true, at: Date.now() });

/** What everybody asks for, from one address or another. */
async function answer(db: Firestore, body: Body, ip: string, req: Request): Promise<NextResponse> {
  if (body.op === 'open') return open(db, ip);
  const board = await findBoard(db, body.code, ip);
  if (board instanceof NextResponse) return board;
  if (body.op === 'look') return look(db, board);

  const group = groupById(body.group)?.id;
  if (group && body.op === 'join') return join(db, board, group, body);
  if (group && body.op === 'say') return say(db, board, group, body);
  if (group && body.op === 'link') return link(db, board, group, body);

  if (body.op === 'stars' || body.op === 'free' || body.op === 'drop' || body.op === 'close') {
    if (!(await mayLead(db, board, body, req))) return no('Only the TV that started the board can do this, or a coach who is signed in.', 403);
    if (body.op === 'close') await erase(db, String(body.code), board.board);
    else if (!group) return no('Bad request', 400);
    else if (body.op === 'free') await free(db, board, group);
    else if (body.op === 'drop') await groupRef(db, board, group).delete();
    else return stars(db, board, group, body.add);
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
  const field = searchParams.get('field') === 'viewer' ? 'viewer' : 'seat';
  const is = searchParams.get('is');
  const since = Number(searchParams.get('since')) || 0;
  if ((what !== 'groups' && what !== 'links') || tooMany(`read ${ip}`, 200)) return no('Bad request', 400);
  if (restUntil > Date.now() || overRead()) return no('The TV needs a minute. Try again.', 503);
  try {
    const db = connect();
    return await soon(
      (async () => {
        const board = await findBoard(db, searchParams.get('code'), ip);
        if (board instanceof NextResponse) return board;
        const all = boardRef(db, board.board).collection(what);
        const now = Date.now();
        // One field for each question, so the database needs no index for it.
        const found = await (is ? all.where(field, '==', is) : since ? all.where('at', '>', since) : all).limit(80).get();
        overRead(Math.max(1, found.size));
        return NextResponse.json({ docs: found.docs.map((d) => ({ id: d.id, data: d.data() })), now });
      })(),
    );
  } catch {
    return no('That did not work. Try again.', 503);
  }
}
