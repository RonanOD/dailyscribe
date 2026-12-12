import ReactMarkdown from "react-markdown";
import { getLandingContent } from "@/lib/content";
import { BUY_ME_A_COFFEE_URL } from "@/lib/site";
import { Masthead, SIGN_IN_URL } from "./_components/Masthead";
import { StartCta } from "./_components/StartCta";
import { RefLinks } from "./_components/RefLinks";
import { SiteFooter } from "./_components/SiteFooter";

function CoffeeButton() {
  return (
    <a
      className="coffee-btn"
      href={BUY_ME_A_COFFEE_URL}
      target="_blank"
      rel="noopener"
      title="Buy me a coffee"
      aria-label="Buy me a coffee"
    >
      <img src="/uploads/vignette-coffee1.png" alt="" width={50} height={50} />
    </a>
  );
}

export default function HomePage() {
  const content = getLandingContent();

  return (
    <div className="page">
      <Masthead />

      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div>
              <span className="dateline">{content.dateline}</span>
              <h2 className="hero-headline">{content.hero_heading}</h2>
              <p className="hero-dek">{content.hero_subheading}</p>
              <StartCta copy={content.get_started} source="site-hero" />
              <div className="hero-actions">
                <a className="btn btn--text" href="#inside">
                  See what&rsquo;s inside &#8595;
                </a>
                <a
                  className="btn"
                  href={content.sample_edition.file}
                  target="_blank"
                  rel="noopener"
                >
                  {content.sample_edition.button_label}
                </a>
                <CoffeeButton />
              </div>
            </div>
            <div className="hero-art">
              <img src={content.hero_image} alt={content.hero_image_alt} width={420} height={460} />
            </div>
          </div>
        </section>

        <section className="demo" id="watch">
          <div className="container demo-grid">
            <div className="demo-main">
              <p className="kicker">Watch it work</p>
              <h2 className="demo-title">Two minutes, one real edition.</h2>
              <p className="demo-dek">
                Opening the day&rsquo;s PDF on a Kindle Scribe &mdash; the news sections, the
                Home&nbsp;Assistant briefing, Kanji practice, and the write-in crossword.
              </p>
              {/* YouTube video ID ajOA1lpTtQI — see the marketing brief. nocookie + lazy. */}
              <div className="demo-embed">
                <iframe
                  src="https://www.youtube-nocookie.com/embed/ajOA1lpTtQI"
                  title="Daily Scribe — a morning edition on the Kindle Scribe"
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
            <aside className="demo-sample">
              <p className="kicker">Peek inside</p>
              <div className="demo-pages">
                <img
                  src="/uploads/sample-news.png"
                  alt="A news page from a sample edition — RTÉ headlines set like a newspaper"
                  width={900}
                  height={1273}
                  loading="lazy"
                />
                <img
                  src="/uploads/sample-crossword.png"
                  alt="The write-in crossword page from a sample edition, answers penned into the grid"
                  width={900}
                  height={1273}
                  loading="lazy"
                />
              </div>
              <div className="demo-actions">
                <a
                  className="btn"
                  href={content.sample_edition.file}
                  target="_blank"
                  rel="noopener"
                >
                  {content.sample_edition.button_label}
                </a>
                <CoffeeButton />
              </div>
            </aside>
          </div>
        </section>

        <section className="teasers" id="inside">
          <div className="container teaser-grid">
            {content.teasers.map((teaser) => (
              <div className="teaser" key={teaser.anchor}>
                <p className="kicker">{teaser.kicker}</p>
                <h3 className="teaser-title">{teaser.title}</h3>
                <p className="teaser-dek">{teaser.body}</p>
                <a className="teaser-link" href={`#${teaser.anchor}`}>
                  Read more &rarr;
                </a>
              </div>
            ))}
          </div>
        </section>

        <section className="how">
          <div className="container">
            <h2 className="how-title">How your edition gets made</h2>
            <div className="how-grid">
              {content.how_it_works.map((step) => (
                <div className="how-step" key={step.numeral}>
                  <p className="how-numeral">{step.numeral}</p>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="sample" id="sample">
          <div className="container">
            <div className="sample-box">
              <div>
                <p className="kicker">{content.sample_edition.kicker}</p>
                <h2 className="sample-headline">{content.sample_edition.heading}</h2>
                <p className="sample-body">{content.sample_edition.body}</p>
              </div>
              <div className="sample-actions">
                <a
                  className="btn btn--primary"
                  href={content.sample_edition.file}
                  target="_blank"
                  rel="noopener"
                >
                  {content.sample_edition.button_label}
                </a>
                <CoffeeButton />
              </div>
            </div>
          </div>
        </section>

        {content.features.map((feature) => (
          <section
            key={feature.id}
            id={feature.id}
            className={`feature${feature.media_right ? " feature--media-right" : ""}`}
          >
            <div className="container feature-grid">
              {feature.media_right ? (
                <>
                  <FeatureBody feature={feature} />
                  <div className="feature-art">
                    <img src={feature.image} alt={feature.image_alt} width={220} height={220} />
                  </div>
                </>
              ) : (
                <>
                  <div className="feature-art">
                    <img src={feature.image} alt={feature.image_alt} width={220} height={220} />
                  </div>
                  <FeatureBody feature={feature} />
                </>
              )}
            </div>
          </section>
        ))}
      </main>

      <section className="plainmail">
        <div className="container plainmail-grid">
          <div className="plainmail-art">
            <img
              src={content.plain_email_note.image}
              alt={content.plain_email_note.image_alt}
              width={220}
              height={160}
            />
          </div>
          <div>
            <h2 className="plainmail-headline">{content.plain_email_note.heading}</h2>
            <p className="plainmail-body">{content.plain_email_note.body}</p>
          </div>
        </div>
      </section>

      <section className="readers">
        <div className="container">
          <h2 className="readers-title">Built for people who still like paper</h2>
          <p className="readers-sub">A few of the mornings Daily Scribe was made for.</p>
          <div className="readers-grid">
            {content.vignettes.map((vignette) => (
              <div className="readers-card" key={vignette.caption}>
                <img src={vignette.image} alt={vignette.image_alt} width={92} height={92} />
                <p>{vignette.caption}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {content.testimonials && content.testimonials.length > 0 && (
        <section className="testimonials" id="readers-say">
          <div className="container">
            <h2 className="testimonials-title">From our readers</h2>
            <div className="testimonials-grid">
              {content.testimonials.map((t) => (
                <figure className="testimonial" key={t.quote}>
                  <blockquote>{t.quote}</blockquote>
                  <figcaption>{t.attribution}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="opensource" id="open-source">
        <div className="container opensource-grid">
          <div>
            <h2 className="opensource-headline">{content.open_source.heading}</h2>
            <p className="opensource-body">{content.open_source.body}</p>
            <a className="btn btn--primary" href={content.open_source.link_url} target="_blank" rel="noopener">
              {content.open_source.link_label}
            </a>
          </div>
          <div className="opensource-art">
            <img src={content.open_source.image} alt={content.open_source.image_alt} width={220} height={160} />
          </div>
        </div>
      </section>

      <section className="final-cta" id="get-started">
        <div className="container">
          <h2>{content.get_started.heading}</h2>
          <p>{content.get_started.body}</p>
          <StartCta copy={content.get_started} source="site-footer" />
          <p className="final-cta-signin">
            Already reading? <a href={SIGN_IN_URL}>Sign in</a>
          </p>
        </div>
      </section>

      <SiteFooter />
      <RefLinks />
    </div>
  );
}

function FeatureBody({
  feature,
}: {
  feature: ReturnType<typeof getLandingContent>["features"][number];
}) {
  return (
    <div>
      <p className="kicker">{feature.kicker}</p>
      <h2 className="feature-headline">{feature.title}</h2>
      <ReactMarkdown components={{ p: (props) => <p className="feature-body" {...props} /> }}>
        {feature.body}
      </ReactMarkdown>
      <p className="feature-note">
        {feature.coming_soon && <span className="stamp">Coming Soon</span>}
        {feature.is_new && <span className="stamp">New</span>} {feature.note}
      </p>
    </div>
  );
}
