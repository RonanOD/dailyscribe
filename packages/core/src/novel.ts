import { randomBytes } from "node:crypto";
import { collections } from "./db";
import { getNovelBook, NOVEL_BOOKS, type NovelReading } from "./data/novels";
import type { ObjectId } from "mongodb";

/**
 * "Read a classic novel": a book a few minutes a day.
 *
 * - Advance mode (default): each edition carries the next reading.
 * - Repeat mode (opt-in): the same reading comes back until the reader marks
 *   it done, by ticking the Done box and mailing the page back, or through the
 *   link on that page (a confirm page with a button, since mail scanners open
 *   links). After NOVEL_REPEAT_CAP days of the same reading the book pauses.
 *
 * A reader's place is kept per book, so switching books and back resumes.
 */

export const NOVEL_PACES = [10, 20] as const;
export type NovelPace = (typeof NOVEL_PACES)[number];
export const NOVEL_MODES = ["advance", "repeat"] as const;
export type NovelMode = (typeof NOVEL_MODES)[number];
/** Days the same reading may go out in repeat mode before the book pauses. */
export const NOVEL_REPEAT_CAP = 7;

export interface NovelConfig {
  bookId: string;
  pace: NovelPace;
  mode: NovelMode;
}

export const DEFAULT_NOVEL_BOOK = "a-christmas-carol";

export function parseNovelConfig(config: unknown): NovelConfig {
  const raw = (config ?? {}) as { bookId?: unknown; pace?: unknown; mode?: unknown };
  const bookId = typeof raw.bookId === "string" && getNovelBook(raw.bookId) ? raw.bookId : DEFAULT_NOVEL_BOOK;
  const pace = (NOVEL_PACES as readonly unknown[]).includes(raw.pace) ? (raw.pace as NovelPace) : 10;
  const mode = (NOVEL_MODES as readonly unknown[]).includes(raw.mode) ? (raw.mode as NovelMode) : "advance";
  return { bookId, pace, mode };
}

/** Readings per edition: 10 minutes is one reading, 20 is two. */
export function readingsPerDay(pace: NovelPace): number {
  return pace === 20 ? 2 : 1;
}

/** Where a reader is in one book: the next reading they haven't finished. */
export interface NovelPlace {
  index: number;
  /** Word offset of `index`, to find the same spot after a re-split. */
  word: number;
  version: string;
}

/** What went out most recently (or the finished page). */
export interface NovelLastSend {
  bookId: string;
  /** Local edition date, YYYY-MM-DD. */
  date: string;
  start: number;
  count: number;
  /** Days in a row this same reading has gone out (repeat mode). */
  sends: number;
  kind: "reading" | "finished";
}

export interface NovelProgress {
  _id?: ObjectId;
  userId: string;
  /** Random hex, part of the mailed-back ref; see KanjiProgress.inboundToken. */
  inboundToken: string;
  places: Record<string, NovelPlace>;
  last?: NovelLastSend;
  /** Book ids finished, oldest first. */
  finished: string[];
  /** The books offered on the last "What's next" page, in checkbox order. */
  nextChoices?: string[];
  updatedAt: Date;
}

export type NovelPlan =
  | { kind: "reading"; start: number; count: number; sends: number; advance: boolean; same: boolean }
  | { kind: "finished"; same: boolean }
  | { kind: "nothing" }
  | { kind: "pause" };

/**
 * Decide today's edition. Pure, so the rules are testable:
 * - A second run on the same date (a retry, or a digest re-render) repeats
 *   exactly what that date already got and changes nothing.
 * - Advance mode moves the place on as the reading is sent.
 * - Repeat mode resends the place until it's marked done, and asks to pause
 *   once it has gone out NOVEL_REPEAT_CAP days in a row.
 * - Past the last reading: the "finished" page once, then nothing.
 * `preview` (Send test now) shows the latest reading and never moves anything.
 */
