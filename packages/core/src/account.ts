import { ObjectId } from "mongodb";
import { collections, getDb } from "./db";
import type { AccountFeedback } from "./types";

/** Longest "what didn't work?" answer we keep; the rest is cut off. */
export const MAX_FEEDBACK_CHARS = 2000;

export function cleanFeedback(reason: unknown): string | undefined {
  if (typeof reason !== "string") return undefined;
  const trimmed = reason.trim().slice(0, MAX_FEEDBACK_CHARS);
  return trimmed || undefined;
}

/** What a leaving user told us: the one-tap reason ids (already checked
 *  against the app's list) and an optional free-text answer. */
export interface LeaveFeedback {
  reasons?: string[];
  reason?: unknown;
}

/** Only the fields that have a value: the driver stores an undefined field as null. */
function feedbackFields({ reasons, reason }: LeaveFeedback): { reasons?: string[]; reason?: string } {
  const cleaned = cleanFeedback(reason);
  return {
    ...(reasons && reasons.length > 0 ? { reasons } : {}),
    ...(cleaned ? { reason: cleaned } : {}),
  };
}

/**
 * Switch off every service for a user in one go ("Stop all deliveries"). The
 * account and settings stay, so switching a service back on resumes it.
 * Records the optional feedback for the admin report. Returns the services that
 * were on.
 */
export async function stopAllDeliveries(userId: string, feedback: LeaveFeedback, now: Date): Promise<string[]> {
  const { subscriptions, accountFeedback } = await collections();
  const services = (await subscriptions.find({ userId, enabled: true }, { projection: { service: 1 } }).toArray()).map(
    (s) => s.service,
  );
  await subscriptions.updateMany(
    { userId, enabled: true },
    { $set: { enabled: false }, $unset: { disabledReason: "" } },
  );
  // Stopping during a break ends the break too, or the cron would switch
  // everything back on at its end date.
  await subscriptions.updateMany(
    { userId, resumeAt: { $exists: true } },
    { $unset: { resumeAt: "", disabledReason: "" } },
  );
  await accountFeedback.insertOne({ kind: "stop-all", userId, services, ...feedbackFields(feedback), createdAt: now });
  return services;
}

/** Lengths offered for "Take a break", in weeks. */
export const BREAK_WEEKS = [1, 2, 4] as const;
export type BreakWeeks = (typeof BREAK_WEEKS)[number];

const breakDateLabel = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(date);

/** The dashboard banner (`subscriptions.disabledReason`) while on a break. */
export function breakReason(resumeAt: Date): string {
  return `You're on a break until ${breakDateLabel(resumeAt)}. Everything you had on switches back on by itself then. To come back sooner, press "Resume now" at the bottom of this page.`;
}

/**
 * "Take a break": switch off every service that's on, as "Stop all
 * deliveries" does, but stamp each with `resumeAt` so the dispatch cron
 * switches it back on (resumeDueBreaks). For readers who'd otherwise stop
 * everything and never think to come back. Returns the services paused.
 */
export async function takeBreak(
  userId: string,
  weeks: BreakWeeks,
  feedback: LeaveFeedback,
  now: Date,
): Promise<{ services: string[]; resumeAt: Date }> {
  const { subscriptions, accountFeedback } = await collections();
  const resumeAt = new Date(now.getTime() + weeks * 7 * 24 * 60 * 60 * 1000);
  const services = (await subscriptions.find({ userId, enabled: true }, { projection: { service: 1 } }).toArray()).map(
    (s) => s.service,
  );
  if (services.length === 0) return { services, resumeAt };
  await subscriptions.updateMany(
    { userId, enabled: true },
    { $set: { enabled: false, resumeAt, disabledReason: breakReason(resumeAt) } },
  );
  await accountFeedback.insertOne({ kind: "break", userId, services, breakWeeks: weeks, ...feedbackFields(feedback), createdAt: now });
  return { services, resumeAt };
}

