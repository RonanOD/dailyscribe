import {
  collections,
  isKindleAddress,
  NOVEL_REPEAT_CAP,
  nudgeSenderFromEnv,
  sendPlainEmail,
  type NovelBook,
} from "@dailyscribe/core";
import { ObjectId } from "mongodb";
import { APP_URL } from "@/lib/novel-layout";

/**
 * Repeat mode: the same reading has gone out NOVEL_REPEAT_CAP days in a row
 * without being marked done. Switch the service off (as a hard bounce does,
 * via `disabledReason`, which the dashboard shows) and email the reader once.
 * The place is kept, so switching it back on resumes at the same reading.
 */
export async function pauseNovel(userId: string, book: NovelBook): Promise<void> {
  const { subscriptions, users } = await collections();
  const reason = `Paused: the same reading of ${book.title} came back ${NOVEL_REPEAT_CAP} days in a row without being marked done. Switch it back on to carry on from there.`;
  const res = await subscriptions.updateOne(
    { userId, service: "novel", enabled: true },
    { $set: { enabled: false, disabledReason: reason, pausedAt: new Date() } },
  );
  if (res.modifiedCount !== 1) return; // already paused; the email went out then
  // Restart the count, so switching it back on sends the reading again
  // instead of pausing straight away.
  const { novelProgress } = await collections();
  await novelProgress.updateOne({ userId, "last.bookId": book.id }, { $set: { "last.sends": 0 } });

  try {
    const user = ObjectId.isValid(userId) ? await users.findOne({ _id: new ObjectId(userId) }) : null;
    if (!user?.email || isKindleAddress(user.email)) return;
    await sendPlainEmail(nudgeSenderFromEnv({ requireReplyTo: false }), user.email, {
      subject: `${book.title} is paused`,
      text: [
        "Hi,",
        "",
        `Your daily reading of ${book.title} is set to repeat until you mark it done, and the same reading has now come back ${NOVEL_REPEAT_CAP} days in a row. So that it doesn't keep piling up, I've paused it.`,
        "",
        `Whenever you're ready, switch it back on and it picks up at the same place: ${APP_URL}/dashboard?tab=novel`,
        "",
        "If you'd rather the next reading just arrive each day, choose \"Advance daily\" there instead.",
        "",
        "Ronan",
      ].join("\n"),
    });
  } catch (err) {
    console.error(`novel pause email for user ${userId} failed:`, err);
  }
}
