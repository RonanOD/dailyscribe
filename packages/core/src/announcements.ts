import { ObjectId } from "mongodb";
import { collections } from "./db";
import { NOVEL_BOOKS } from "./data/novels";
import type { ServiceId } from "./types";

/**
 * "What's new" pages: a one-page announcement placed at the front of a user's
 * edition while it's running (between `from` and `until`). Each user sees a
 * given announcement once, on the first scheduled edition that carries it:
 * `users.announcements["edition:<id>"]` is stamped after that edition is
 * delivered. To announce something new, add an entry here.
 *
 * The same page doubles as a one-page win-back PDF for users who've stopped
 * getting editions (apps/web/scripts/announce.mjs --kindle-pdf).
 */
export interface AnnouncementItem {
  /** The service this item is about, used to pick who sees it. */
  service: ServiceId;
  /** "without" (default): only users who don't have `service` on. "with":
   *  only users who do, e.g. a new DnD adventure. "all": everyone, e.g. a new
   *  section the intro promises, which some early adopters already have on. */
  audience?: "with" | "without" | "all";
  title: string;
  body: string;
  /** One line on how to turn it on or use it. */
  howTo: string;
  /** A short passage shown in a box, e.g. the opening of a book. */
  excerpt?: { text: string; credit: string };
  /** Short titled notes under the body, e.g. a seasonal idea or a list. */
  asides?: { title: string; body: string }[];
}

export interface EditionAnnouncement {
  id: string;
  from: Date;
  until: Date;
  heading: string;
  intro: string;
  items: AnnouncementItem[];
}

/** A sample of the novel catalog, short to long, for the launch page. */
function shelfLine(): string {
  const picks = [
    "the-art-of-war",
    "dr-jekyll-and-mr-hyde",
    "a-christmas-carol",
    "the-great-gatsby",
    "frankenstein",
    "pride-and-prejudice",
    "dracula",
    "moby-dick",
  ];
  const shown = picks.flatMap((id) => NOVEL_BOOKS.filter((b) => b.id === id)).map((b) => `${b.title} ${b.readings}`);
  return `${shown.join(" \u00B7 ")} \u00B7 and ${NOVEL_BOOKS.length - shown.length} more`;
}

export const EDITION_ANNOUNCEMENTS: EditionAnnouncement[] = [
  {
    // Runs until the last start date that still finishes A Christmas Carol
    // (11 readings at 10 minutes) on Christmas Eve.
    id: "2026-12-novel",
    from: new Date("2026-11-30T00:00:00Z"),
    until: new Date("2026-12-15T00:00:00Z"),
    heading: "What's New in Daily Scribe",
    intro: "A new section, free like everything else.",
    items: [
      {
        service: "novel",
        title: "A Classic Novel, a Few Pages a Day",
        body:
          "Pick a book and each edition carries the next ten or twenty minutes of it, ending at a chapter " +
          "or a natural pause where it can. Fall behind? Have each reading come back until you tick Done " +
          "and mail the page back.",
        excerpt: {
          text:
            "Marley was dead, to begin with. There is no doubt whatever about that. The register of his " +
            "burial was signed by the clergyman, the clerk, the undertaker, and the chief mourner. Scrooge " +
            "signed it. And Scrooge’s name was good upon ’Change for anything he chose to put his " +
            "hand to. Old Marley was as dead as a doornail.",
          credit: "A Christmas Carol, Charles Dickens",
        },
        asides: [
          {
            title: "Read it by Christmas",
            body:
              "A Christmas Carol is 11 readings. Start it by 14 December and the last stave arrives on " +
              "Christmas Eve.",
          },
          { title: "On the shelf (days at 10 minutes)", body: shelfLine() },
        ],
        howTo: "Pick a book: my.dailyscribe.ca/dashboard?tab=novel",
      },
    ],
  },
  {
    id: "2026-10-feeds-chess",
    from: new Date("2026-10-27T00:00:00Z"),
    until: new Date("2026-11-17T00:00:00Z"),
    heading: "What's New in Daily Scribe",
    intro: "Two new sections you can add to your edition, both free like everything else.",
    items: [
      {
        service: "feeds",
        audience: "all",
        title: "Your Feeds",
        body:
          "Add up to ten RSS or Atom feeds, such as your local paper, a favourite Substack or a blog, " +
          "and each edition carries their new headlines with a short summary. Paste a homepage and " +
          "Daily Scribe finds the feed for you. On a quiet day nothing is sent.",
        howTo: "Turn it on: my.dailyscribe.ca/dashboard?tab=feeds",
      },
      {
        service: "chess",
        audience: "all",
        title: "Chess Puzzles",
        body:
          "One to four puzzles a day from the free Lichess puzzle database, picked for your level, " +
          "from Beginner to Expert. Each shows the board from your side and the task, like \"Mate in 2\". " +
          "Work it out with the pen, then turn past a spacer page for the solution.",
        howTo: "Turn it on: my.dailyscribe.ca/dashboard?tab=chess",
      },
      {
        service: "dnd",
        audience: "with",
        title: "A second D&D adventure: The Mountain Forge",
        body:
          "Finish an adventure and you can now keep your hero: they rise a level, heal to full and " +
          "keep everything they carry. Then pick your next adventure, including the new Mountain Forge.",
        howTo: "It's offered on the page after your next victory.",
      },
    ],
  },
];

