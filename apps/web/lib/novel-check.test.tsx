import { NOVEL_BOOKS, type NovelReading } from "@dailyscribe/core";
import { Document, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { DND_MOVE_PAGE_SIZE, type DndFieldBox } from "./dnd/layout";
import { readCheckboxes } from "./dnd/mark-reader";
import { rasterizePage } from "./dnd/rasterize";
import { NOVEL_DONE_BOX, NOVEL_NEXT_SLOTS } from "./novel-layout";
import { FinishedPage, NovelDocument } from "./plugins/novel";

/**
 * Renders the real Done and "What's next" pages and reads them back, so a
 * renderer layout change that drifts from novel-layout.ts fails here.
 */
const book = NOVEL_BOOKS[1];
const reading: NovelReading = {
  bookId: book.id,
  version: book.version,
  index: 3,
  startWord: 0,
  words: 40,
  heading: "Chapter One",
  blocks: [{ k: "p", r: [["It was a dark and stormy night. "], ["Very", 1], [" dark."]] }],
};

async function tick(pdf: Uint8Array, pageIndex: number, field: DndFieldBox): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf);
  const page = doc.getPage(pageIndex);
  // A pen-like X across the box (PDF origin is bottom-left).
  const y = DND_MOVE_PAGE_SIZE.height - field.top - field.height;
  page.drawLine({ start: { x: field.left + 2, y: y + 2 }, end: { x: field.left + field.width - 2, y: y + field.height - 2 }, thickness: 2.5, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: field.left + 2, y: y + field.height - 2 }, end: { x: field.left + field.width - 2, y: y + 2 }, thickness: 2.5, color: rgb(0, 0, 0) });
  return doc.save();
}

/** A thin, pen-like checkmark in the lower part of the box, the kind a real
 *  Scribe tick is: too light to pass the average-darkness test alone. */
async function thinTick(pdf: Uint8Array, pageIndex: number, field: DndFieldBox): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf);
  const page = doc.getPage(pageIndex);
  const y = DND_MOVE_PAGE_SIZE.height - field.top - field.height;
  page.drawLine({ start: { x: field.left + 5, y: y + 11 }, end: { x: field.left + 9, y: y + 5 }, thickness: 1, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: field.left + 9, y: y + 5 }, end: { x: field.left + 18, y: y + 18 }, thickness: 1, color: rgb(0, 0, 0) });
  return doc.save();
}

describe("novel mail-back pages", () => {
  it("reads a thin checkmark in the Done box as ticked", async () => {
    const pdf = new Uint8Array(
      await renderToBuffer(
        <NovelDocument book={book} readings={[reading]} date={new Date("2026-12-01T00:00:00Z")} chapterLevel={book.chapterLevel} done={{ sends: 1, token: "0123456789abcdef0003" }} />,
      ),
    );
    const donePage = (await PDFDocument.load(pdf)).getPageCount() - 1;
    const ticked = await thinTick(pdf, donePage, NOVEL_DONE_BOX);
    expect(readCheckboxes(await rasterizePage(ticked.slice(), donePage), [NOVEL_DONE_BOX], { inkCheck: true })[0].marked).toBe(true);
    expect(readCheckboxes(await rasterizePage(pdf.slice(), donePage), [NOVEL_DONE_BOX], { inkCheck: true })[0].marked).toBe(false);
  }, 30_000);

  it("reads the Done box blank, then ticked", async () => {
    const pdf = new Uint8Array(
      await renderToBuffer(
        <NovelDocument book={book} readings={[reading]} date={new Date("2026-12-01T00:00:00Z")} chapterLevel={book.chapterLevel} done={{ sends: 2, token: "0123456789abcdef0003" }} />,
      ),
    );
    const donePage = (await PDFDocument.load(pdf)).getPageCount() - 1;
    expect(readCheckboxes(await rasterizePage(pdf.slice(), donePage), [NOVEL_DONE_BOX])[0].marked).toBe(false);
    const ticked = await tick(pdf, donePage, NOVEL_DONE_BOX);
    expect(readCheckboxes(await rasterizePage(ticked.slice(), donePage), [NOVEL_DONE_BOX])[0].marked).toBe(true);
  }, 30_000);

  it("reads which next book was ticked", async () => {
    const pdf = new Uint8Array(
      await renderToBuffer(
        <Document>
          <FinishedPage book={book} choices={NOVEL_BOOKS.slice(2, 8)} inboundToken="0123456789abcdef" />
        </Document>,
      ),
    );
    expect(readCheckboxes(await rasterizePage(pdf.slice(), 0), NOVEL_NEXT_SLOTS, { inkCheck: true }).some((r) => r.marked)).toBe(false);
    const ticked = await tick(pdf, 0, NOVEL_NEXT_SLOTS[2]);
    const reads = readCheckboxes(await rasterizePage(ticked.slice(), 0), NOVEL_NEXT_SLOTS, { inkCheck: true });
    expect(reads.map((r) => r.marked)).toEqual([false, false, true, false, false, false]);
  }, 30_000);
});
