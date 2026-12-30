# Daily Scribe — CLAUDE.md

## Vision

Turn the single-tenant [nyt-crossword-to-kindle](https://github.com/RonanOD/nyt-crossword-to-kindle)
tool into **[dailyscribe.ca](https://dailyscribe.ca)** — a SaaS where Kindle Scribe and
other e-reader users sign up, pick from a catalog of daily "services," and receive a
customized PDF (or bundle of PDFs) emailed to their device on a schedule they control.

The Kindle Scribe is locked down by Amazon but accepts PDFs by email. Daily Scribe turns
that one open channel into a personalized daily delivery — and, longer term, can read back
handwritten responses the user sends from the device.

## Where we're starting from

The reference project ([nyt-crossword-to-kindle](https://github.com/RonanOD/nyt-crossword-to-kindle))
is **single-tenant**: one user, one `.env`, one set of cookies, run via Docker on a cron.

- **Stack:** Python + shell scripts, orchestrated by `docker-compose`, scheduled daily (timezone-aware).
- **Pipeline:** download source → render PDF → email to Kindle via Gmail (App Password).
- **Services already built:** NYT crossword (4 layouts), CBC News (RSS → PDF), Home Assistant
  morning summary (via Gemini), DnD 5e content. Telegram is an alternative delivery channel.
- **Per-user config today:** lives entirely in `.env` + `cookies.nyt.txt` — not multi-tenant.

The core value (source → PDF → email) is proven. The SaaS work is wrapping it in
multi-tenancy, accounts, a config UI, scheduling, and billing.

## Current implementation (chosen stack)

This repo is now a **pnpm + Turborepo monorepo**. The first milestone — NYT crossword
emailed to the owner's Kindle, on multi-tenant-ready foundations — is built and verified
(install, unit tests, typecheck, production build).

- **Frontend + backend:** **Next.js (App Router)**, split across **two apps in one monorepo,
  two Vercel projects**: `apps/web` — the dashboard/auth/API, deployed to the existing
  `dailyscribe` Vercel project (Root Directory = `apps/web`), now serving **`my.dailyscribe.ca`**
  (chosen to echo `my@dailyscribe.ca`, the mail-back address users already know) — and
  `apps/marketing` — the public promotional site, its own Vercel project (Root Directory =
  `apps/marketing`), serving the apex **`dailyscribe.ca`** + `www` (replacing the old static
  `index.html` placeholder). The two are decoupled deliberately: marketing content/copy edits
  redeploy independently of the dashboard/API code.
- **Database:** **MongoDB Atlas** — a dedicated DailyScribe project / free M0 cluster, fully
  isolated. Accessed only via `MONGODB_URI`; db name `dailyscribe`.
- **Auth:** **Auth.js (NextAuth v5)** with the MongoDB adapter — **email magic-link (Resend),
  Google OAuth, and GitHub OAuth**. **Open sign-ups since Nov 2026** (out of beta, after the
  Resend Pro upgrade lifted the 100/day cap): `ALLOW_NEW_SIGNUPS="true"` in production; unset,
  the `signIn` gate falls back to invite-only (emails already in `users`). The marketing CTAs
  link to `my.dailyscribe.ca/start?ref=…`, which keeps the ref (the page's `?ref=`, else the
  referring host) in a cookie that `events.createUser` stamps on `users.ref` + `createdAt`;
  the daily `signup-report` lists new accounts by source. The old waitlist
  endpoint (`POST /api/waitlist`) was retired in Dec 2026 (it answers 410 with a sign-up link)
  after bots started posting junk to it; `approve-waitlist.mjs` still manages past rows and nudges. All three providers set
  `allowDangerousEmailAccountLinking` (each verifies the address) so a seeded stub / second
  method attaches cleanly.
- **Scheduling:** a **Cloudflare Worker cron trigger** (`workers/dispatch-cron`) hits
  `GET /api/cron/dispatch` (guarded by `CRON_SECRET`) every 10 min — timezone-aware,
  exactly-once per day via a `deliveries` marker row. Fallbacks: the **GitHub Actions
  workflow** (`.github/workflows/dispatch.yml`; GitHub's `schedule` only fired 6-7x/day,
  which is why the Worker took over in Oct 2026) and a once-daily **Vercel Cron**
  (`apps/web/vercel.json`). (Vercel Hobby cron alone only fires daily,
  too coarse to honour per-subscriber delivery times across timezones; native hourly
  Vercel Cron on Pro would replace the workflow.)
- **Email delivery:** **Resend**, sending from the single verified address
  `Daily Scribe <my@dailyscribe.ca>` (users whitelist it once in their Kindle settings; service
  identity lives in the subject line). One app-wide `RESEND_API_KEY` — **no per-user email
  credentials**. DNS (DKIM/SPF/DMARC) is verified on `dailyscribe.ca` via Cloudflare.
  Inbound (e.g. `dnd@` for the Phase 5 return path) is deferred; receiving addresses don't
  need Kindle whitelisting, so per-service inbound stays open.
- **Shared code:** `packages/core` (framework-free TS) — Mongo client, AES-256-GCM secret
  crypto, the `ServicePlugin` interface + registry, the NYT plugin, and the `Deliverer`
  abstraction (Resend-only; the Kindle round trip is verified end-to-end). `packages/theme` —
  the CSS palette (cream/ink/red-accent, oklch) and shared `next/font` config (Playfair Display
  + PT Serif) both `apps/web` and `apps/marketing` import, so the product and the marketing
  site read as one brand.
- **Content editing:** `apps/marketing` ships a **Decap CMS** admin at `/admin` — git-based,
  no database; edits to the landing page's copy/images commit straight to this repo
  (`apps/marketing/content/landing.yml` + `public/uploads`) and Vercel redeploys on push. See
  `SETUP.md`'s "Decap CMS" section for the (separate, `repo`-scope) GitHub OAuth app it needs.
- **Renderers:** **NYT needs no rendering** (NYT serves a ready-made PDF) and **CBC renders in
  pure TS** (`@react-pdf/renderer` in `apps/web`). Truly render-heavy services (e.g. HA) may
  arrive as **Python renderer workers** in `workers/`, behind the same `ServicePlugin.run()`
  contract.

See `SETUP.md` for environment variables, Atlas/Vercel setup, and end-to-end verification.

## Target architecture (SaaS)

```
┌─────────────┐     ┌──────────────┐     ┌─────────────────────┐
│  Web app    │────▶│  API / Auth  │────▶│  Per-user config DB │
│ (signup,    │     │  (accounts,  │     │  (services, schedule│
│  service    │     │  billing)    │     │   delivery email)   │
│  picker)    │     └──────┬───────┘     └─────────┬───────────┘
└─────────────┘            │                       │
                           ▼                       ▼
                   ┌────────────────────────────────────────┐
                   │  Scheduler (per-user cron / job queue)   │
                   └───────────────────┬──────────────────────┘
                                       ▼
                   ┌────────────────────────────────────────┐
                   │  Service plugins (NYT, CBC, HA, DnD, …)  │  ← reuse existing Python
                   │  each: fetch → render PDF                 │
                   └───────────────────┬──────────────────────┘
                                       ▼
                   ┌────────────────────────────────────────┐
                   │  Delivery (email→Kindle, Telegram)       │
                   └──────────────────────────────────────────┘
```

### Key design principles
- **Service plugin model.** Each daily service is a self-contained plugin with a common
  interface (`fetch() → render_pdf()`), so new services (Kanji, classic novels, food
  tracking) drop in without touching the core.
- **Per-user secrets, isolated.** NYT cookies, HA tokens, etc. are per-user and must be
  encrypted at rest — never shared across tenants.
- **Reuse before rewrite.** Port the proven Python renderers from the reference repo rather
  than reimplementing; wrap them in the plugin interface.

## Roadmap

- [x] **Phase 0 — Foundations.** Plugin interface (`ServicePlugin`) + registry, committed and
      live. Plugins registered: NYT crossword (pure TS, no rendering needed), CBC/BBC/RTÉ News,
      Home Assistant summary, Kanji-a-day, and a self-generated write-in Crossword (Gemini word
      list + `crossword-layout-generator` grid, answer key behind a spacer page, no mail-back needed),
      and **Chess Puzzles** (Oct 2026, DAI-22: 1-4 a day from a bundled, CC0 Lichess puzzle
      subset, 2,000 per difficulty band, regenerated by `packages/core/scripts/build-chess-data.mjs`;
      stateless date-based rotation like the crossword, pieces drawn with a DejaVu Sans glyph
      subset since the Lichess piece art is CC BY-SA, solutions behind a spacer page), and
      **Your Feeds** (Oct 2026, DAI-25: up to 10 user-added RSS/Atom feeds, e.g. US local news
      or Substack, asked for in churn feedback; feeds are checked on add via `/api/feeds/check`,
      which also finds the feed behind a pasted homepage; every fetch goes through
      `fetchPublicUrl`, which re-checks each redirect against the SSRF guard and caps size;
      daily editions carry only posts from the last ~day and send nothing on a quiet day,
      while "Send test now" ignores that window; headlines + short summaries only, like the
      other news services, never laid-out post HTML, to keep PDFs small; first in the catalog,
      so it leads the digest's table of contents. CBC/BBC/RTÉ now share its fetch/parse/render code in `apps/web/lib/plugins/news.tsx`),
      and **Classic Novel** (Dec 2026: 27 public-domain books from Standard Ebooks' CC0 GitHub repos,
      split by `packages/core/scripts/build-novel-data.mjs` into ~2,500-word, ~10-minute readings lined
      up with chapters; the catalog is committed as `data/novels.json`, the text lives in the
      `novelReadings` collection (`--upload`). 10 or 20 minutes a day. "Advance daily" by default;
      opt-in "repeat until done" resends a reading until the reader ticks Done and mails the page back
      (`dailyscribe:novel:<token+index>`, pixel-darkness read, no AI) or uses the confirm page at
      `/novel/done` (a button, since mail scanners open links), and pauses after 7 days of the same
      reading. A finished book gets a "What's next" page (`dailyscribe:novelnext:`). Rules in
      `packages/core/src/novel.ts`; the place per book is kept as a word offset too, so a re-split
      keeps readers where they were) —
      plus a **Digest** pseudo-service (`runner.ts`) that bundles whichever of a user's other
      services are enabled into one PDF/email, with a branded cover + linked table of contents
      page and per-member failure isolation (one service erroring drops just its section, not
      the whole digest). Python renderer workers still deferred to the services that actually
      need them (none yet — every plugin renders in pure TS via `@react-pdf/renderer`).
- [x] **Phase 1 — Multi-tenancy.** Auth.js accounts, MongoDB config (`subscriptions`), and
      encrypted per-user secrets (`userSecrets`, AES-256-GCM) replace `.env`/cookies.
- [~] **Phase 2 — Web app.** Login + dashboard (service config, secrets, send-test-now, digest
      checkbox) shipped. A separate `apps/marketing` promotional site (broadsheet-newspaper
      aesthetic, `dailyscribe.ca`/`www`) with a Decap CMS admin for its copy/images has also
      landed. **Open-to-more-users groundwork (Aug 2026):** email + Google sign-in, waitlist
      form + `approve-waitlist.mjs`, Mongo-backed rate limiting (`lib/rate-limit.ts`) on
      send-test-now, SSRF guard on the HA URL (`assertPublicHttpUrl`), Kindle-email validation,
      Vercel Web Analytics on both apps, `ensureIndexes()` for the idempotency/uniqueness
      indexes. **Onboarding (Sep 2026):** a dedicated `/onboarding` flow (Kindle setup with an
      annotated Amazon-whitelist guide → pick services → schedule) that new users are redirected
      into from `/dashboard` (gated on `users.onboardedAt` + zero subscriptions); a framework-free
      `apps/web/lib/service-catalog.ts` metadata module (id/label/icon/blurb/needsSecret/
      onboarding flag) now drives the dashboard tab list, the onboarding picker, the
      subscriptions-route whitelist, and `DIGEST_MEMBER_SERVICES`. The per-service config
      `<section>`s in `dashboard-form.tsx` stay hand-written. **Activation emails (Oct 2026):**
      a funnel check found 41 of 71 users were approved invitees who never signed in, so
      `packages/core/src/onboarding-nudges.ts` adds once-per-user emails (stamped on
      `users.nudges`): a one-off `reinvite` (`approve-waitlist.mjs --reinvite`), plus automatic
      `inviteReminder` (4 days after an unused invite) and `finishSetup` (2 days after a sign-in
      with no services) that ride the dispatch cron when `ONBOARDING_NUDGES_ENABLED="true"`.
      Sent as "Ronan at Daily Scribe" with `MAIL_REPLY_TO` (required, so replies don't hit the
      `my@` mail-back inbox). **Leaving (Oct 2026, DAI-34):** a closed "Stop deliveries or
      delete your account" panel under the dashboard settings: "Stop all deliveries" switches
      every service off but keeps the account; "Delete my account" (type "delete") removes the
      user and every row keyed to them (`packages/core/src/account.ts`). Both take an optional
      "what didn't work?" answer, stored in `accountFeedback` (delete rows keep no id/email)
      and listed in the admin `signup-report`. **Dec 2026:** "Take a break" (1, 2 or 4 weeks) sits above
      them, after two "too much to read" leavers in a day: it switches everything off with
      `subscriptions.resumeAt` + a `disabledReason` banner, the dispatch cron switches it back on
      (`resumeBreaks`), and "Resume now" ends it early. New news subscriptions default to 5 stories
      per feed, down from 9. Then a **Text size** setting (Standard / Large 1.25× / Extra large 1.5×,
      `users.textSize`, `packages/core/src/text-size.ts`) after a "hard to read on my screen" leaver:
      every PDF is A4, shrunk to fit the Kindle, so small type is tiny on a 6" device. It scales
      flowing-text pages only (news, feeds, novel reading, HA, the D&D story page); grids, boards and
      mail-back forms keep fixed coordinates. (A bigger default news size was tried and reverted: it rendered unevenly, because the PDFs use non-embedded standard fonts.) **"What's new" pages (Oct 2026):** while an
      entry in `EDITION_ANNOUNCEMENTS` (`packages/core/src/announcements.ts`) is running, each
      user's next scheduled edition opens with a one-page announcement of the items that apply to
      them (new sections they don't have, or news for ones they do), once per existing subscriber
      (`users.announcements["edition:<id>"]`). The same page is the win-back PDF that
      `announce.mjs --kindle-pdf` sends to lapsed users' Kindles. **DnD 5e (Sep 2026):** the last
      deferred catalog service landed and is now public — dashboard tab, onboarding card, and
      its own marketing feature block, after a stint behind `comingSoon: true` while its
      mail-back loop was verified against real production submissions. **Oct 2026:** a second
      adventure, The Mountain Forge (an original-text homage to The Forge of Fury, as the vault
      is to The Sunless Citadel; `DND_CAMPAIGNS` in `packages/core/src/dnd/campaign.ts`), and a
      "Your Next Adventure" page after a win or a death: keep the hero (wins only: one level up,
      +hit-die average + CON max HP, healed to full, inventory kept) or make a new one, and tick an adventure, read by pixel darkness like the move
      page so keeping a hero needs no Gemini call. **Nov 2026:** new players get the same page as
      "Your First Adventure" (fill in a hero, tick where to begin, the Sunken Vault if none), and
      the dashboard's DnD tab shows a read-only line on where the game stands. Still to do: build the
      remaining deferred catalog service (eating tracking). **Kindle check
      (Oct 2026, DAI-8):** onboarding's "I've approved the sender" checkbox became a real test
      send (`/api/onboarding/test-send`, a one-page welcome PDF) the user confirms arrived,
      since Amazon silently drops unapproved mail; the guide's Amazon screenshots became HTML
      mockups (highlighted row, placeholder device address).
- [x] **Phase 3 — Scheduling at scale.** Timezone-aware, idempotent dispatch, driven every
      ~10 min by a GitHub Actions workflow hitting `/api/cron/dispatch` (Sep 2026 — replaced
      the daily-only Vercel Hobby cron, which couldn't honour per-subscriber delivery times
      outside the owner's timezone; the daily Vercel Cron stays as a fallback). **Oct 2026:**
      GitHub's `schedule` proved best-effort (6-7 runs/day, 2-5 hour gaps, so editions
      arrived hours late), so a Cloudflare Worker cron (`workers/dispatch-cron`) became
      the primary driver, with GitHub Actions demoted to fallback.
      Bounce/complaint visibility landed (`/api/webhooks/resend-events` → `deliveryEvents`,
      auto-disables subscriptions on hard bounce / spam complaint, dashboard banner) and
      outbound attachment-size guard (`assertDeliverable`). **Retries + failure
      notifications (Oct 2026):** each scheduled send first claims a per-day
      `dispatchAttempts` row (unique index, so overlapping callers can't double-send),
      retries up to 4x/day with backoff (10m/30m/2h), gives up at once on errors only the
      user can fix (HTTP 401/403, missing config, empty digest), then emails the user once
      per service per week (`packages/core/src/dispatch-attempts.ts`) and lists the day's
      give-ups in the admin `signup-report` email. Before this, a failing subscription
      silently retried on every tick, all day, forever. After 7 give-up days in a row the
      subscription is auto-paused (`enabled: false` + `disabledReason`, like a hard bounce,
      with a pause email; `pausedAt` restarts the count if they re-enable), and the admin
      report lists only day 1 and the pause day in full, collapsing the days between.
- [ ] **Phase 4 — Billing.** Subscription tiers (e.g. free single-service vs. paid bundles).
- [~] **Phase 5 — Handwriting return path.** Live for Kanji and DnD:
      `/api/webhooks/resend-inbound` routes a mailed-back PDF by embedded page ref(s) — a single
      reply can now carry pages for *several* mail-back services at once, each trimmed and
      routed independently (fixed after a real combined Kanji+DnD reply silently dropped the
      second service's pages) — and grades/applies each. Kanji grades the whole page via Gemini
      vision (`kanjiSubmissions`, `kanjiProgress`); DnD's move-page checkboxes are read
      deterministically (pixel darkness on a rasterized page, `apps/web/lib/dnd/mark-reader.ts`)
      with only small per-field crops sent to Gemini OCR, reserving a whole-page Gemini read for
      the rare character-creation/restart page (`dndSubmissions`, `dndCampaigns`) — kept cheap at
      scale since DnD's move page has more fields than Kanji's single judgment call. Still to do:
      generalize beyond these two (e.g. crossword answers, habit tracking).

## Service catalog (from README)
NYT crossword · CBC News · BBC News · RTÉ News · Home Assistant summary · DnD 5e campaign ·
Kanji-a-day · write-in Crossword (self-generated, answer key behind a spacer page) · Chess Puzzles
(Lichess, CC0) · Your Feeds (any RSS/Atom feed) · Classic Novel (Standard Ebooks, CC0) · Track
eating. (Digest — bundle any combination of the above into one PDF/email — is a
delivery mode on top of these, not a catalog entry of its own.)

## Constraints & notes
- Amazon Kindle requires sender email allowlisting; onboarding guides users to whitelist the
  single address `my@dailyscribe.ca` once (dashboard "Kindle setup" section).
- **Kindle sends are paused (28 Dec 2026).** Amazon suspended the sender from Send to Kindle on
  27 Dec (`E012 - Email Throttle Error`), after E010 and E011 warnings on 10 and 21 Dec that landed
  unread in the `my@` inbound mail. Resend still reports such mail "delivered". While
  `KINDLE_SENDS_PAUSED` isn't `"false"`, `packages/core/src/kindle-pause.ts` skips every
  `@kindle.com` send without logging a delivery or attempt; other addresses still go out. Don't
  work around it with a new or subaddressed sender while Amazon reviews.
- **Resend is on the free plan (since 29 Dec 2026):** 100 emails a day and 3,000 a month, received
  mail included. Upgrade back to Pro before un-pausing Kindle sends, which were 60-70 a day on
  their own. `RESEND_PLAN` in `apps/web/lib/costs.ts` holds the caps for `/admin/costs`.
- **Google Drive delivery (Dec 2026, open to everyone):** `apps/web/lib/google-drive.ts`. Connecting it
  on the Delivery tab saves editions to a "1 Daily Scribe" folder in the reader's own Drive *instead of*
  emailing them, so the Kindle pause doesn't apply; they import on the Scribe by hand (Amazon has no
  auto-sync). Each save also moves our editions older than 7 days to the Drive bin. Scope is `drive.file` only: reading the Scribe's exports back would need a restricted
  scope and a yearly security assessment, so marked-up pages still come back by email to `my@`.
  Sign-up offers it too, and it's the default there while Kindle sends are paused: the consent screen comes
  after the last step, and the sign-in address is the fallback if the reader doesn't finish it.
- Watch Resend bounce/complaint metrics and Amazon throttling on the shared sender as users
  grow.
- NYT (and similar) services need the user's own subscription/cookies; respect each source's
  ToS and keep credentials user-scoped.

## Working agreements
- Decisions and current focus that aren't obvious from the code live in this file — keep the
  roadmap checkboxes current as phases land.
