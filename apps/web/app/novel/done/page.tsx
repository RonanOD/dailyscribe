import { describeNovelDoneToken, markNovelReadingDone, parseNovelDoneToken } from "@dailyscribe/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Mark as read · Daily Scribe", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * "Mark it as read" for repeat-mode readers who read on a phone or computer
 * (the link on a reading's Done page). Opening the link changes nothing:
 * mail scanners open links on their own, so it takes the button. The token
 * in the link is the only key, as with mail-back (see novelDoneToken).
 */
export default async function NovelDonePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; result?: string }>;
}) {
  const { t = "", result } = await searchParams;
  const parsed = parseNovelDoneToken(t);
  const info = parsed ? await describeNovelDoneToken(parsed.inboundToken, parsed.start) : null;

  async function markDone(formData: FormData) {
    "use server";
    const token = String(formData.get("t") ?? "");
    const p = parseNovelDoneToken(token);
    const res = p ? await markNovelReadingDone(p.inboundToken, p.start) : { ok: false as const };
    redirect(`/novel/done?t=${encodeURIComponent(token)}&result=${res.ok ? "done" : "stale"}`);
  }

  let body: React.ReactNode;
  if (result === "done") {
    body = (
      <p>
        Marked as read. Your next edition carries the next reading{info ? ` of ${info.title}` : ""}.
      </p>
    );
  } else if (!info) {
    body = <p>This link doesn&apos;t match a reading. It may be from an old edition.</p>;
  } else if (!info.current || result === "stale") {
    body = (
      <p>
        That reading of {info.title} is already marked as read, or a newer one has gone out since. Nothing to do.
      </p>
    );
  } else {
    const label = info.count > 1 ? `readings ${info.start + 1} and ${info.start + 2}` : `reading ${info.start + 1}`;
    body = (
      <>
        <p>
          Finished {label} of {info.total} of <strong>{info.title}</strong>?
        </p>
        <form action={markDone}>
          <input type="hidden" name="t" value={t} />
          <button className="button" type="submit">
            Yes, send me the next reading
          </button>
        </form>
      </>
    );
  }

  return (
    <main className="landing">
      <section className="card">
        <h1>
          <a className="heading-link" href="https://dailyscribe.ca/">
            Daily Scribe
          </a>
        </h1>
        <h2>Mark as read</h2>
        {body}
        <p className="muted signin-note">
          <Link href="/dashboard?tab=novel">Your reading settings</Link>
        </p>
      </section>
    </main>
  );
}
