#!/usr/bin/env node
/**
 * Occasional generator for the "Read a classic novel" service. Not part of the
 * app build or runtime; run manually:
 *
 *   node scripts/build-novel-data.mjs                 # every book, writes the catalog + readings file
 *   node scripts/build-novel-data.mjs --book a-christmas-carol
 *   node scripts/build-novel-data.mjs --upload        # also replace the readings in Mongo (needs MONGODB_URI)
 *
 * Source: Standard Ebooks (https://standardebooks.org), one GitHub repo per
 * book, released CC0. Standard Ebooks asks people to use those repos rather
 * than crawl its website, so this shallow-clones each repo into a cache
 * folder (default: the OS temp dir) and reads the XHTML in spine order.
 *
 * Each book is split into "readings" of about READING_WORDS words (10
 * minutes at 250 words a minute). A reading prefers to end at a chapter, then
 * a section break, then any paragraph, so a day rarely stops mid-scene. The
 * 20-minute pace sends two readings a day, so there is one split for both.
 *
 * Output:
 *  - src/data/novels.json: the catalog (title, author, reading count), small
 *    and committed, so the dashboard can list books without a DB call.
 *  - <out>/novel-readings.ndjson: every reading, one JSON object a line. Too
 *    big to bundle (about 17 MB for the full list), so --upload writes it to
 *    the `novelReadings` collection instead.
 *
 * Each book's `version` is its Standard Ebooks commit. A user's place is kept
 * as a word offset as well as a reading index, so a re-split after an
 * upstream fix keeps them at the same spot in the text.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Parser } from "htmlparser2";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.join(__dirname, "../src/data/novels.json");

export const READING_WORDS = 2500;

/**
 * The starting catalog, short to long. `files` limits a collection repo to
 * one work (Heart of Darkness lives in Conrad's short fiction).
 */
const BOOKS = [
  { id: "the-art-of-war", repo: "sun-tzu_the-art-of-war_lionel-giles" },
  { id: "castle-rackrent", repo: "maria-edgeworth_castle-rackrent" },
  { id: "a-christmas-carol", repo: "charles-dickens_a-christmas-carol" },
  { id: "alices-adventures-in-wonderland", repo: "lewis-carroll_alices-adventures-in-wonderland_john-tenniel" },
  { id: "dr-jekyll-and-mr-hyde", repo: "robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde" },
  { id: "the-time-machine", repo: "h-g-wells_the-time-machine" },
  { id: "the-call-of-the-wild", repo: "jack-london_the-call-of-the-wild" },
  {
    id: "heart-of-darkness",
    repo: "joseph-conrad_short-fiction",
    files: ["heart-of-darkness.xhtml"],
    title: "Heart of Darkness",
  },
  { id: "the-wonderful-wizard-of-oz", repo: "l-frank-baum_the-wonderful-wizard-of-oz" },
  { id: "meditations", repo: "marcus-aurelius_meditations_george-long" },
  { id: "the-great-gatsby", repo: "f-scott-fitzgerald_the-great-gatsby" },
  { id: "the-hound-of-the-baskervilles", repo: "arthur-conan-doyle_the-hound-of-the-baskervilles" },
  { id: "mrs-dalloway", repo: "virginia-woolf_mrs-dalloway" },
  { id: "treasure-island", repo: "robert-louis-stevenson_treasure-island" },
  { id: "sunshine-sketches-of-a-little-town", repo: "stephen-leacock_sunshine-sketches-of-a-little-town" },
  { id: "frankenstein", repo: "mary-shelley_frankenstein" },
  { id: "the-picture-of-dorian-gray", repo: "oscar-wilde_the-picture-of-dorian-gray" },
  { id: "around-the-world-in-eighty-days", repo: "jules-verne_around-the-world-in-eighty-days_george-makepeace-towle" },
  { id: "anne-of-green-gables", repo: "l-m-montgomery_anne-of-green-gables" },
  { id: "the-adventures-of-sherlock-holmes", repo: "arthur-conan-doyle_the-adventures-of-sherlock-holmes" },
  { id: "walden", repo: "henry-david-thoreau_walden" },
  { id: "pride-and-prejudice", repo: "jane-austen_pride-and-prejudice" },
  { id: "dracula", repo: "bram-stoker_dracula" },
  { id: "jane-eyre", repo: "charlotte-bronte_jane-eyre" },
  { id: "little-women", repo: "louisa-may-alcott_little-women" },
  { id: "moby-dick", repo: "herman-melville_moby-dick" },
  { id: "the-count-of-monte-cristo", repo: "alexandre-dumas_the-count-of-monte-cristo_chapman-and-hall" },
];

