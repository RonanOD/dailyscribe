// Shown above every guide while Amazon has Daily Scribe suspended from Send to
// Kindle. When deliveries resume, remove this and its use in guides/[slug], and
// restore the Kindle wording in GuideCta, layout.tsx, the FAQ, landing.yml and
// the setup guide.
const SETUP_GUIDE = "kindle-scribe-daily-delivery-setup";

export function KindlePausedNote({ slug }: { slug: string }) {
  return (
    <aside className="guide-cta" aria-label="Kindle email is paused">
      <p>
        <strong>Daily Scribe can&rsquo;t email editions to a Kindle right now.</strong> Amazon has
        suspended us from Send to Kindle, and we&rsquo;re working to resolve it. In the meantime,
        Daily Scribe can save each edition to your Google Drive, where a Kindle Scribe can import
        it, or email it to your normal inbox.{" "}
        {slug === SETUP_GUIDE ? (
          "The steps are below."
        ) : (
          <>
            The <a href={`/guides/${SETUP_GUIDE}`}>setup guide</a> has the steps.
          </>
        )}{" "}
        Sending your own documents to your Kindle isn&rsquo;t affected.
      </p>
    </aside>
  );
}
