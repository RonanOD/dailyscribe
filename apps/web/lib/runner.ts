import {
  assembleDigestPdf,
  claimDispatchAttempt,
  claimUserAlert,
  collections,
  createResendDeliverer,
  decryptSecret,
  deliveryFailureEmail,
  failureStreak,
  markEditionAnnouncementSeen,
  pendingEditionAnnouncement,
  getPdfPageCount,
  getPlugin,
  isKindleAddress,
  isPausedKindleAddress,
  KINDLE_PAUSED_MESSAGE,
  markAttemptPaused,
  mergePdfAssets,
  nudgeSenderFromEnv,
  nytCrosswordPlugin,
  PAUSE_AFTER_GAVE_UP_DAYS,
  pausedReason,
  recordDispatchFailure,
  recordDispatchSuccess,
  registerPlugin,
  releaseUserAlert,
  sendPlainEmail,
  type AttemptKey,
  type Asset,
  type Deliverer,
  type DigestSection,
  type DispatchAttempt,
  type EditionAnnouncement,
  type Subscription,
  textScaleFor,
} from "@dailyscribe/core";
import { ObjectId } from "mongodb";
import { bbcNewsPlugin } from "@/lib/plugins/bbc";
import { cbcNewsPlugin } from "@/lib/plugins/cbc";
import { renderAnnouncementPdf } from "@/lib/plugins/announcement-page";
import { renderDigestCoverPdf } from "@/lib/plugins/digest-cover";
import { dndPlugin } from "@/lib/plugins/dnd";
import { haSummaryPlugin } from "@/lib/plugins/ha";
import { kanjiPlugin } from "@/lib/plugins/kanji";
import { rteNewsPlugin } from "@/lib/plugins/rte";
import { universalCrosswordPlugin } from "@/lib/plugins/universal-crossword";
import { chessPlugin } from "@/lib/plugins/chess";
import { feedsPlugin } from "@/lib/plugins/feeds";
import { novelPlugin } from "@/lib/plugins/novel";
import { DIGEST_MEMBER_SERVICES } from "@/lib/digest";
import { DRIVE_PROVIDER, isDriveConnected, saveToDrive } from "@/lib/google-drive";

// Register the available service plugins once per runtime.
registerPlugin(nytCrosswordPlugin);
registerPlugin(cbcNewsPlugin);
registerPlugin(bbcNewsPlugin);
registerPlugin(rteNewsPlugin);
registerPlugin(haSummaryPlugin);
registerPlugin(kanjiPlugin);
registerPlugin(universalCrosswordPlugin);
registerPlugin(dndPlugin);
registerPlugin(chessPlugin);
registerPlugin(feedsPlugin);
registerPlugin(novelPlugin);

/**
 * App-wide deliverer: Resend, sending from Daily Scribe's single verified address.
 * Users whitelist my@dailyscribe.ca once; one API key replaces per-user Gmail credentials.
 */
export function getDeliverer(): Deliverer {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not set.");
  return createResendDeliverer({
    apiKey,
    from: process.env.MAIL_FROM_DEFAULT ?? "Daily Scribe <my@dailyscribe.ca>",
  });
}

export interface RunResult {
  subscriptionId: string;
  service: string;
  status: "success" | "failed" | "skipped";
  error?: string;
  /** Set when the edition went to the reader's Google Drive rather than by email. */
  savedToDrive?: boolean;
}

interface LocalParts {
  isoDate: string;
  hhmm: string;
  utcMidnight: Date;
}

/** Resolve the local calendar date + HH:MM for a timezone, plus a UTC-midnight Date for that day. */
function localParts(now: Date, timeZone: string): LocalParts {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const part of fmt.formatToParts(now)) parts[part.type] = part.value;
  const isoDate = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = parts.hour === "24" ? "00" : parts.hour; // normalize midnight
  return {
    isoDate,
    hhmm: `${hour}:${parts.minute}`,
    utcMidnight: new Date(`${isoDate}T00:00:00Z`),
  };
}

/** The user's Text size setting as a font multiplier (1 if unset). */
async function userTextScale(userId: string): Promise<number> {
  if (!ObjectId.isValid(userId)) return 1;
  const { users } = await collections();
  const user = await users.findOne({ _id: new ObjectId(userId) }, { projection: { textSize: 1 } });
  return textScaleFor(user?.textSize);
}

