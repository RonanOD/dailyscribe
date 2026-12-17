import {
  formatIsoDate,
  getNovelBook,
  getOrCreateNovelProgress,
  loadNovelReadings,
  nextBookChoices,
  NOVEL_REPEAT_CAP,
  novelDoneToken,
  parseNovelConfig,
  planNovelEdition,
  recordNovelSend,
  resolveNovelPlace,
  scaleFontSizes,
  type Asset,
  type NovelBlock,
  type NovelBook,
  type NovelReading,
  type RunContext,
  type ServicePlugin,
} from "@dailyscribe/core";
import { Fragment } from "react";
import { Document, Link, Page, Rect, StyleSheet, Svg, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { DndFieldBox } from "@/lib/dnd/layout";
import { APP_URL, NOVEL_DONE_BOX, NOVEL_NEXT_SLOTS } from "@/lib/novel-layout";
import { pauseNovel } from "@/lib/novel-pause";
import { SupportLine } from "./support-line";

// react-pdf's built-in Times covers WinAnsi, which the build script
// (packages/core/scripts/build-novel-data.mjs) already maps the text into.
const SERIF = "Times-Roman";

const styles = StyleSheet.create({
  page: { paddingTop: 50, paddingBottom: 60, paddingHorizontal: 60, fontFamily: SERIF, fontSize: 12.5, color: "#111111" },
  title: { fontWeight: "bold", fontSize: 22, marginBottom: 2 },
  byline: { fontSize: 11, color: "#444444", marginBottom: 2 },
  meta: { fontSize: 9.5, color: "#666666", marginBottom: 4 },
  coffee: { fontSize: 9, color: "#888888", marginBottom: 6 },
  rule: { borderBottomWidth: 0.6, borderBottomColor: "#999999", marginTop: 6, marginBottom: 14 },
  continued: { fontStyle: "italic", fontSize: 10.5, color: "#555555", marginBottom: 10 },
  chapter: { fontWeight: "bold", fontSize: 15, textAlign: "center", marginTop: 14, marginBottom: 12 },
  subhead: { fontWeight: "bold", fontSize: 12.5, textAlign: "center", marginTop: 10, marginBottom: 8 },
  p: { lineHeight: 1.38, textAlign: "justify", marginBottom: 4, textIndent: 16 },
  pFirst: { lineHeight: 1.38, textAlign: "justify", marginBottom: 4 },
  quote: { lineHeight: 1.4, marginLeft: 24, marginRight: 24, marginBottom: 6, fontSize: 11.5 },
  verse: { marginLeft: 36, marginTop: 4, marginBottom: 8 },
  verseLine: { lineHeight: 1.35, fontSize: 11.5 },
  sceneBreak: { textAlign: "center", marginVertical: 8, color: "#666666" },
  endNote: { fontStyle: "italic", fontSize: 10.5, color: "#555555", textAlign: "center", marginTop: 18 },
  footer: { position: "absolute", bottom: 24, left: 60, right: 60, fontSize: 8, color: "#888888", textAlign: "center" },
  footerRef: { position: "absolute", bottom: 12, left: 60, right: 60, fontSize: 7, color: "#aaaaaa", textAlign: "center" },
  formTitle: { fontWeight: "bold", fontSize: 20, marginBottom: 8 },
  formText: { fontSize: 12, lineHeight: 1.45, marginBottom: 8 },
  formSmall: { fontSize: 10, color: "#555555", lineHeight: 1.4 },
  link: { color: "#8a1c1c" },
});

function Inline({ runs }: { runs: ([string] | [string, 1])[] }) {
  return (
    <>
      {runs.map(([t, i], n) =>
        i ? (
          <Text key={n} style={{ fontStyle: "italic" }}>
            {t}
          </Text>
        ) : (
          t
        ),
      )}
    </>
  );
}

type NovelStyles = typeof styles;

function Blocks({ blocks, chapterLevel, styles }: { blocks: NovelBlock[]; chapterLevel: number; styles: NovelStyles }) {
  let afterBreak = true;
  return (
    <>
      {blocks.map((b, i) => {
        if (b.k === "h") {
          afterBreak = true;
          return (
            <Text key={i} style={b.lv <= chapterLevel ? styles.chapter : styles.subhead} minPresenceAhead={60}>
              {b.t}
            </Text>
          );
        }
        if (b.k === "br") {
          afterBreak = true;
          return (
            <Text key={i} style={styles.sceneBreak}>
              *{"   "}*{"   "}*
            </Text>
          );
        }
        if (b.k === "v") {
          afterBreak = false;
          return (
            <View key={i} style={styles.verse}>
              {b.l.map((line, n) => (
                <Text key={n} style={styles.verseLine}>
                  {line || " "}
                </Text>
              ))}
            </View>
          );
        }
        const first = afterBreak;
        afterBreak = false;
        return (
          <Text key={i} style={b.q ? styles.quote : first ? styles.pFirst : styles.p}>
            <Inline runs={b.r} />
          </Text>
        );
      })}
    </>
  );
}

function Checkbox({ field }: { field: DndFieldBox }) {
  return (
    <Svg
      style={{ position: "absolute", top: field.top, left: field.left }}
      width={field.width}
      height={field.height}
      viewBox={`0 0 ${field.width} ${field.height}`}
    >
      <Rect x={0.5} y={0.5} width={field.width - 1} height={field.height - 1} fill="none" stroke="#222222" strokeWidth={1.4} />
    </Svg>
  );
}

function Footer({ book, digest }: { book: NovelBook; digest?: boolean }) {
  return (
    <Text
      style={styles.footer}
      fixed
      render={({ pageNumber, totalPages }) =>
        `Delivered by Daily Scribe · ${book.title}: Standard Ebooks edition, public domain${digest ? "" : ` · Page ${pageNumber} of ${totalPages}`}`
      }
    />
  );
}

const dateLabel = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(date);

/** The "Done" page that ends a repeat-mode reading. Its ref routes a ticked,
 *  mailed-back copy to the inbound webhook. */
function DonePage({ book, start, count, sends, token }: { book: NovelBook; start: number; count: number; sends: number; token: string }) {
  const label = count > 1 ? `readings ${start + 1} and ${start + 2}` : `reading ${start + 1}`;
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.formTitle}>Finished today’s reading?</Text>
      <Text style={styles.formText}>
        This is {label} of {book.readings} of {book.title}. It comes back each day until you tell us you’ve read it
        {sends > 1 ? ` (day ${sends} of ${NOVEL_REPEAT_CAP}; after that the book pauses until you pick it up again)` : ""}.
      </Text>
      <Text style={styles.formSmall}>Tick the box and email this page to my@dailyscribe.ca.</Text>
      <Checkbox field={NOVEL_DONE_BOX} />
      <Text style={{ position: "absolute", top: NOVEL_DONE_BOX.top + 2, left: NOVEL_DONE_BOX.left + 34, fontSize: 14, fontWeight: "bold" }}>
        Done. Send me the next reading.
      </Text>
      <View style={{ position: "absolute", top: NOVEL_DONE_BOX.top + 60, left: 60, right: 60 }}>
        <Text style={styles.formSmall}>
          Reading on a phone or computer instead?{" "}
          <Link src={`${APP_URL}/novel/done?t=${token}`} style={styles.link}>
            Mark it as read here
          </Link>
          .
        </Text>
      </View>
      <Text style={styles.footerRef} fixed>{`Ref: dailyscribe:novel:${token}`}</Text>
    </Page>
  );
}