/** The announcement running at `now`, if any (the first, if several overlap). */
export function currentEditionAnnouncement(
  now: Date,
  list: EditionAnnouncement[] = EDITION_ANNOUNCEMENTS,
): EditionAnnouncement | null {
  return list.find((a) => a.from <= now && now < a.until) ?? null;
}

/** `announcement` trimmed to the items meant for a user with `enabledServices`
 *  switched on, or null when none are. */
export function announcementForUser(
  announcement: EditionAnnouncement,
  enabledServices: Iterable<string>,
): EditionAnnouncement | null {
  const enabled = new Set(enabledServices);
  const items = announcement.items.filter((item) => {
    const audience = item.audience ?? "without";
    if (audience === "all") return true;
    return audience === "with" ? enabled.has(item.service) : !enabled.has(item.service);
  });
  return items.length > 0 ? { ...announcement, items } : null;
}

export function editionAnnouncementKey(announcement: EditionAnnouncement): string {
  return `edition:${announcement.id}`;
}

/**
 * The announcement page `userId`'s next edition should carry, or null: one is
 * running, the user had editions before it started, hasn't had it yet, and at
 * least one item applies to them.
 */
export async function pendingEditionAnnouncement(userId: string, now: Date): Promise<EditionAnnouncement | null> {
  const announcement = currentEditionAnnouncement(now);
  if (!announcement || !ObjectId.isValid(userId)) return null;
  const { users, subscriptions, deliveries } = await collections();
  const field = `announcements.${editionAnnouncementKey(announcement)}`;
  const seen = await users.findOne({ _id: new ObjectId(userId), [field]: { $exists: true } }, { projection: { _id: 1 } });
  if (seen) return null;
  // Only for existing subscribers: someone whose first edition comes after the
  // announcement started is new to everything, so "what's new" makes no sense.
  const subscriberBefore = await deliveries.findOne(
    { userId, status: "success", deliveredAt: { $lt: announcement.from } },
    { projection: { _id: 1 } },
  );
  if (!subscriberBefore) return null;
  const enabled = await subscriptions.distinct("service", { userId, enabled: true });
  return announcementForUser(announcement, enabled);
}

/** Records that `userId` has had `announcement`, so later editions skip it. */
export async function markEditionAnnouncementSeen(
  userId: string,
  announcement: EditionAnnouncement,
  now: Date,
): Promise<void> {
  if (!ObjectId.isValid(userId)) return;
  const { users } = await collections();
  await users.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { [`announcements.${editionAnnouncementKey(announcement)}`]: now } },
  );
}
