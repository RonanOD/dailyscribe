// Shared call-to-action rendered at the foot of every guide. Kept out of the
// Markdown so the copy and the per-guide ?ref= tag stay in one place.
export function GuideCta({ slug }: { slug: string }) {
  return (
    <aside className="guide-cta">
      <h2>Let Daily Scribe do this for you</h2>
      <p>
        Daily Scribe builds your edition every morning and saves it to your Google Drive,
        ready to import on your Kindle Scribe, or emails it to your inbox. It&rsquo;s free, and setup takes about five
        minutes.
      </p>
      <p className="guide-cta-actions">
        <a className="btn btn--primary" href={`https://my.dailyscribe.ca/start?ref=guide-${slug}`}>
          Start your edition
        </a>
        <a
          className="btn btn--text"
          href="/uploads/daily-scribe-sample-digest.pdf"
          target="_blank"
          rel="noopener"
        >
          See a sample edition (PDF)
        </a>
      </p>
    </aside>
  );
}