interface DigestSectionResult {
  sections: DigestSection[];
  /** Labels of members that were enabled but threw while rendering — kept
   *  separate from "not configured"/"disabled" (those are silently skipped,
   *  by design) so the caller can still tell the user one of their enabled
   *  services didn't make it in today, instead of the digest just quietly
   *  shrinking. */
  failedLabels: string[];
  /** Members that ran fine but had nothing to send today (Your Feeds with no
   *  new posts). Not a failure: a digest of only these is skipped quietly. */
  emptyCount: number;
}

/**
 * A "digest" has no plugin of its own — it bundles whichever of the user's
 * other services are currently enabled into one PDF. Membership is just
 * "is this service enabled", not a separate list, so a service dropping out
 * of the digest is exactly the same action as disabling it anywhere else.
 * One section per member (labeled, for the cover's table of contents) —
 * a member returning more than one asset gets merged into a single section
 * first, though every plugin returns exactly one today.
 *
 * Each member renders independently: one member throwing (e.g. Home
 * Assistant briefly unreachable) only drops that section, it never takes
 * down the whole digest — the alternative (today's kanji/CBC failing to
 * send because HA's API hiccuped) is worse than a smaller bundle.
 */
async function collectDigestSections(
  userId: string,
  utcMidnight: Date,
  secrets: Record<string, string>,
  preview: boolean,
  textScale: number,
): Promise<DigestSectionResult> {
  const { subscriptions } = await collections();
  const sections: DigestSection[] = [];
  const failedLabels: string[] = [];
  let emptyCount = 0;
  for (const memberId of DIGEST_MEMBER_SERVICES) {
    const member = await subscriptions.findOne({ userId, service: memberId, enabled: true });
    const plugin = member && getPlugin(memberId);
    if (!plugin) continue;
    try {
      const memberAssets = await plugin.run({
        userId,
        date: utcMidnight,
        config: member!.config,
        secrets,
        digest: true,
        preview,
        textScale,
      });
      if (memberAssets.length === 0) {
        emptyCount++;
        continue;
      }
      const asset =
        memberAssets.length === 1 ? memberAssets[0] : await mergePdfAssets(memberAssets, `${memberId}.pdf`);
      sections.push({ label: plugin.label, asset });
    } catch (err) {
      console.error(
        `digest: ${plugin.label} failed for user ${userId}, dropping it from today's bundle:`,
        err instanceof Error ? err.stack : err,
      );
      failedLabels.push(plugin.label);
    }
  }
  return { sections, failedLabels, emptyCount };
}

/**
 * Email the user (their account address, not the Kindle) that today's delivery
 * gave up, at most once per service per week. A pause notice skips that limit,
 * since it's the one email that tells them the service has stopped. Best
 * effort: a failure here is logged and never affects the dispatch result.
 */
async function alertUser(
  key: AttemptKey,
  label: string,
  error: string,
  now: Date,
  pausedAfterDays?: number,
): Promise<void> {
  try {
    const { users } = await collections();
    const user = ObjectId.isValid(key.userId) ? await users.findOne({ _id: new ObjectId(key.userId) }) : null;
    if (!user?.email || isKindleAddress(user.email)) return;
    if (!(await claimUserAlert(key, now, { ignoreCooldown: Boolean(pausedAfterDays) }))) return;
    try {
      await sendPlainEmail(
        nudgeSenderFromEnv(),
        user.email,
        deliveryFailureEmail(label, key.puzzleDate, error, { pausedAfterDays }),
      );
    } catch (err) {
      await releaseUserAlert(key);
      throw err;
    }
  } catch (err) {
    console.error(`delivery-failure alert for ${key.service} (user ${key.userId}) failed:`, err);
  }
}

/**
 * After a scheduled send gives up: pause the subscription once it has failed
 * PAUSE_AFTER_GAVE_UP_DAYS days in a row (as the bounce webhook does, via
 * `disabledReason`), otherwise just alert the user.
 */
async function handleGaveUp(sub: Subscription, key: AttemptKey, label: string, error: string, now: Date) {
  try {
    const streak = await failureStreak(sub.userId, sub.service, sub.pausedAt);
    if (streak >= PAUSE_AFTER_GAVE_UP_DAYS && sub._id) {
      const { subscriptions } = await collections();
      const res = await subscriptions.updateOne(
        { _id: sub._id, enabled: true },
        { $set: { enabled: false, disabledReason: pausedReason(label, streak, error), pausedAt: now } },
      );
      if (res.modifiedCount === 1) {
        await markAttemptPaused(key);
        await alertUser(key, label, error, now, streak);
        return;
      }
    }
  } catch (err) {
    console.error(`auto-pause check for ${key.service} (user ${key.userId}) failed:`, err);
  }
  await alertUser(key, label, error, now);
}

