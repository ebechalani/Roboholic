/** Talking to the server of the live TV, and listening to a board. */
import { collection, onSnapshot, query, where, type FirestoreError } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '@/lib/firebase/client';

const DOOR = '/api/christmas/tv';

export class TvError extends Error {
  constructor(
    message: string,
    /** 0 when there was no answer at all. */
    readonly status: number,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Ask the server for something. Throws a TvError with a sentence that can be shown. */
export async function ask<T = { ok: true }>(op: string, body: object, token?: string): Promise<T> {
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), 15_000);
  try {
    const answer = await fetch(DOOR, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ op, ...body }),
      signal: stop.signal,
    });
    const data = (await answer.json().catch(() => ({}))) as Record<string, unknown>;
    if (!answer.ok) throw new TvError(typeof data.error === 'string' ? data.error : 'That did not work. Try again.', answer.status, data);
    return data as T;
  } catch (e) {
    if (e instanceof TvError) throw e;
    throw new TvError('No internet right now. Try again.', 0);
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * The clock of the server minus our own. A tablet from the drawer can be days
 * wrong, and a challenge has to start on every screen at the same moment.
 */
export async function askSkew(): Promise<number> {
  const before = Date.now();
  const { now } = await ask<{ now: number }>('now', {});
  const after = Date.now();
  // An answer that took seconds says little about the time.
  if (typeof now !== 'number' || after - before > 4000) throw new TvError('No internet right now. Try again.', 0);
  return Math.round(now - (before + after) / 2);
}

export interface Doc {
  id: string;
  data: Record<string, unknown>;
}

/**
 * Listen to a part of the board: `tell` gets all of it, every time something
 * changes. Should the rules of the database refuse, the server is asked now
 * and then instead: slower, and only for what is new, because every look costs
 * the free plan something. (When the free plan is used up, nothing is asked.)
 * `complete`: false for what this browser still knew from the last time.
 * `awaited`: whether anything can be new at all.
 */
export function watch(
  at: { board: string; code: string },
  what: 'groups' | 'links',
  only: { field: 'seat' | 'viewer' | 'kind'; is: string } | null,
  tell: (docs: Doc[], complete: boolean) => void,
  awaited?: () => boolean,
): () => void {
  let over = false;
  let timer = 0;
  let stop = () => {};

  const found = new Map<string, Doc>();
  let since = 0;
  let looks = 0;
  const look = async () => {
    if (awaited && !awaited()) {
      timer = window.setTimeout(() => void look(), 5000);
      return;
    }
    // Now and then everything, for groups that were taken away.
    const all = only !== null || looks % 12 === 0;
    looks++;
    try {
      const answer = await fetch(`${DOOR}?${new URLSearchParams({ code: at.code, what, ...(only ? { field: only.field, is: only.is } : all ? {} : { since: String(since) }) })}`);
      if (answer.ok && !over) {
        const { docs, now } = (await answer.json()) as { docs: Doc[]; now: number };
        if (all) found.clear();
        docs.forEach((d) => found.set(d.id, d));
        since = now - 2000;
        tell(Array.from(found.values()), true);
      }
    } catch {
      // No internet: the next look may work.
    }
    if (!over) timer = window.setTimeout(() => void look(), awaited ? 5000 : looks < 15 || what === 'groups' ? 10_000 : 60_000);
  };

  if (isFirebaseConfigured) {
    const all = collection(db, 'programs', 'christmas-tv', 'boards', at.board, what);
    const listen = () => {
      try {
        stop = onSnapshot(
          only ? query(all, where(only.field, '==', only.is)) : all,
          { includeMetadataChanges: true },
          (snapshot) =>
            tell(
              snapshot.docs.map((d) => ({ id: d.id, data: d.data() })),
              !snapshot.metadata.fromCache,
            ),
          (e: FirestoreError) => {
            if (over) return;
            if (e.code === 'permission-denied') void look();
            else timer = window.setTimeout(listen, 60_000);
          },
        );
      } catch {
        void look(); // The library of the database is broken in this window (it happens after a day).
      }
    };
    listen();
  } else void look();
  return () => {
    over = true;
    window.clearTimeout(timer);
    stop();
  };
}
