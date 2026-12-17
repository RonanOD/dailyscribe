import { PDFDocument, PDFHexString, PDFName, StandardFonts, rgb } from "pdf-lib";
import type { Asset } from "../plugins/index";

/**
 * Combine several already-rendered PDF assets into one, preserving each
 * source's pages (and their content, e.g. footer text) verbatim and in
 * order. Used to bundle multiple services' PDFs into a single digest email.
 */
export async function mergePdfAssets(assets: Asset[], filename: string): Promise<Asset> {
  if (assets.length === 0) {
    throw new Error("mergePdfAssets: no assets to merge");
  }

  const merged = await PDFDocument.create();
  for (const asset of assets) {
    const source = await PDFDocument.load(asset.bytes);
    const pages = await merged.copyPages(source, source.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }

  return {
    filename,
    contentType: "application/pdf",
    bytes: Buffer.from(await merged.save()),
  };
}

/**
 * Inverse of mergePdfAssets: pull a subset of pages (0-based indices) out of
 * a PDF into a new, standalone document. Used to trim a mailed-back digest
 * PDF down to just the pages belonging to the service that's processing it,
 * so unrelated pages (e.g. other bundled services' content) aren't stored or
 * sent to a grading model along with it.
 */
export async function extractPdfPages(bytes: Buffer, pageIndices: number[]): Promise<Buffer> {
  const source = await PDFDocument.load(bytes);
  const trimmed = await PDFDocument.create();
  const pages = await trimmed.copyPages(source, pageIndices);
  for (const page of pages) trimmed.addPage(page);
  return Buffer.from(await trimmed.save());
}

/** Page count of a PDF, without keeping the parsed document around. */
export async function getPdfPageCount(bytes: Buffer): Promise<number> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPageCount();
}

/** A digest's bundled section: one member service's already-rendered PDF, labeled for the TOC. */
export interface DigestSection {
  label: string;
  asset: Asset;
}

/**
 * Assembles a digest: a pre-rendered cover+TOC asset (page 1 = cover, page 2
 * = table of contents) followed by each section's pages, then wires the
 * TOC's rows as tappable "go to page" links pointing at each section's
 * first page in the assembled document. `tocLinkRects` gives each row's
 * clickable rectangle (PDF points, page-2 origin bottom-left), in the same
 * order as `sections` — the cover renderer owns the TOC layout, so it's the
 * only place that knows where each row actually lands on the page. Also
 * writes a matching PDF outline (bookmarks) — one entry per section — so
 * e-readers that build their own Contents view from /Outlines rather than
 * in-page links (Kindle, reMarkable) can still navigate the digest.
 *
 * `opts.front` is placed before the cover, e.g. a "What's new" page; it shifts
 * the TOC to page 2 + its page count, and isn't listed in the TOC itself.
 */