/**
 * The "What's new" page for this edition, if an announcement is running that
 * this user hasn't had yet. Scheduled editions only, so a "send now" test
 * doesn't use it up. Best effort: a failure here never holds up the edition.
 */
async function announcementPage(
  userId: string,
  now: Date,
  scheduled: boolean,
): Promise<{ announcement: EditionAnnouncement; asset: Asset } | null> {
  if (!scheduled) return null;
  try {
    const announcement = await pendingEditionAnnouncement(userId, now);
    return announcement ? { announcement, asset: await renderAnnouncementPdf(announcement) } : null;
  } catch (err) {
    console.error(`announcement page for user ${userId} failed, sending the edition without it:`, err);
    return null;
  }
}

/**
 * Run one subscription: fetch the service assets, email them to the Kindle (or
 * save them to the reader's Google Drive, if connected), and log the outcome. Never throws: failures are caught and recorded as a "failed"
 * delivery.
 *
 * Scheduled runs first claim the day's `dispatchAttempts` row, which makes the
 * send exactly-once across overlapping dispatch callers and paces retries
 * (up to MAX_DISPATCH_ATTEMPTS a day, backing off; permanent errors give up at
 * once). Giving up emails the user, and a week of give-ups in a row pauses
 * the subscription. Forced sends ("send now") skip all of this.
 */