export function planNovelEdition(input: {
  config: NovelConfig;
  place: number;
  total: number;
  last?: NovelLastSend;
  date: string;
  preview?: boolean;
}): NovelPlan {
  const { config, place, total, last, date } = input;
  const perDay = readingsPerDay(config.pace);
  const lastForBook = last && last.bookId === config.bookId ? last : undefined;

  if (input.preview) {
    if (lastForBook?.kind === "reading") {
      return { kind: "reading", start: lastForBook.start, count: lastForBook.count, sends: lastForBook.sends, advance: false, same: true };
    }
    if (place >= total) return { kind: "finished", same: true };
    return { kind: "reading", start: place, count: Math.min(perDay, total - place), sends: 0, advance: false, same: true };
  }

  if (lastForBook && lastForBook.date === date) {
    return lastForBook.kind === "finished"
      ? { kind: "finished", same: true }
      : { kind: "reading", start: lastForBook.start, count: lastForBook.count, sends: lastForBook.sends, advance: false, same: true };
  }

  if (place >= total) {
    return lastForBook?.kind === "finished" ? { kind: "nothing" } : { kind: "finished", same: false };
  }

  const count = Math.min(perDay, total - place);
  if (config.mode === "advance") {
    return { kind: "reading", start: place, count, sends: 1, advance: true, same: false };
  }
  const repeating = lastForBook?.kind === "reading" && lastForBook.start === place;
  const sends = repeating ? lastForBook.sends + 1 : 1;
  if (sends > NOVEL_REPEAT_CAP) return { kind: "pause" };
  return { kind: "reading", start: place, count, sends, advance: false, same: false };
}

/** Suggestions for the "What's next" page: unfinished books, shortest first
 *  after the one just read, at most `n`. */
export function nextBookChoices(finished: string[], current: string, n = 6): string[] {
  const done = new Set([...finished, current]);
  const at = NOVEL_BOOKS.findIndex((b) => b.id === current);
  const after = NOVEL_BOOKS.slice(at + 1).filter((b) => !done.has(b.id));
  const before = NOVEL_BOOKS.slice(0, Math.max(0, at)).filter((b) => !done.has(b.id));
  return [...after, ...before].slice(0, n).map((b) => b.id);
}

// ---------------------------------------------------------------------------
// The ref printed on a mail-back page. The Done page's token is the
// reader's inbound token plus the reading index (4 hex digits), so a page
// from an older reading can't mark today's as done.

export function novelDoneToken(inboundToken: string, start: number): string {
  return `${inboundToken}${start.toString(16).padStart(4, "0")}`;
}

export function parseNovelDoneToken(token: string): { inboundToken: string; start: number } | null {
  if (!/^[a-f0-9]{20}$/.test(token)) return null;
  return { inboundToken: token.slice(0, 16), start: parseInt(token.slice(16), 16) };
}

// ---------------------------------------------------------------------------
// Storage.

