import type { Metadata } from "next";
import { LegalPage } from "../_components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What Daily Scribe collects, why, who processes it, and how to get it deleted.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="December 29, 2026">
      <p>
        Daily Scribe (&ldquo;the service&rdquo;) is a small subscription tool that emails a
        personalised daily PDF to your Kindle Scribe, e-reader, or ordinary inbox. This page
        explains what personal information it handles and why. It is written to be read, not to
        cover every edge case; if something here is unclear, email{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>What is collected</h2>
      <ul>
        <li>
          <strong>Your email address</strong> — used to sign you in and to send your daily
          editions and account notices.
        </li>
        <li>
          <strong>Your delivery address</strong> — the Kindle or e-reader email you ask editions
          to be sent to, plus your delivery time and time zone.
        </li>
        <li>
          <strong>Your choices</strong> — which services (news, crossword, Kanji, Home Assistant
          summary, digest, &hellip;) you have enabled, and their settings.
        </li>
        <li>
          <strong>Service credentials you choose to provide</strong> — for example a Home
          Assistant URL and access token. These are encrypted at rest (AES-256-GCM) and are only
          ever used to produce your own editions. They are never shared between accounts.
        </li>
        <li>
          <strong>Delivery events</strong> — whether a message was delivered, bounced, or marked
          as spam, so failing addresses can be paused automatically.
        </li>
        <li>
          <strong>Handwriting you send back</strong> — if you use a check-in feature (e.g. Kanji
          practice), the PDF you mail back and the automated assessment of it.
        </li>
        <li>
          <strong>Referral tag</strong> — a short label for the link or site that brought you
          to Daily Scribe (for example &ldquo;reddit.com&rdquo;), stored with your account so we
          know which posts are worth writing.
        </li>
      </ul>
      <p>
        There is no advertising, no ad tracking, and no sale or sharing of personal information
        for marketing.
      </p>

      <h2>Analytics</h2>
      <p>
        Both dailyscribe.ca and my.dailyscribe.ca use Vercel Web Analytics, which records
        aggregate page views without cookies and without building a profile of you.
      </p>

      <h2>Who processes your data</h2>
      <ul>
        <li>
          <strong>Vercel</strong> — hosting for the website and application.
        </li>
        <li>
          <strong>MongoDB Atlas</strong> — the database that stores your account and settings.
        </li>
        <li>
          <strong>Resend</strong> — sending your editions and sign-in emails, and receiving any
          documents you mail back.
        </li>
        <li>
          <strong>Google (Gemini API)</strong> — only for features that assess a page you mail
          back (for example, checking which characters you attempted).
        </li>
        <li>
          <strong>Google and GitHub</strong> — only if you choose to sign in with them; they
          confirm your email address to complete sign-in. Google also stores your editions if you
          connect Google Drive.
        </li>
      </ul>

      <h2 id="google">Google user data</h2>
      <p>
        This section covers information Daily Scribe receives from Google, which only happens if
        you sign in with Google or connect Google Drive.
      </p>
      <h3>What is accessed</h3>
      <ul>
        <li>
          <strong>Sign in with Google</strong> — your name, email address, profile picture and
          Google account ID, plus the sign-in tokens Google issues. This does not give access to
          your Gmail, Drive, contacts or calendar.
        </li>
        <li>
          <strong>Google Drive</strong> — optional, and asked for separately. Daily Scribe uses
          Google&rsquo;s <code>drive.file</code> permission, which covers only the files and
          folders Daily Scribe itself creates. It cannot see, change or delete anything else in
          your Drive.
        </li>
      </ul>
      <h3>How it is used</h3>
      <ul>
        <li>
          Your Google profile details are used to create your account, sign you in, and email you
          about your account and editions.
        </li>
        <li>
          Drive access is used to create a folder for your editions, save them
          in it as PDFs, replace an edition if it is sent again on the same day, and move
          editions older than 7 days from that folder to your Drive&rsquo;s bin.
        </li>
      </ul>
      <p>
        Google user data is used only to provide these features. It is not used for advertising,
        and it is not used to develop, improve or train AI or machine learning models.
      </p>
      <h3>How it is stored and protected</h3>
      <p>
        Your profile details and sign-in tokens are stored in the Daily Scribe database, and all
        connections to it are encrypted. The token that lets Daily Scribe save to your Drive is
        additionally encrypted (AES-256-GCM) before it is stored.
      </p>
      <h3>Who it is shared with</h3>
      <p>
        Google user data is never sold, and is not shared with anyone except the providers listed
        above that run the service: Vercel (hosting), MongoDB Atlas (database) and Resend
        (sending email to your address). It would otherwise be disclosed only if the law required
        it.
      </p>
      <h3>How long it is kept, and how to remove it</h3>
      <ul>
        <li>
          <strong>Disconnect Google Drive</strong> on your dashboard at any time. The stored token
          is deleted and Daily Scribe asks Google to cancel its access. Editions still
          in your Drive stay there, and are yours to keep or delete.
        </li>
        <li>
          <strong>Delete your account</strong> on your dashboard, or by email, to delete your
          Google profile details and all stored tokens.
        </li>
        <li>
          You can also remove Daily Scribe&rsquo;s access from your{" "}
          <a href="https://myaccount.google.com/connections">Google Account settings</a>.
        </li>
      </ul>
      <p>
        Daily Scribe&rsquo;s use and transfer of information received from Google APIs adheres to
        the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements.
      </p>

      <h2>Email</h2>
      <p>
        Email from Daily Scribe is limited to sign-in links, your requested daily editions,
        delivery problems, a reminder if setup stalls, and the occasional note about new
        sections. There is no mailing list and nothing is sent on anyone else&rsquo;s behalf.
      </p>

      <h2>Retention and deletion</h2>
      <p>
        Your data is kept while your account is active. You can delete your account and its data
        at any time from your dashboard. You can also email{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> to export or delete it; requests
        are honoured within 30 days.
      </p>

      <h2>Children</h2>
      <p>The service is not directed at children under 16.</p>

      <h2>Changes</h2>
      <p>
        If this policy changes materially, the updated version will be posted here with a new
        date.
      </p>

      <h2>Contact</h2>
      <p>
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>
    </LegalPage>
  );
}
