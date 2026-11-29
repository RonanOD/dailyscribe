import { describe, expect, it } from "vitest";
import {
  NOVEL_REPEAT_CAP,
  nextBookChoices,
  novelDoneToken,
  parseNovelConfig,
  parseNovelDoneToken,
  planNovelEdition,
  type NovelConfig,
  type NovelLastSend,
} from "./novel";
import { NOVEL_BOOKS } from "./data/novels";

const advance: NovelConfig = { bookId: "a-christmas-carol", pace: 10, mode: "advance" };
const repeat: NovelConfig = { ...advance, mode: "repeat" };
const sent = (over: Partial<NovelLastSend> = {}): NovelLastSend => ({
  bookId: "a-christmas-carol",
  date: "2026-12-01",
  start: 3,
  count: 1,
  sends: 1,
  kind: "reading",
  ...over,
});

describe("parseNovelConfig", () => {
  it("falls back to defaults for unknown values", () => {
    expect(parseNovelConfig({ bookId: "nope", pace: 30, mode: "x" })).toEqual({
      bookId: "a-christmas-carol",
      pace: 10,
      mode: "advance",
    });
  });
});

describe("planNovelEdition", () => {
  it("advance mode sends the next reading and moves on", () => {
    expect(planNovelEdition({ config: advance, place: 4, total: 11, last: sent(), date: "2026-12-02" })).toMatchObject({
      kind: "reading",
      start: 4,
      count: 1,
      advance: true,
    });
  });

  it("a 20-minute pace sends two readings, but never past the end", () => {
    const twenty = { ...advance, pace: 20 as const };
    expect(planNovelEdition({ config: twenty, place: 4, total: 11, date: "2026-12-02" })).toMatchObject({ start: 4, count: 2 });
    expect(planNovelEdition({ config: twenty, place: 10, total: 11, date: "2026-12-02" })).toMatchObject({ start: 10, count: 1 });
  });

  it("a second run on the same date repeats that date's edition without moving", () => {
    const last = sent({ date: "2026-12-02", start: 4 });
    expect(planNovelEdition({ config: advance, place: 5, total: 11, last, date: "2026-12-02" })).toMatchObject({
      kind: "reading",
      start: 4,
      advance: false,
      same: true,
    });
  });

  it("repeat mode resends the same reading and counts the days", () => {
    const last = sent({ start: 3, sends: 2 });
    expect(planNovelEdition({ config: repeat, place: 3, total: 11, last, date: "2026-12-02" })).toMatchObject({
      start: 3,
      sends: 3,
      advance: false,
    });
  });

  it("repeat mode starts counting again once the reading is marked done", () => {
    const last = sent({ start: 3, sends: 5 });
    expect(planNovelEdition({ config: repeat, place: 4, total: 11, last, date: "2026-12-02" })).toMatchObject({
      start: 4,
      sends: 1,
    });
  });

  it(`repeat mode pauses after ${NOVEL_REPEAT_CAP} days of the same reading`, () => {
    const last = sent({ start: 3, sends: NOVEL_REPEAT_CAP });
    expect(planNovelEdition({ config: repeat, place: 3, total: 11, last, date: "2026-12-02" })).toEqual({ kind: "pause" });
  });

  it("past the last reading: the finished page once, then nothing", () => {
    expect(planNovelEdition({ config: advance, place: 11, total: 11, last: sent({ start: 10 }), date: "2026-12-02" })).toEqual({
      kind: "finished",
      same: false,
    });
    const finished = sent({ kind: "finished", start: 11, count: 0 });
    expect(planNovelEdition({ config: advance, place: 11, total: 11, last: finished, date: "2026-12-02" })).toEqual({
      kind: "nothing",
    });
  });

  it("a preview shows the latest reading and never moves anything", () => {
    expect(planNovelEdition({ config: advance, place: 4, total: 11, last: sent(), date: "2026-12-02", preview: true })).toMatchObject({
      start: 3,
      advance: false,
      same: true,
    });
    expect(planNovelEdition({ config: advance, place: 0, total: 11, date: "2026-12-02", preview: true })).toMatchObject({
      start: 0,
      advance: false,
    });
  });

  it("switching books ignores the other book's last send", () => {
    const other = { ...advance, bookId: "dracula" };
    expect(planNovelEdition({ config: other, place: 0, total: 30, last: sent({ date: "2026-12-02" }), date: "2026-12-02" })).toMatchObject({
      start: 0,
      advance: true,
    });
  });
});

describe("done tokens", () => {
  it("round-trips the inbound token and reading index", () => {
    const t = novelDoneToken("0123456789abcdef", 183);
    expect(t).toMatch(/^[a-f0-9]{20}$/);
    expect(parseNovelDoneToken(t)).toEqual({ inboundToken: "0123456789abcdef", start: 183 });
    expect(parseNovelDoneToken("zz")).toBeNull();
  });
});

describe("nextBookChoices", () => {
  it("offers unfinished books after the current one, wrapping round", () => {
    const last = NOVEL_BOOKS[NOVEL_BOOKS.length - 1].id;
    const choices = nextBookChoices([NOVEL_BOOKS[0].id], last, 3);
    expect(choices).not.toContain(last);
    expect(choices).not.toContain(NOVEL_BOOKS[0].id);
    expect(choices).toHaveLength(3);
  });
});
