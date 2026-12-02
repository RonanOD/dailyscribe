import {
  collections,
  getNovelBook,
  markNovelReadingDone,
  parseNovelDoneToken,
} from "@dailyscribe/core";
import { readCheckboxes } from "@/lib/dnd/mark-reader";
import { rasterizePage } from "@/lib/dnd/rasterize";
import { NOVEL_DONE_BOX, NOVEL_NEXT_SLOTS } from "@/lib/novel-layout";

/**
 * Mail-back for the classic novel. No AI involved: both pages carry fixed
 * checkboxes (lib/novel-layout.ts), read by pixel darkness like DnD's.
 * `pdfBytes` holds only the pages carrying this ref (the webhook trims them).
 */

/** Any page with the Done box ticked marks that reading done. */
export async function handleNovelDone(pdfBytes: Buffer, token: string, pageCount: number): Promise<string> {
  const parsed = parseNovelDoneToken(token);
  if (!parsed) return "bad token";
  for (let i = 0; i < pageCount; i++) {
    const raster = await rasterizePage(pdfBytes, i);
    const [done] = readCheckboxes(raster, [NOVEL_DONE_BOX], { inkCheck: true });
    if (!done.marked) continue;
    const res = await markNovelReadingDone(parsed.inboundToken, parsed.start);
    return res.ok ? `done: ${res.bookId} now at ${res.next}/${res.total}` : `ignored: ${res.reason}`;
  }
  return "no tick";
}

/** The first ticked book on the "What's next" page becomes the current book. */
export async function handleNovelNext(pdfBytes: Buffer, inboundToken: string, pageCount: number): Promise<string> {
  const { novelProgress, subscriptions } = await collections();
  const progress = await novelProgress.findOne({ inboundToken });
  if (!progress?.nextChoices?.length) return "no choices on record";
  for (let i = 0; i < pageCount; i++) {
    const raster = await rasterizePage(pdfBytes, i);
    const reads = readCheckboxes(raster, NOVEL_NEXT_SLOTS.slice(0, progress.nextChoices.length), { inkCheck: true });
    const picked = reads.findIndex((r) => r.marked);
    if (picked < 0) continue;
    const bookId = progress.nextChoices[picked];
    if (!getNovelBook(bookId)) return `unknown book ${bookId}`;
    await subscriptions.updateOne({ userId: progress.userId, service: "novel" }, { $set: { "config.bookId": bookId } });
    await novelProgress.updateOne({ _id: progress._id }, { $unset: { nextChoices: "" }, $set: { updatedAt: new Date() } });
    return `next book: ${bookId}`;
  }
  return "no tick";
}