export async function getOrCreateNovelProgress(userId: string): Promise<NovelProgress> {
  const { novelProgress } = await collections();
  const progress = await novelProgress.findOneAndUpdate(
    { userId },
    {
      $setOnInsert: {
        userId,
        inboundToken: randomBytes(8).toString("hex"),
        places: {},
        finished: [],
        updatedAt: new Date(),
      },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!progress) throw new Error("Failed to load novel progress.");
  return progress;
}

/** The reader's next reading in a book, remapped by word offset if the book
 *  was re-split since they last read it. */
export async function resolveNovelPlace(progress: NovelProgress, bookId: string): Promise<number> {
  const book = getNovelBook(bookId);
  const place = progress.places[bookId];
  if (!book || !place) return 0;
  if (place.version === book.version) return place.index;
  const { novelReadings } = await collections();
  const row = await novelReadings.find({ bookId, startWord: { $lte: place.word } }).sort({ startWord: -1 }).limit(1).next();
  return row?.index ?? 0;
}

export async function loadNovelReadings(bookId: string, start: number, count: number): Promise<NovelReading[]> {
  const { novelReadings } = await collections();
  const rows = await novelReadings
    .find({ bookId, index: { $gte: start, $lt: start + count } })
    .sort({ index: 1 })
    .toArray();
  if (rows.length !== count) {
    throw new Error(`Readings ${start}-${start + count - 1} of ${bookId} are missing (run build-novel-data.mjs --upload).`);
  }
  return rows;
}

/** Word offset just past `index - 1`, i.e. the start of reading `index`. */
async function wordAt(bookId: string, index: number): Promise<number> {
  const book = getNovelBook(bookId);
  if (!book) return 0;
  if (index >= book.readings) return book.words;
  const { novelReadings } = await collections();
  const row = await novelReadings.findOne({ bookId, index });
  return row?.startWord ?? 0;
}

/** Record what today's edition sent, moving the place on in advance mode. */
export async function recordNovelSend(userId: string, bookId: string, plan: NovelPlan, date: string): Promise<void> {
  if (plan.kind !== "reading" && plan.kind !== "finished") return;
  if (plan.same) return;
  const book = getNovelBook(bookId);
  if (!book) return;
  const { novelProgress } = await collections();
  if (plan.kind === "finished") {
    const progress = await getOrCreateNovelProgress(userId);
    await novelProgress.updateOne(
      { userId },
      {
        $set: {
          last: { bookId, date, start: book.readings, count: 0, sends: 1, kind: "finished" },
          nextChoices: nextBookChoices(progress.finished, bookId),
          updatedAt: new Date(),
        },
        $addToSet: { finished: bookId },
      },
    );
    return;
  }
  const set: Record<string, unknown> = {
    last: { bookId, date, start: plan.start, count: plan.count, sends: plan.sends, kind: "reading" },
    updatedAt: new Date(),
  };
  if (plan.advance) {
    const next = plan.start + plan.count;
    set[`places.${bookId}`] = { index: next, word: await wordAt(bookId, next), version: book.version };
  } else {
    set[`places.${bookId}`] = { index: plan.start, word: await wordAt(bookId, plan.start), version: book.version };
  }
  await novelProgress.updateOne({ userId }, { $set: set });
}

export type NovelDoneResult =
  | { ok: true; bookId: string; title: string; next: number; total: number }
  | { ok: false; reason: "unknown" | "stale" };

/**
 * Mark the reading at `start` done (repeat mode): the next edition carries
 * the reading after it. Only the reading most recently sent counts, so an
 * old page mailed back late, or a link clicked twice, changes nothing.
 */
export async function markNovelReadingDone(inboundToken: string, start: number): Promise<NovelDoneResult> {
  const { novelProgress } = await collections();
  const progress = await novelProgress.findOne({ inboundToken });
  const last = progress?.last;
  if (!progress || !last || last.kind !== "reading") return { ok: false, reason: "unknown" };
  const book = getNovelBook(last.bookId);
  if (!book) return { ok: false, reason: "unknown" };
  const place = progress.places[last.bookId];
  if (last.start !== start || !place || place.index !== start) return { ok: false, reason: "stale" };
  const next = start + last.count;
  const res = await novelProgress.updateOne(
    { _id: progress._id, [`places.${last.bookId}.index`]: start },
    {
      $set: {
        [`places.${last.bookId}`]: { index: next, word: await wordAt(last.bookId, next), version: book.version },
        updatedAt: new Date(),
      },
    },
  );
  if (res.modifiedCount === 0) return { ok: false, reason: "stale" };
  return { ok: true, bookId: book.id, title: book.title, next, total: book.readings };
}

/** Peek at a Done token without changing anything (for the confirm page). */
export async function describeNovelDoneToken(
  inboundToken: string,
  start: number,
): Promise<{ title: string; start: number; count: number; total: number; current: boolean } | null> {
  const { novelProgress } = await collections();
  const progress = await novelProgress.findOne({ inboundToken });
  const last = progress?.last;
  const book = last && getNovelBook(last.bookId);
  if (!progress || !last || !book || last.kind !== "reading") return null;
  const current = last.start === start && progress.places[last.bookId]?.index === start;
  return { title: book.title, start, count: last.count, total: book.readings, current };
}