/** Sent once, the day after the last reading: pick the next book. */
export function FinishedPage({ book, choices, inboundToken }: { book: NovelBook; choices: NovelBook[]; inboundToken: string }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.formTitle}>You finished {book.title}.</Text>
      <Text style={styles.formText}>
        {book.readings} readings, {book.words.toLocaleString("en-CA")} words. Well done. What would you like to read next?
      </Text>
      <Text style={styles.formSmall}>
        Tick one and email this page to my@dailyscribe.ca, or choose any book on your dashboard. Until you pick one, no new
        readings arrive.
      </Text>
      {choices.slice(0, NOVEL_NEXT_SLOTS.length).map((c, i) => {
        const slot = NOVEL_NEXT_SLOTS[i];
        return (
          <Fragment key={c.id}>
            <Checkbox field={slot} />
            <Text style={{ position: "absolute", top: slot.top + 1, left: slot.left + 28, fontSize: 13 }}>
              {c.title}
              <Text style={{ color: "#666666", fontSize: 10.5 }}>
                {"  "}
                {c.author} · {c.readings} days
              </Text>
            </Text>
          </Fragment>
        );
      })}
      <View style={{ position: "absolute", top: NOVEL_NEXT_SLOTS[NOVEL_NEXT_SLOTS.length - 1].top + 50, left: 60, right: 60 }}>
        <Text style={styles.formSmall}>
          <Link src={`${APP_URL}/dashboard?tab=novel`} style={styles.link}>
            See the whole shelf on your dashboard
          </Link>
          .
        </Text>
      </View>
      <Text style={styles.footerRef} fixed>{`Ref: dailyscribe:novelnext:${inboundToken}`}</Text>
    </Page>
  );
}