/** Switch back on whatever a break paused: for `userId` ("Resume now"), or
 *  for every break that has run out (the dispatch cron). Returns the user ids
 *  resumed. */
export async function resumeBreaks(opts: { userId: string } | { dueBy: Date }): Promise<string[]> {
  const { subscriptions, novelProgress } = await collections();
  const filter = "userId" in opts
    ? { userId: opts.userId, resumeAt: { $exists: true } }
    : { resumeAt: { $lte: opts.dueBy } };
  const due = await subscriptions.find(filter, { projection: { userId: 1, service: 1 } }).toArray();
  if (due.length === 0) return [];
  await subscriptions.updateMany(
    { _id: { $in: due.map((s) => s._id!) } },
    { $set: { enabled: true }, $unset: { resumeAt: "", disabledReason: "" } },
  );
  // A repeat-mode novel counts days the same reading has gone out; a break
  // shouldn't leave it a day or two from pausing.
  const novelUsers = due.filter((s) => s.service === "novel").map((s) => s.userId);
  if (novelUsers.length > 0) {
    await novelProgress.updateMany({ userId: { $in: novelUsers }, "last.kind": "reading" }, { $set: { "last.sends": 0 } });
  }
  return [...new Set(due.map((s) => s.userId))];
}

/**
 * Permanently delete a user and everything keyed to them. The feedback row
 * written first keeps only the feedback, the services they had and when they
 * joined: no user id or email, since they asked to be forgotten.
 */
export async function deleteAccount(userId: string, feedback: LeaveFeedback, now: Date): Promise<void> {
  if (!ObjectId.isValid(userId)) throw new Error("Invalid user id");
  const _id = new ObjectId(userId);
  const db = await getDb();
  const c = await collections();
  const user = await c.users.findOne({ _id });
  if (!user) return;

  const subs = await c.subscriptions.find({ userId }).toArray();
  // deliveryEvents.to is stored lowercase; kindleEmail keeps the case the user typed.
  const kindleEmails = [...new Set(subs.map((s) => s.config.kindleEmail?.trim().toLowerCase()).filter(Boolean))];
  await c.accountFeedback.insertOne({
    kind: "delete",
    services: subs.filter((s) => s.enabled).map((s) => s.service),
    ...feedbackFields(feedback),
    joinedAt: _id.getTimestamp(),
    createdAt: now,
  });

  const byUserId = { userId };
  await Promise.all([
    c.subscriptions.deleteMany(byUserId),
    c.userSecrets.deleteMany(byUserId),
    c.deliveries.deleteMany(byUserId),
    c.dispatchAttempts.deleteMany(byUserId),
    c.kanjiProgress.deleteMany(byUserId),
    c.kanjiSubmissions.deleteMany(byUserId),
    c.dndCampaigns.deleteMany(byUserId),
    c.dndSubmissions.deleteMany(byUserId),
    c.novelProgress.deleteMany(byUserId),
    c.accountFeedback.updateMany(byUserId, { $unset: { userId: "" } }),
    kindleEmails.length > 0 ? c.deliveryEvents.deleteMany({ to: { $in: kindleEmails } }) : null,
    user.email ? c.waitlist.deleteMany({ email: user.email }) : null,
    user.email ? db.collection("verification_tokens").deleteMany({ identifier: user.email }) : null,
    // Auth.js adapter collections key the user by ObjectId.
    db.collection("accounts").deleteMany({ userId: _id }),
  ]);
  // Last, so a failure above leaves a user who can still sign in and retry.
  await db.collection("sessions").deleteMany({ userId: _id });
  await c.users.deleteOne({ _id });
}

/** Stop-all and delete events since `since`, oldest first, for the admin report. */
export async function findAccountFeedback(since: Date): Promise<AccountFeedback[]> {
  const { accountFeedback } = await collections();
  return accountFeedback.find({ createdAt: { $gte: since } }).sort({ createdAt: 1 }).toArray();
}