export async function assembleDigestPdf(
  cover: Asset,
  sections: DigestSection[],
  tocLinkRects: [number, number, number, number][],
  filename: string,
  opts: { front?: Asset } = {},
): Promise<Asset> {
  const merged = await PDFDocument.create();

  if (opts.front) {
    const frontDoc = await PDFDocument.load(opts.front.bytes);
    for (const page of await merged.copyPages(frontDoc, frontDoc.getPageIndices())) merged.addPage(page);
  }
  const tocPageIndex = merged.getPageCount() + 1;

  const coverDoc = await PDFDocument.load(cover.bytes);
  const coverPages = await merged.copyPages(coverDoc, coverDoc.getPageIndices());
  for (const page of coverPages) merged.addPage(page);

  const sectionStartIndices: number[] = [];
  for (const { asset } of sections) {
    sectionStartIndices.push(merged.getPageCount());
    const source = await PDFDocument.load(asset.bytes);
    const pages = await merged.copyPages(source, source.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }

  // pdf-lib has no high-level "add link" helper, so each TOC row's link is
  // built as a raw Link annotation on the TOC page (the cover's second page).
  const tocPage = merged.getPage(tocPageIndex);
  const annots = (tocPage.node.Annots()?.asArray() ?? []).slice();
  for (let i = 0; i < sections.length; i++) {
    const targetPage = merged.getPage(sectionStartIndices[i]);
    const linkRef = merged.context.register(
      merged.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: tocLinkRects[i],
        Border: [0, 0, 0],
        Dest: [targetPage.ref, "Fit"],
      }),
    );
    annots.push(linkRef);
  }
  tocPage.node.set(PDFName.of("Annots"), merged.context.obj(annots));

  // Outline (bookmark) entries mirror the TOC rows above, one per section,
  // pointing at the same first-page refs. Kindle and reMarkable build their
  // own "Go To"/Contents navigation from the document's /Outlines tree, not
  // from in-page Link annotations — without this, the TOC rows above are
  // only tappable once you're already looking at page 2, with no entry
  // point from the device's own navigation UI.
  if (sections.length > 0) {
    const outlineRootRef = merged.context.nextRef();
    const itemRefs = sections.map(() => merged.context.nextRef());
    sections.forEach((section, i) => {
      const targetPage = merged.getPage(sectionStartIndices[i]);
      merged.context.assign(
        itemRefs[i],
        merged.context.obj({
          Title: PDFHexString.fromText(section.label),
          Parent: outlineRootRef,
          Prev: i > 0 ? itemRefs[i - 1] : undefined,
          Next: i < itemRefs.length - 1 ? itemRefs[i + 1] : undefined,
          Dest: [targetPage.ref, "Fit"],
        }),
      );
    });
    merged.context.assign(
      outlineRootRef,
      merged.context.obj({
        Type: "Outlines",
        First: itemRefs[0],
        Last: itemRefs[itemRefs.length - 1],
        Count: itemRefs.length,
      }),
    );
    merged.catalog.set(PDFName.of("Outlines"), outlineRootRef);
    merged.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  }

  // A back-to-contents button, bottom-left, on every page after the TOC: not
  // on the cover (or a front page before it; no reason to jump anywhere from
  // them) nor the TOC page itself (already there). Top-left was tried first, but on a Kindle Scribe
  // a tap that high on the screen opens the device's own reading toolbar
  // before it ever reaches the PDF's link annotation — bottom-left doesn't
  // collide with that. A drawn label + a Link annotation over it (same
  // raw-annotation technique as the TOC rows above) so it's tappable back to
  // page 2. Sized as a proper labelled button (not a lone glyph) and inset
  // well off the corner — a bare "‹" at the trim edge read as too small and
  // too easy to miss on-device. "‹" (Windows-1252 0x8B) rather than a unicode
  // arrow like → because the standard Helvetica WinAnsi encoding can't render
  // most arrow glyphs but does have this one; "Contents" is plain ASCII.
  const backFont = await merged.embedFont(StandardFonts.HelveticaBold);
  const pageNumFont = await merged.embedFont(StandardFonts.Helvetica);
  const BACK_LABEL = "‹  Contents";
  // Kept small and low (Dec 2026): at 14pt, 50pt off the corner, it sat over
  // the last lines of text on full pages. Its box now ends ~40pt up, below
  // every renderer's bottom padding.
  const BACK_FONT_SIZE = 10.5;
  const MARGIN = 24; // bottom-right page-number label
  const BACK_INSET = 24; // back button, same distance from the edge as the page number
  const BACK_PAD_X = 10;
  const BACK_PAD_Y = 5;
  const PAGE_NUM_FONT_SIZE = 8;
  const totalPages = merged.getPageCount();
  for (let i = tocPageIndex + 1; i < totalPages; i++) {
    const page = merged.getPage(i);
    const { width } = page.getSize();
    const x = BACK_INSET;
    const y = BACK_INSET;
    const textWidth = backFont.widthOfTextAtSize(BACK_LABEL, BACK_FONT_SIZE);
    const box: [number, number, number, number] = [
      x - BACK_PAD_X,
      y - BACK_PAD_Y,
      x + textWidth + BACK_PAD_X,
      y + BACK_FONT_SIZE + BACK_PAD_Y,
    ];
    page.drawRectangle({
      x: box[0],
      y: box[1],
      width: box[2] - box[0],
      height: box[3] - box[1],
      borderColor: rgb(0.55, 0.55, 0.55),
      borderWidth: 0.75,
      color: rgb(0.95, 0.95, 0.95),
    });
    page.drawText(BACK_LABEL, { x, y, size: BACK_FONT_SIZE, font: backFont, color: rgb(0.15, 0.15, 0.15) });

    const linkRef = merged.context.register(
      merged.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: box,
        Border: [0, 0, 0],
        Dest: [tocPage.ref, "Fit"],
      }),
    );
    const pageAnnots = (page.node.Annots()?.asArray() ?? []).slice();
    pageAnnots.push(linkRef);
    page.node.set(PDFName.of("Annots"), merged.context.obj(pageAnnots));

    // Each section's own PDF numbers its pages "Page N of M" relative to
    // just that section (suppressed via RunContext.digest — see the plugin
    // files) — this draws the one correct sequential number across the
    // whole assembled document instead, bottom-right.
    const pageLabel = `Page ${i + 1} of ${totalPages}`;
    const pageLabelWidth = pageNumFont.widthOfTextAtSize(pageLabel, PAGE_NUM_FONT_SIZE);
    page.drawText(pageLabel, {
      x: width - MARGIN - pageLabelWidth,
      y: MARGIN,
      size: PAGE_NUM_FONT_SIZE,
      font: pageNumFont,
      color: rgb(0.53, 0.53, 0.53),
    });
  }

  return {
    filename,
    contentType: "application/pdf",
    bytes: Buffer.from(await merged.save()),
  };
}
