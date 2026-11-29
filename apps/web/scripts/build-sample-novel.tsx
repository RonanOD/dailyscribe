/**
 * Renders sample "Classic Novel" PDFs from a readings file written by
 * packages/core/scripts/build-novel-data.mjs, with no database:
 *
 *   TSX_TSCONFIG_PATH=scripts/tsconfig.json npx tsx scripts/build-sample-novel.tsx <readings.ndjson> <bookId> <index> <outDir>
 *
 * Writes an advance-mode reading, the same reading in repeat mode (with its
 * Done page), and the "What's next" page.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getNovelBook, nextBookChoices, novelDoneToken, NOVEL_BOOKS, type NovelReading } from "@dailyscribe/core";
import { Document, renderToBuffer } from "@react-pdf/renderer";
import { FinishedPage, NovelDocument } from "../lib/plugins/novel";

const [file, bookId, indexArg, outDir] = process.argv.slice(2);
const found = getNovelBook(bookId);
if (!found || !file || !outDir) throw new Error("usage: <readings.ndjson> <bookId> <index> <outDir>");
const book = found;
const index = Number(indexArg ?? 0);
const rows = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as NovelReading)
  .filter((r) => r.bookId === bookId && r.index === index);
const date = new Date("2026-12-01T00:00:00Z");
const token = novelDoneToken("0123456789abcdef", index);

const write = async (name: string, el: Parameters<typeof renderToBuffer>[0]) => {
  const out = path.join(outDir, name);
  writeFileSync(out, await renderToBuffer(el));
  console.log(out);
};
async function main() {
await write(`${bookId}-${index + 1}.pdf`, <NovelDocument book={book} readings={rows} date={date} chapterLevel={book.chapterLevel} />);
await write(
  `${bookId}-${index + 1}-repeat.pdf`,
  <NovelDocument book={book} readings={rows} date={date} chapterLevel={book.chapterLevel} done={{ sends: 3, token }} />,
);
const choices = nextBookChoices([], bookId).map((id) => NOVEL_BOOKS.find((b) => b.id === id)!);
await write(
  `${bookId}-finished.pdf`,
  <Document>
    <FinishedPage book={book} choices={choices} inboundToken="0123456789abcdef" />
  </Document>,
);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