function parseArgs(argv) {
  const args = { book: null, upload: false, out: null, cache: path.join(os.tmpdir(), "dailyscribe-standardebooks") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--book") args.book = argv[++i];
    else if (a === "--upload") args.upload = true;
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--cache") args.cache = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  args.out ??= args.cache;
  return args;
}

/** Shallow clone (or reuse) a Standard Ebooks repo; returns its dir and HEAD sha. */
function fetchRepo(cacheDir, repo) {
  const dir = path.join(cacheDir, repo);
  if (!existsSync(dir)) {
    mkdirSync(cacheDir, { recursive: true });
    for (let attempt = 1; ; attempt++) {
      try {
        execFileSync("git", ["clone", "-q", "--depth", "1", `https://github.com/standardebooks/${repo}.git`, dir], {
          stdio: "inherit",
          timeout: 120_000,
        });
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
        console.warn(`clone of ${repo} failed (attempt ${attempt}), retrying`);
        execFileSync("rm", ["-rf", dir]);
      }
    }
  }
  const sha = execFileSync("git", ["-C", dir, "rev-parse", "--short=10", "HEAD"]).toString().trim();
  return { dir, sha };
}

// ---------------------------------------------------------------------------
// Text clean-up. The PDF uses react-pdf's built-in Times, which covers
// WinAnsi (Latin-1 plus curly quotes, dashes, ellipsis, Œ/œ). Standard Ebooks
// uses a few typographic characters outside that; map or drop them, and
// report anything else so a new book's odd glyph is noticed at build time.

const CHAR_MAP = new Map([
  ["⁠", ""], // word joiner (SE puts one before every em dash)
  [" ", ""], // hair space
  ["​", ""],
  ["﻿", ""],
  ["­", ""], // soft hyphen
  [" ", " "], // thin space
  [" ", " "],
  [" ", " "],
  [" ", " "],
  ["‑", "-"], // non-breaking hyphen
  ["‒", "–"],
  ["―", "—"],
  ["⸺", "——"], // two-em dash
  ["⸻", "———"],
  ["′", "’"], // prime
  ["″", "”"],
  ["⅓", "1/3"],
  ["⅔", "2/3"],
  ["⅛", "1/8"],
  ["⅕", "1/5"],
  ["№", "No."],
  ["•", "•"],
  ["ā", "a"],
  ["ē", "e"],
  ["ī", "i"],
  ["ō", "o"],
  ["ū", "u"],
  ["ă", "a"],
  ["∨", "v"],
  ["ʽ", "‘"], // reversed comma (Art of War)
]);
// The odd Greek word (Meditations, Walden, Monte Cristo): transliterate,
// after accents are stripped below.
const GREEK = {
  α: "a", β: "b", γ: "g", δ: "d", ε: "e", ζ: "z", η: "e", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m",
  ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "ph", χ: "ch", ψ: "ps", ω: "o",
};
for (const [lower, latin] of Object.entries(GREEK)) {
  CHAR_MAP.set(lower, latin);
  CHAR_MAP.set(lower.toUpperCase(), latin[0].toUpperCase() + latin.slice(1));
}
const WINANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const unknownChars = new Map();

function cleanText(s, bookId) {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    if (CHAR_MAP.has(ch)) {
      out += CHAR_MAP.get(ch);
      continue;
    }
    const code = ch.codePointAt(0);
    if ((code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA.has(ch) || ch === "\n") {
      out += ch;
      continue;
    }
    // Strip combining marks left over from decomposing an accented letter.
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (base.length === 1 && CHAR_MAP.has(base)) {
      out += CHAR_MAP.get(base);
      continue;
    }
    if (base && base !== ch && [...base].every((c) => c.codePointAt(0) < 0x100)) {
      out += base;
      continue;
    }
    const key = `${bookId}:${ch} U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    unknownChars.set(key, (unknownChars.get(key) ?? 0) + 1);
    out += "?";
  }
  return out;
}

// ---------------------------------------------------------------------------
// XHTML → blocks. A block is one of:
//   { k: "h", t: "Stave I: Marley’s Ghost", lv: 2 }   heading (chapter = the shallowest level in the book)
//   { k: "p", r: [["text"], ["italic", 1]], q?: 1 }   paragraph (q = inside a blockquote)
//   { k: "v", l: ["line", "  indented line"] }        verse
//   { k: "br" }                                      scene break (<hr/>)

const SKIP_TAGS = new Set(["head", "script", "style", "img", "figure", "table", "nav"]);

function epubTypes(attribs) {
  return (attribs["epub:type"] ?? "").split(/\s+/).filter(Boolean);
}

/** Parse one XHTML file. Returns [] for front/back matter. */
function parseXhtml(xml, bookId, { forceBody = false } = {}) {
  const blocks = [];
  let isBody = forceBody;
  let skipDepth = 0; // inside an element we don't render
  let headingDepth = 0; // inside h1-h6 or hgroup
  let headingParts = [];
  let headingLevel = 2;
  let curText = null; // text being gathered for the current p / heading part
  let runs = null; // current paragraph's runs
  let italicDepth = 0;
  let quoteDepth = 0;
  let verse = null; // lines of the current poem
  let verseLine = null;
  let sectionDepth = 0;
  const stack = [];

  const flushRun = (text) => {
    if (!text) return;
    const italic = italicDepth > 0 ? 1 : 0;
    const last = runs[runs.length - 1];
    if (last && (last[1] ?? 0) === italic) last[0] += text;
    else runs.push(italic ? [text, 1] : [text]);
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const types = epubTypes(attribs);
        stack.push({ name, types });
        if (name === "body") {
          if (types.includes("bodymatter")) isBody = true;
          return;
        }
        if (skipDepth > 0 || SKIP_TAGS.has(name) || types.includes("noteref") || types.includes("z3998:pagebreak")) {
          skipDepth++;
          return;
        }
        if (name === "section" || name === "article") sectionDepth++;
        if (name === "hgroup" || /^h[1-6]$/.test(name)) {
          if (headingDepth === 0) {
            headingParts = [];
            headingLevel = name === "hgroup" ? 2 : Number(name[1]);
          }
          headingDepth++;
          if (/^h[1-6]$/.test(name) && headingDepth === 1) headingLevel = Number(name[1]);
          curText = "";
          return;
        }
        if (headingDepth > 0) {
          if (name === "p" || name === "span") curText ??= "";
          return;
        }
        if (name === "blockquote") {
          quoteDepth++;
          if (types.includes("z3998:poem") || types.includes("z3998:song") || types.includes("z3998:verse")) {
            verse = [];
          }
          return;
        }
        if (verse) {
          if (name === "span" && stack.length >= 2 && stack[stack.length - 2].name === "p") {
            const indent = /\bi(\d)\b/.exec(attribs.class ?? "");
            verseLine = { text: indent ? "   ".repeat(Number(indent[1])) : "" };
          }
          if (name === "br") {
            /* line break between spans; spans already end lines */
          }
          return;
        }
        if (name === "p") {
          runs = [];
          return;
        }
        if (name === "i" || name === "em" || (name === "span" && types.some((t) => t.includes("foreign")))) {
          italicDepth++;
          return;
        }
        if (name === "br" && runs) {
          flushRun("\n");
          return;
        }
        if (name === "hr" && isBody) {
          if (blocks.length && blocks[blocks.length - 1].k !== "br" && blocks[blocks.length - 1].k !== "h") {
            blocks.push({ k: "br" });
          }
        }
      },
      ontext(text) {
        if (!isBody || skipDepth > 0) return;
        const t = text.replace(/[\t\n\r]+/g, " ");
        if (headingDepth > 0) {
          curText = (curText ?? "") + t;
          return;
        }
        if (verse && verseLine) {
          verseLine.text += t;
          return;
        }
        if (runs) flushRun(t);
      },
      onclosetag(name) {
        const top = stack.pop();
        if (name === "body") return;
        if (skipDepth > 0) {
          skipDepth--;
          return;
        }
        if (name === "section" || name === "article") sectionDepth--;
        if (headingDepth > 0) {
          if (name === "p" || name === "span" || /^h[1-6]$/.test(name)) {
            const part = (curText ?? "").replace(/\s+/g, " ").trim();
            if (part && (name !== "span" || top)) {
              // Spans inside an h2 ("Stave" + "I") join with a space; the
              // h2 and its title <p> join with a colon below.
              if (name === "span") headingParts.push({ text: part, inline: true });
              else if (curText !== null) headingParts.push({ text: part, inline: false });
            }
            curText = "";
          }
          if (name === "hgroup" || /^h[1-6]$/.test(name)) {
            headingDepth--;
            if (headingDepth === 0) {
              // Collapse spans: consecutive inline parts form one segment.
              const segs = [];
              let cur = "";
              for (const p of headingParts) {
                if (p.inline) cur = cur ? `${cur} ${p.text}` : p.text;
                else {
                  if (cur) {
                    segs.push(cur);
                    cur = "";
                  }
                  segs.push(p.text);
                }
              }
              if (cur) segs.push(cur);
              const unique = segs.filter((s, i) => s && segs.indexOf(s) === i);
              const t = cleanText(unique.join(": "), bookId);
              if (isBody && t) blocks.push({ k: "h", t, lv: headingLevel + sectionDepth });
            }
          }
          return;
        }
        if (name === "blockquote") {
          quoteDepth--;
          if (verse && quoteDepth === 0) {
            if (isBody && verse.some((l) => l.trim())) blocks.push({ k: "v", l: verse.map((l) => cleanText(l, bookId)) });
            verse = null;
          }
          return;
        }
        if (verse) {
          if (name === "span" && verseLine) {
            verse.push(verseLine.text.replace(/\s+/g, " ").replace(/^ /, ""));
            verseLine = null;
          }
          if (name === "p" && verse.length) verse.push(""); // stanza gap
          return;
        }
        if (name === "i" || name === "em" || (name === "span" && top?.types.some((t) => t.includes("foreign")))) {
          italicDepth = Math.max(0, italicDepth - 1);
          return;
        }
        if (name === "p" && runs) {
          const cleaned = runs
            .map(([t, i]) => [cleanText(t.replace(/ +/g, " "), bookId), i])
            .filter(([t]) => t.length > 0);
          if (cleaned.length) {
            cleaned[0][0] = cleaned[0][0].replace(/^\s+/, "");
            const last = cleaned[cleaned.length - 1];
            last[0] = last[0].replace(/\s+$/, "");
            const r = cleaned.filter(([t]) => t.length > 0).map(([t, i]) => (i ? [t, 1] : [t]));
            if (r.length && isBody) blocks.push(quoteDepth > 0 ? { k: "p", r, q: 1 } : { k: "p", r });
          }
          runs = null;
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.write(xml);
  parser.end();
  // Trim trailing blank verse lines.
  for (const b of blocks) if (b.k === "v") while (b.l.length && b.l[b.l.length - 1] === "") b.l.pop();
  return blocks;
}

function spineFiles(repoDir) {
  const opf = readFileSync(path.join(repoDir, "src/epub/content.opf"), "utf8");
  const manifest = new Map();
  for (const m of opf.matchAll(/<item [^>]*id="([^"]+)"[^>]*href="([^"]+)"/g)) manifest.set(m[1], m[2]);
  for (const m of opf.matchAll(/<item [^>]*href="([^"]+)"[^>]*id="([^"]+)"/g)) manifest.set(m[2], m[1]);
  const files = [];
  for (const m of opf.matchAll(/<itemref [^>]*idref="([^"]+)"/g)) {
    const href = manifest.get(m[1]);
    if (href && href.startsWith("text/")) files.push(href.slice("text/".length));
  }
  const title = /<dc:title id="title">([^<]+)<\/dc:title>/.exec(opf)?.[1];
  const author = /<dc:creator id="author">([^<]+)<\/dc:creator>/.exec(opf)?.[1];
  const translator = /<dc:contributor id="translator">([^<]+)<\/dc:contributor>/.exec(opf)?.[1];
  return { files, title, author, translator };
}

function blockWords(b) {
  const text = b.k === "p" ? b.r.map((r) => r[0]).join("") : b.k === "v" ? b.l.join(" ") : b.k === "h" ? b.t : "";
  return text.split(/\s+/).filter(Boolean).length;
}

/** The heading level chapters use: the most common one (shallowest on a tie),
 *  so a book with a few "Part" headings over many chapters splits by chapter. */
function chapterLevelOf(blocks) {
  const counts = new Map();
  for (const b of blocks) if (b.k === "h") counts.set(b.lv, (counts.get(b.lv) ?? 0) + 1);
  let best = 99;
  let bestCount = 0;
  for (const [lv, n] of counts) if (n > bestCount || (n === bestCount && lv < best)) [best, bestCount] = [lv, n];
  return best;
}

/**
 * Split a book's blocks into readings of about `target` words, lined up with
 * its chapters:
 *  - A chapter of W words becomes round(W / target) readings, cut near even
 *    points. A cut prefers a sub-heading or scene break within 15% of the
 *    target of that point, else the nearest paragraph.
 *  - Short chapters (and the pieces of long ones) then join the next while
 *    the reading is under 75% of the target and the pair stays within 130%.
 */
export function splitReadings(blocks, target = READING_WORDS) {
  const chapterLevel = chapterLevelOf(blocks);
  const isChapter = (b) => b.k === "h" && b.lv <= chapterLevel;

  // 1. Chapters: cut before each chapter heading (a run of headings, like
  //    "Part I" then "Chapter 1", stays together).
  const chapters = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const startsNew = isChapter(b) && !(i > 0 && blocks[i - 1].k === "h");
    if (chapters.length === 0 || startsNew) chapters.push([]);
    chapters[chapters.length - 1].push(b);
  }

  // 2. Long chapters: cut into near-even pieces.
  const pieces = [];
  for (const ch of chapters) {
    const words = ch.map(blockWords);
    const total = words.reduce((a, b) => a + b, 0);
    const k = Math.max(1, Math.round(total / target));
    if (k === 1) {
      pieces.push(ch);
      continue;
    }
    // Candidate cut points: before block i, never right after a heading.
    const cum = [0];
    for (const w of words) cum.push(cum[cum.length - 1] + w);
    const cands = [];
    for (let i = 1; i < ch.length; i++) {
      if (ch[i - 1].k === "h") continue;
      const strong = ch[i].k === "h" || ch[i].k === "br";
      cands.push({ i, at: cum[i], strong });
    }
    const cuts = [];
    let prev = 0;
    for (let j = 1; j < k; j++) {
      const goal = (total * j) / k;
      let best = null;
      let bestScore = Infinity;
      for (const c of cands) {
        if (c.i <= prev) continue;
        const dist = Math.abs(c.at - goal);
        const score = c.strong && dist <= target * 0.15 ? dist - target * 0.15 : dist;
        if (score < bestScore) [best, bestScore] = [c, score];
      }
      if (!best) break;
      cuts.push(best.i);
      prev = best.i;
    }
    let from = 0;
    for (const c of [...cuts, ch.length]) {
      pieces.push(ch.slice(from, c));
      from = c;
    }
  }

  // 3. Join short pieces.
  const sizes = pieces.map((p) => p.reduce((n, b) => n + blockWords(b), 0));
  const groups = [];
  for (let i = 0; i < pieces.length; i++) {
    const last = groups[groups.length - 1];
    if (last && last.words < target * 0.75 && last.words + sizes[i] <= target * 1.3) {
      last.blocks.push(...pieces[i]);
      last.words += sizes[i];
    } else {
      groups.push({ blocks: [...pieces[i]], words: sizes[i] });
    }
  }
  if (groups.length > 1 && groups[groups.length - 1].words < target * 0.4) {
    const tail = groups.pop();
    groups[groups.length - 1].blocks.push(...tail.blocks);
    groups[groups.length - 1].words += tail.words;
  }

  // 4. Tidy edges and note the chapter in force at each reading's start.
  let heading = null;
  const readings = [];
  for (const g of groups) {
    while (g.blocks.length && g.blocks[0].k === "br") g.blocks.shift();
    while (g.blocks.length && g.blocks[g.blocks.length - 1].k === "br") g.blocks.pop();
    if (g.blocks.length === 0) continue;
    const opening = g.blocks[0].k === "h" ? g.blocks.find((b) => isChapter(b) && b.lv === chapterLevel) ?? g.blocks.find(isChapter) : null;
    readings.push({ blocks: g.blocks, words: g.words, startHeading: opening?.t ?? heading });
    for (const b of g.blocks) if (isChapter(b) && b.lv === chapterLevel) heading = b.t;
  }
  return readings;
}

function buildBook(spec, cacheDir) {
  const { dir, sha } = fetchRepo(cacheDir, spec.repo);
  const meta = spineFiles(dir);
  const files = spec.files ?? meta.files;
  const blocks = [];
  for (const f of files) {
    const xml = readFileSync(path.join(dir, "src/epub/text", f), "utf8");
    blocks.push(...parseXhtml(xml, spec.id, { forceBody: Boolean(spec.files) }));
  }
  const readings = splitReadings(blocks);
  let wordOffset = 0;
  const rows = readings.map((r, index) => {
    const row = { bookId: spec.id, version: sha, index, startWord: wordOffset, words: r.words, heading: r.startHeading, blocks: r.blocks };
    wordOffset += r.words;
    return row;
  });
  const entry = {
    id: spec.id,
    title: spec.title ?? cleanText(meta.title ?? spec.id, spec.id),
    author: cleanText(meta.author ?? "", spec.id),
    ...(meta.translator && !spec.files ? { translator: cleanText(meta.translator, spec.id) } : {}),
    source: `https://standardebooks.org/ebooks/${spec.repo.replace(/_/g, "/")}`,
    version: sha,
    readings: rows.length,
    words: wordOffset,
    chapterLevel: chapterLevelOf(blocks),
  };
  return { entry, rows };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const specs = args.book ? BOOKS.filter((b) => b.id === args.book) : BOOKS;
  if (specs.length === 0) throw new Error(`No book with id ${args.book}`);

  const existing = existsSync(CATALOG_PATH) ? JSON.parse(readFileSync(CATALOG_PATH, "utf8")) : { books: [] };
  const byId = new Map(existing.books.map((b) => [b.id, b]));
  const allRows = [];
  for (const spec of specs) {
    const { entry, rows } = buildBook(spec, args.cache);
    byId.set(entry.id, entry);
    allRows.push(...rows);
    const sizes = rows.map((r) => r.words);
    console.log(
      `${entry.id}: ${entry.words} words, ${entry.readings} readings (min ${Math.min(...sizes)}, max ${Math.max(...sizes)})`,
    );
  }
  // Keep catalog order = BOOKS order, dropping ids no longer listed.
  const books = BOOKS.map((b) => byId.get(b.id)).filter(Boolean);
  writeFileSync(CATALOG_PATH, `${JSON.stringify({ readingWords: READING_WORDS, books }, null, 2)}\n`);
  mkdirSync(args.out, { recursive: true });
  const ndjson = path.join(args.out, args.book ? `novel-readings-${args.book}.ndjson` : "novel-readings.ndjson");
  writeFileSync(ndjson, allRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  console.log(`catalog: ${CATALOG_PATH}\nreadings: ${ndjson} (${allRows.length} rows)`);
  if (unknownChars.size) {
    console.warn("Characters outside the PDF font, printed as '?':");
    for (const [k, n] of unknownChars) console.warn(`  ${k} x${n}`);
  }

  if (args.upload) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    const { MongoClient } = await import("mongodb");
    const client = await new MongoClient(uri).connect();
    try {
      const col = client.db(process.env.MONGODB_DB ?? "dailyscribe").collection("novelReadings");
      await col.createIndex({ bookId: 1, index: 1 }, { unique: true });
      for (const spec of specs) {
        const rows = allRows.filter((r) => r.bookId === spec.id);
        // Overwrite in place, then trim any readings past the new end, so a
        // reader mid-upload never finds the book missing.
        for (const r of rows) await col.replaceOne({ bookId: r.bookId, index: r.index }, r, { upsert: true });
        await col.deleteMany({ bookId: spec.id, index: { $gte: rows.length } });
        console.log(`uploaded ${spec.id}: ${rows.length} readings`);
      }
    } finally {
      await client.close();
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