export async function runSubscription(
  sub: Subscription,
  now: Date,
  opts: { force?: boolean } = {},
): Promise<RunResult> {
  const subscriptionId = sub._id?.toString() ?? "unknown";
  // Before claiming or rendering anything, so a paused day isn't recorded as
  // delivered or failed, and rendering doesn't move a novel or game along.
  // Google Drive delivery doesn't email the Kindle, so the pause doesn't apply.
  if (isPausedKindleAddress(sub.config.kindleEmail) && !(await isDriveConnected(sub.userId))) {
    return { subscriptionId, service: sub.service, status: "skipped", error: KINDLE_PAUSED_MESSAGE };
  }

  const { userSecrets, deliveries } = await collections();
  const { isoDate, utcMidnight } = localParts(now, sub.config.timezone);
  const key: AttemptKey = { userId: sub.userId, service: sub.service, puzzleDate: isoDate };

  let attempt: DispatchAttempt | null = null;
  if (!opts.force) {
    attempt = await claimDispatchAttempt(key, now);
    if (!attempt) return { subscriptionId, service: sub.service, status: "skipped" };
    // A forced "send now" today already counts as today's delivery.
    const already = await deliveries.findOne({ ...key, status: "success" });
    if (already) {
      await recordDispatchSuccess(key, now);
      return { subscriptionId, service: sub.service, status: "skipped" };
    }
  }

  let label: string = sub.service;
  try {
    const secretDocs = await userSecrets.find({ userId: sub.userId }).toArray();
    const secrets: Record<string, string> = {};
    let driveToken: string | null = null;
    for (const doc of secretDocs) {
      // Delivery only: plugins never see the Drive token.
      if (doc.provider === DRIVE_PROVIDER) driveToken = decryptSecret(doc.data);
      else secrets[doc.provider] = decryptSecret(doc.data);
    }
    const textScale = await userTextScale(sub.userId);

    let assets: Asset[];
    let noteSuffix = "";
    let announced: EditionAnnouncement | null = null;
    if (sub.service === "digest") {
      label = "Daily Scribe Digest";
      const { sections, failedLabels, emptyCount } = await collectDigestSections(
        sub.userId,
        utcMidnight,
        secrets,
        Boolean(opts.force),
        textScale,
      );
      if (sections.length === 0 && failedLabels.length === 0 && emptyCount > 0) {
        return await nothingToSend(subscriptionId, sub.service, attempt && key, now);
      }
      if (sections.length === 0) {
        const reason =
          failedLabels.length > 0
            ? `all attempted services failed (${failedLabels.join(", ")})`
            : "no configured/enabled member services to bundle";
        throw new Error(`Digest has ${reason}.`);
      }

      // A running announcement is the very first page, ahead of the cover.
      const whatsNew = await announcementPage(sub.userId, now, Boolean(attempt));
      if (whatsNew) announced = whatsNew.announcement;

      // 2-page front matter (cover, then table of contents), after any announcement page.
      let startPage = 3 + (whatsNew ? await getPdfPageCount(whatsNew.asset.bytes) : 0);
      const withStartPages = [];
      for (const section of sections) {
        withStartPages.push({ label: section.label, startPage });
        startPage += await getPdfPageCount(section.asset.bytes);
      }

      const { asset: cover, tocLinkRects } = await renderDigestCoverPdf(withStartPages, utcMidnight);
      assets = [
        await assembleDigestPdf(cover, sections, tocLinkRects, `daily-scribe-digest-${isoDate}.pdf`, {
          front: whatsNew?.asset,
        }),
      ];
      if (failedLabels.length > 0) {
        noteSuffix = ` Note: ${failedLabels.join(", ")} couldn't be included today — it'll be back once resolved.`;
      }
    } else {
      const plugin = getPlugin(sub.service);
      if (!plugin) throw new Error(`Unknown service: ${sub.service}`);
      label = plugin.label;
      assets = await plugin.run({
        userId: sub.userId,
        date: utcMidnight,
        config: sub.config,
        secrets,
        preview: Boolean(opts.force),
        textScale,
      });
      if (assets.length === 0) return await nothingToSend(subscriptionId, sub.service, attempt && key, now);
      const whatsNew = await announcementPage(sub.userId, now, Boolean(attempt));
      if (whatsNew) {
        assets = [await mergePdfAssets([whatsNew.asset, assets[0]], assets[0].filename), ...assets.slice(1)];
        announced = whatsNew.announcement;
      }
    }

    if (driveToken) {
      await saveToDrive(driveToken, assets);
    } else {
      await getDeliverer().deliver({
        to: sub.config.kindleEmail,
        subject: `${label} — ${isoDate}`,
        text: `Your daily ${label}, delivered by Daily Scribe.${noteSuffix}`,
        assets,
      });
    }

    await deliveries.insertOne({
      userId: sub.userId,
      service: sub.service,
      puzzleDate: isoDate,
      status: "success",
      deliveredAt: new Date(),
    });
    if (attempt) await recordDispatchSuccess(key, now);
    if (announced) {
      await markEditionAnnouncementSeen(sub.userId, announced, now).catch((err) =>
        console.error(`stamping announcement for user ${sub.userId} failed:`, err),
      );
    }
    return { subscriptionId, service: sub.service, status: "success", ...(driveToken ? { savedToDrive: true } : {}) };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await deliveries.insertOne({
      userId: sub.userId,
      service: sub.service,
      puzzleDate: isoDate,
      status: "failed",
      error,
      deliveredAt: new Date(),
    });
    if (attempt) {
      const { gaveUp } = await recordDispatchFailure(attempt, error, now);
      if (gaveUp) await handleGaveUp(sub, key, label, error, now);
    }
    return { subscriptionId, service: sub.service, status: "failed", error };
  }
}

/** A run that worked but had nothing to send (no new posts in Your Feeds).
 *  Counts as done for the day, so the dispatcher doesn't retry it and the
 *  user isn't told it failed; no email goes out and no delivery is logged. */
async function nothingToSend(
  subscriptionId: string,
  service: string,
  key: AttemptKey | null,
  now: Date,
): Promise<RunResult> {
  if (key) await recordDispatchSuccess(key, now);
  return { subscriptionId, service, status: "skipped", error: "Nothing new to send today." };
}

function isDue(sub: Subscription, now: Date): boolean {
  return localParts(now, sub.config.timezone).hhmm >= sub.config.deliveryTime;
}

/** Run every enabled subscription whose local delivery time has passed today.
 *  Users with an enabled digest have their other enabled services skipped
 *  standalone — those are delivered once, bundled through the digest. */
export async function dispatchDue(now: Date): Promise<RunResult[]> {
  const { subscriptions } = await collections();
  const enabled = await subscriptions.find({ enabled: true }).toArray();

  const digestUsers = new Set(enabled.filter((s) => s.service === "digest").map((s) => s.userId));

  const results: RunResult[] = [];
  for (const sub of enabled) {
    if (sub.service !== "digest" && digestUsers.has(sub.userId)) continue;
    if (isDue(sub, now)) results.push(await runSubscription(sub, now));
  }
  return results;
}
