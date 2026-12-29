import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ObjectId } from "mongodb";
import {
  collections,
  decryptSecret,
  getDndCampaign,
  getNovelBook,
  NOVEL_BOOKS,
  parseNovelConfig,
  isKindleAddress,
  kindleSendsPaused,
  isTextSize,
  type DndCampaign,
  type BbcNewsConfig,
  type CbcNewsConfig,
  type CustomFeedsConfig,
  type KanjiSubmission,
  type NovelProgress,
  type RteNewsConfig,
} from "@dailyscribe/core";
import { auth, signIn, signOut } from "@/auth";
import { DRIVE_PROVIDER } from "@/lib/google-drive";
import { canUseDrive } from "@/lib/session";
import { BUY_ME_A_COFFEE_URL } from "@/lib/site";
import { AccountActions } from "./account-actions";
import { DashboardForm } from "./dashboard-form";

export const runtime = "nodejs";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; drive?: string }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    return (
      <main className="landing">
        <section className="card">
          <h1>
            <a className="heading-link" href="https://dailyscribe.ca/">
              Daily Scribe
            </a>
          </h1>
          <p className="muted">Sign in or create your account to set up your daily edition.</p>
          {(await searchParams).error === "kindle" && (
            <p className="signin-error" role="alert">
              That&apos;s a Kindle address, and a Kindle can&apos;t open sign-in links. Use your regular
              email here; you&apos;ll add your Kindle&apos;s address during setup.
            </p>
          )}

          <form
            className="signin-email"
            action={async (formData: FormData) => {
              "use server";
              const email = String(formData.get("email") ?? "").trim();
              if (isKindleAddress(email)) redirect("/dashboard?error=kindle");
              await signIn("resend", { email, redirectTo: "/dashboard" });
            }}
          >
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              aria-label="Email address"
            />
            <button className="button" type="submit">
              Email me a sign-in link
            </button>
          </form>

          <div className="signin-oauth">
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/dashboard" });
              }}
            >
              <button className="button button--secondary" type="submit">
                Continue with Google
              </button>
            </form>
            <form
              action={async () => {
                "use server";
                await signIn("github", { redirectTo: "/dashboard" });
              }}
            >
              <button className="button button--secondary" type="submit">
                Continue with GitHub
              </button>
            </form>
          </div>

          <p className="muted signin-note">
            New here? Any of these creates your account, free. Use the same method each time you
            sign in.
          </p>
        </section>
      </main>
    );
  }

  const userId = session.user.id;
  const { users, subscriptions, userSecrets } = await collections();

  const allSubs = await subscriptions.find({ userId }).toArray();

  // First-run: a user with no subscriptions who hasn't finished onboarding is
  // sent to the guided flow. The subscription-count guard means a user who
  // configured services some other way is never redirected.
  const user = ObjectId.isValid(userId) ? await users.findOne({ _id: new ObjectId(userId) }) : null;
  if (allSubs.length === 0 && !user?.onboardedAt) redirect("/onboarding");
  const textSize = isTextSize(user?.textSize) ? user.textSize : "standard";

  const subByService = new Map(allSubs.map((s) => [s.service, s]));
  const cbcSub = subByService.get("cbc") ?? null;
  const bbcSub = subByService.get("bbc") ?? null;
  const rteSub = subByService.get("rte") ?? null;
  const haSub = subByService.get("ha-summary") ?? null;
  const kanjiSub = subByService.get("kanji") ?? null;
  const crosswordSub = subByService.get("universal-crossword") ?? null;
  const dndSub = subByService.get("dnd") ?? null;
  const chessSub = subByService.get("chess") ?? null;
  const feedsSub = subByService.get("feeds") ?? null;
  const novelSub = subByService.get("novel") ?? null;
  const digestSub = subByService.get("digest") ?? null;
  const disabledSub = allSubs.find((s) => s.disabledReason) ?? null;
  const secretDocs = await userSecrets.find({ userId }).toArray();
  const driveConnected = secretDocs.some((d) => d.provider === DRIVE_PROVIDER);
  const drive =
    driveConnected || (await canUseDrive())
      ? { connected: driveConnected, outcome: (await searchParams).drive }
      : undefined;
  const haDoc = secretDocs.find((d) => d.provider === "ha");
  let haUrl: string | undefined = undefined;
  if (haDoc) {
    try {
      const parsed = JSON.parse(decryptSecret(haDoc.data)) as { url?: string };
      haUrl = parsed.url;
    } catch {
      // Ignore
    }
  }

  const novelDoc = novelSub ? await (await collections()).novelProgress.findOne({ userId }) : null;
  const dndDoc = dndSub ? await (await collections()).dndCampaigns.findOne({ userId }) : null;

  const configured = {
    ha: Boolean(haDoc),
    haUrl,
  };

  // Inbound reply address — the same my@dailyscribe.ca address every user
  // already has to know as the outbound sender, doing double duty as the
  // shared inbound address for every service (routing is done via metadata
  // embedded in the mailed-back PDF, not the address). Only relevant once
  // the user has actually configured the Kanji service; shown even before
  // their first send so they can save it as a contact on their Kindle
  // Scribe ahead of time (though it's likely already saved, as the sender).
  let inboundAddress: string | null = null;
  let lastSubmission: KanjiSubmission | null = null;
  if (kanjiSub) {
    const inboundDomain = process.env.RESEND_INBOUND_DOMAIN;
    if (inboundDomain) {
      inboundAddress = `my@${inboundDomain}`;
    }
    const { kanjiSubmissions } = await collections();
    lastSubmission = await kanjiSubmissions.findOne({ userId }, { sort: { receivedAt: -1 } });
  }

  // Server-rendered, so a plain toLocaleString() would use the server's own
  // timezone (UTC on Vercel) rather than the user's — format explicitly in
  // whatever timezone they've set for their delivery.
  const lastSubmissionFormatted = lastSubmission
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: kanjiSub?.config.timezone || "UTC",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(lastSubmission.receivedAt)
    : null;

  const CHECK_LABEL: Record<string, string> = { matched: "matched", unclear: "unclear", no_attempt: "not attempted" };

  return (
    <main className="dashboard">
      <header className="topbar">
        <h1>
          <a className="heading-link" href="https://dailyscribe.ca/">
            Daily Scribe
          </a>
        </h1>
        <div className="who">
          {session.user.email?.toLowerCase() === process.env.ADMIN_EMAIL?.toLowerCase() && (
            <a href="/admin">Admin</a>
          )}
          <span>{session.user.email ?? session.user.name}</span>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <button className="link" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>

      <Suspense fallback={null}>
      <DashboardForm
        cbc={cbcSub ? { config: cbcSub.config as CbcNewsConfig, enabled: cbcSub.enabled } : null}
        bbc={bbcSub ? { config: bbcSub.config as BbcNewsConfig, enabled: bbcSub.enabled } : null}
        rte={rteSub ? { config: rteSub.config as RteNewsConfig, enabled: rteSub.enabled } : null}
        ha={haSub ? { config: haSub.config, enabled: haSub.enabled } : null}
        kanji={kanjiSub ? { config: kanjiSub.config, enabled: kanjiSub.enabled } : null}
        crossword={crosswordSub ? { config: crosswordSub.config, enabled: crosswordSub.enabled } : null}
        dnd={dndSub ? { config: dndSub.config, enabled: dndSub.enabled, status: dndStatusLine(dndDoc) } : null}
        chess={chessSub ? { config: chessSub.config, enabled: chessSub.enabled } : null}
        novel={novelSub ? { config: { ...novelSub.config, ...parseNovelConfig(novelSub.config) }, enabled: novelSub.enabled, status: novelStatusLine(novelDoc, parseNovelConfig(novelSub.config).bookId) } : null}
        novelBooks={NOVEL_BOOKS.map((b) => ({ id: b.id, title: b.title, author: b.author, readings: b.readings }))}
        feeds={feedsSub ? { config: feedsSub.config as CustomFeedsConfig, enabled: feedsSub.enabled } : null}
        digestEnabled={digestSub?.enabled ?? false}
        textSize={textSize}
        configured={configured}
        kindlePaused={kindleSendsPaused()}
        drive={drive}
        deliveryAlert={disabledSub?.disabledReason ?? undefined}
        afterFields={
          kanjiSub && (
            <section key="kanji-check-in" className="section">
              <h2>Kanji practice check-in</h2>
              {inboundAddress ? (
                <>
                  <p className="hint">
                    Mail the marked-up PDF back to <code>{inboundAddress}</code> — the same address Daily Scribe
                    sends from, so it&apos;s easy to remember (worth saving as a Send-to contact on your Kindle
                    Scribe too, for one-tap replies). Each day&apos;s PDF carries a hidden marker that ties it
                    back to your account, so we&apos;ll know it&apos;s yours and check which characters you
                    attempted. Send the PDF itself (e.g. via Kindle Scribe&apos;s Send/Export after marking it up) — a photo of
                    a printed page won&apos;t work.
                  </p>
                  {lastSubmission ? (
                    <>
                      <p className="hint">Last submission received: {lastSubmissionFormatted}</p>
                      {lastSubmission.status === "processed" &&
                        lastSubmission.checkResults &&
                        lastSubmission.checkResults.length > 0 && (
                          <p className="hint">
                            {lastSubmission.checkResults.filter((r) => r.status === "matched").length}/
                            {lastSubmission.checkResults.length} matched —{" "}
                            {lastSubmission.checkResults
                              .map((r) => `${r.char} (${CHECK_LABEL[r.status]})`)
                              .join(", ")}
                          </p>
                        )}
                      {lastSubmission.status === "processed" && lastSubmission.checkResults?.length === 0 && (
                        <p className="hint">
                          No expected characters were on record for this submission, so there was nothing to check.
                        </p>
                      )}
                      {lastSubmission.status === "failed" && (
                        <p className="hint">
                          We received this submission, but the automatic check couldn&apos;t be completed.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="hint">No submissions received yet.</p>
                  )}
                </>
              ) : (
                <p className="hint">Inbound email isn&apos;t configured yet.</p>
              )}
            </section>
          )
        }
      />
      </Suspense>

      <AccountActions
        anyEnabled={allSubs.some((s) => s.enabled)}
        breakUntil={
          allSubs
            .map((s) => s.resumeAt)
            .filter((d): d is Date => d instanceof Date)
            .sort((a, b) => a.getTime() - b.getTime())[0]
            ?.toISOString()
        }
      />

      <footer className="dashboard-footer">
        <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noopener">
          Buy Me a Coffee
        </a>
      </footer>
    </main>
  );
}

/** One read-only line for the dashboard's DnD tab: where the player's game stands. */
function dndStatusLine(doc: DndCampaign | null): string | undefined {
  if (!doc) return undefined;
  const { character: ch, gameState: gs } = doc;
  const adventure = getDndCampaign(gs.campaignId).campaignName.replace(" (Solo Edition)", "");
  const hero = `${ch.name}, level ${ch.level} ${ch.class}`;
  switch (gs.status) {
    case "awaiting_character":
      return "Waiting for your first page: fill in a hero, tick an adventure and mail it back.";
    case "won":
      return `${hero} cleared ${adventure}. Your next page lets you keep them and pick another adventure.`;
    case "dead":
      return `${ch.name} fell in ${adventure}. Your next page lets you make a new hero.`;
    default: {
      const room = getDndCampaign(gs.campaignId).nodes[gs.currentNode]?.title ?? gs.currentNode;
      const last = doc.updatedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      return `${hero} · ${adventure} · ${room} · HP ${ch.currentHp}/${ch.maxHp} · last move ${last}`;
    }
  }
}

/** One read-only line for the Novel tab: how far along the chosen book is. */
function novelStatusLine(doc: NovelProgress | null, bookId: string): string | undefined {
  const book = getNovelBook(bookId);
  if (!doc || !book) return undefined;
  const place = doc.places[bookId];
  if (doc.last?.bookId === bookId && doc.last.kind === "finished") {
    return `You finished ${book.title}. Pick your next book above.`;
  }
  if (!place || place.index === 0) return `${book.title} starts with your next edition.`;
  if (place.index >= book.readings) return `${book.title}: the last reading has gone out.`;
  return `${book.title}: reading ${place.index + 1} of ${book.readings} is next.`;
}