export function NovelDocument(props: {
  book: NovelBook;
  readings: NovelReading[];
  date: Date;
  chapterLevel: number;
  digest?: boolean;
  done?: { sends: number; token: string };
  /** Text size multiplier for the reading itself. The Done page keeps its
   *  fixed layout, since the mail-back reader finds its box by position. */
  textScale?: number;
}) {
  const { book, readings, date, digest } = props;
  const s = scaleFontSizes(styles, props.textScale ?? 1);
  const first = readings[0];
  const last = readings[readings.length - 1];
  const opensOnHeading = first.blocks[0]?.k === "h";
  const isEnd = last.index === book.readings - 1;
  const label = readings.length > 1 ? `Readings ${first.index + 1}-${last.index + 1}` : `Reading ${first.index + 1}`;
  return (
    <Document title={`${book.title} — ${formatIsoDate(date)}`} author="Daily Scribe">
      <Page size="A4" style={s.page} wrap>
        <Text style={s.title}>{book.title}</Text>
        <Text style={s.byline}>
          {book.author}
          {book.translator ? `, translated by ${book.translator}` : ""}
        </Text>
        <Text style={s.meta}>
          {dateLabel(date)} · {label} of {book.readings} · about {Math.round(readings.reduce((n, r) => n + r.words, 0) / 250)} minutes
        </Text>
        {!digest && (
          <SupportLine style={s.coffee} />
        )}
        <View style={s.rule} />
        {!opensOnHeading && first.heading && <Text style={s.continued}>Continuing {first.heading}</Text>}
        {readings.map((r) => (
          <Blocks key={r.index} blocks={r.blocks} chapterLevel={props.chapterLevel} styles={s} />
        ))}
        <Text style={s.endNote}>{isEnd ? "The End." : props.done ? "Continued once you mark this reading done." : "Continued tomorrow."}</Text>
        <Footer book={book} digest={digest} />
      </Page>
      {props.done && (
        <DonePage book={book} start={first.index} count={readings.length} sends={props.done.sends} token={props.done.token} />
      )}
    </Document>
  );
}

export const novelPlugin: ServicePlugin = {
  id: "novel",
  label: "Classic Novel",
  async run(ctx: RunContext): Promise<Asset[]> {
    const config = parseNovelConfig(ctx.config);
    const book = getNovelBook(config.bookId);
    if (!book) throw new Error(`Unknown book: ${config.bookId}`);
    const progress = await getOrCreateNovelProgress(ctx.userId);
    const date = formatIsoDate(ctx.date);
    const place = await resolveNovelPlace(progress, book.id);
    const plan = planNovelEdition({ config, place, total: book.readings, last: progress.last, date, preview: ctx.preview });

    if (plan.kind === "nothing") return [];
    if (plan.kind === "pause") {
      await pauseNovel(ctx.userId, book);
      return [];
    }

    let bytes: Buffer;
    if (plan.kind === "finished") {
      const choiceIds = plan.same && progress.nextChoices ? progress.nextChoices : nextBookChoices(progress.finished, book.id);
      const choices = choiceIds.map((id) => getNovelBook(id)).filter((b): b is NovelBook => Boolean(b));
      bytes = await renderToBuffer(
        <Document title={`${book.title} — finished`} author="Daily Scribe">
          <FinishedPage book={book} choices={choices} inboundToken={progress.inboundToken} />
        </Document>,
      );
    } else {
      const readings = await loadNovelReadings(book.id, plan.start, plan.count);
      const done = config.mode === "repeat" ? { sends: plan.sends, token: novelDoneToken(progress.inboundToken, plan.start) } : undefined;
      bytes = await renderToBuffer(
        <NovelDocument book={book} readings={readings} date={ctx.date} chapterLevel={book.chapterLevel} digest={ctx.digest} done={done} textScale={ctx.textScale} />,
      );
    }

    // Only after the PDF exists, so a render failure never skips a reading.
    if (!ctx.preview) await recordNovelSend(ctx.userId, book.id, plan, date);
    return [{ filename: `${book.id}-${date}.pdf`, contentType: "application/pdf", bytes }];
  },
};
