"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BBC_FEEDS } from "@/lib/bbc-feeds";
import { CBC_FEEDS } from "@/lib/cbc-feeds";
import { RTE_FEEDS } from "@/lib/rte-feeds";
import type { ServiceCatalogEntry } from "@/lib/service-catalog";
import { DeliveryFields } from "../dashboard/delivery-fields";
import { KindleSetupGuide } from "./kindle-setup-guide";

const STEPS = ["Delivery", "Pick services", "Schedule"] as const;

/** Onboarding's Kindle check: a real test send the user confirms on the device,
 *  since Amazon silently drops mail from unapproved senders. */
type TestState = "idle" | "sending" | "sent" | "confirmed" | "missing" | "skipped";

/** Default feed key lists sent at creation so a new subscriber starts with the
 *  curated set spelled out (the plugin also falls back to these if omitted). */
const DEFAULT_FEEDS: Record<string, string[]> = {
  cbc: CBC_FEEDS.map((f) => f.key),
  bbc: BBC_FEEDS.map((f) => f.key),
  rte: RTE_FEEDS.map((f) => f.key),
};

/** Mirrors isEmailShaped in @dailyscribe/core (the API checks too). */
const EMAIL_SHAPED = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error((data.error as string) ?? `Request failed (${res.status})`);
  }
  return data;
}

export function OnboardingFlow({
  email,
  services,
  kindlePaused = false,
}: {
  email: string;
  services: ServiceCatalogEntry[];
  /** Kindle sends are paused app-wide (kindle-pause.ts in core). */
  kindlePaused?: boolean;
}) {
  const router = useRouter();
  const browserTz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "America/Toronto";

  const [step, setStep] = useState(0);

  // Step 1 — where editions go: Google Drive (connected after the last step, since
  // Google's consent screen leaves this page), a Kindle (guide + test send) or any inbox
  const [destination, setDestination] = useState<"drive" | "kindle" | "email">(kindlePaused ? "drive" : "kindle");
  const [inboxEmail, setInboxEmail] = useState(email);
  const [kindleEmail, setKindleEmail] = useState("");
  const [testState, setTestState] = useState<TestState>("idle");
  /** The address the last test went to; editing the field invalidates the check. */
  const [testedEmail, setTestedEmail] = useState("");
  const [testError, setTestError] = useState<string | null>(null);

  // Step 2 — service picks (+ Home Assistant credentials if picked)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [haUrl, setHaUrl] = useState("");
  const [haToken, setHaToken] = useState("");

  // Step 3 — schedule
  const [deliveryTime, setDeliveryTime] = useState("08:00");
  const [deliveryTz, setDeliveryTz] = useState(browserTz);
  const [bundle, setBundle] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byId = useMemo(
    () => new Map<string, ServiceCatalogEntry>(services.map((s) => [s.id, s])),
    [services],
  );
  const needsHa = useMemo(
    () => [...selected].some((id) => byId.get(id)?.needsSecret === "ha"),
    [selected, byId],
  );

  const test: TestState = kindleEmail.trim() === testedEmail ? testState : "idle";
  // An inbox needs no sender approval, so there's nothing to test. Drive keeps the
  // sign-in address, where editions go if the reader doesn't finish connecting.
  const step1Ok =
    destination === "kindle" ? test === "confirmed" || test === "skipped" : EMAIL_SHAPED.test(inboxEmail.trim());
  const deliveryEmail = destination === "kindle" ? kindleEmail.trim() : inboxEmail.trim();
  const step2Ok = selected.size > 0 && (!needsHa || (haUrl.trim() !== "" && haToken.trim() !== ""));

  function toggleService(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function sendTest() {
    const to = kindleEmail.trim();
    setTestedEmail(to);
    setTestState("sending");
    setTestError(null);
    try {
      await postJson("/api/onboarding/test-send", { kindleEmail: to });
      setTestState("sent");
    } catch (e) {
      setTestError(e instanceof Error ? e.message : String(e));
      setTestState("idle");
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const base = {
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: deliveryEmail,
      };

      if (needsHa) {
        await postJson("/api/secrets", {
          provider: "ha",
          value: { url: haUrl.trim(), token: haToken.trim() },
        });
      }

      // Create rows in catalog order so a later digest lists them predictably.
      for (const svc of services) {
        if (!selected.has(svc.id)) continue;
        const body: Record<string, unknown> = { service: svc.id, ...base, enabled: true };
        if (DEFAULT_FEEDS[svc.id]) {
          body.feeds = DEFAULT_FEEDS[svc.id];
          body.maxPerFeed = 5;
        }
        await postJson("/api/subscriptions", body);
      }

      if (bundle) {
        await postJson("/api/subscriptions", { service: "digest", ...base, enabled: true });
      }

      await postJson("/api/onboarding/complete", {});
      if (destination === "drive") window.location.assign("/api/drive/connect");
      else router.replace("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="onboarding-flow">
      <ol className="onboard-progress">
        {STEPS.map((label, i) => (
          <li key={label} className={i === step ? "active" : undefined}>
            {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="section">
          <h2>Where should your edition go?</h2>
          {kindlePaused && (
            <div className="alert" role="alert">
              <strong>Kindle delivery is paused right now.</strong> Amazon has suspended Daily Scribe from Send to
              Kindle. You can still sign up: have your editions saved to Google Drive, which a Kindle Scribe can
              import from, or sent to your normal inbox.
            </div>
          )}
          {email && <p className="hint">Signed in as {email}.</p>}
          <p className="hint">
            Daily Scribe is built for the Kindle Scribe, but every edition is just a PDF, so you can read it
            anywhere.
          </p>
          <div className="delivery-choice" role="radiogroup" aria-label="Where to deliver">
            <label className="check">
              <input
                type="radio"
                name="onboard-destination"
                checked={destination === "drive"}
                onChange={() => setDestination("drive")}
              />
              Google Drive
            </label>
            <label className="check">
              <input
                type="radio"
                name="onboard-destination"
                checked={destination === "kindle"}
                onChange={() => setDestination("kindle")}
                disabled={kindlePaused}
              />
              My Kindle{kindlePaused && " (paused)"}
            </label>
            <label className="check">
              <input
                type="radio"
                name="onboard-destination"
                checked={destination === "email"}
                onChange={() => setDestination("email")}
              />
              Just email it to me
            </label>
          </div>

          {destination === "drive" ? (
            <p className="hint">
              Each edition is saved to a &ldquo;1 Daily Scribe&rdquo; folder in your Google Drive. On a Kindle
              Scribe, open Google Drive, find the latest edition and tap Import. Editions older than 7 days are
              moved to your Drive&apos;s bin, to keep the folder tidy. After the last step, Google will
              ask you to allow this. Daily Scribe can only see the files it creates. If you don&apos;t allow it,
              your editions go to {inboxEmail.trim() || "your email"} instead.
            </p>
          ) : destination === "email" ? (
            <div className="field">
              <label htmlFor="onboard-inbox-email">Send my edition to</label>
              <input
                id="onboard-inbox-email"
                type="email"
                value={inboxEmail}
                onChange={(e) => setInboxEmail(e.target.value)}
                placeholder="you@example.com"
              />
              <p className="hint">
                Your sign-in address, unless you change it. Another e-reader&apos;s send-to address
                (PocketBook, for example) works here too. You can change this any time under
                Delivery on your dashboard.
              </p>
            </div>
          ) : (
          <>
          <KindleSetupGuide />
          <div className="field">
            <label htmlFor="onboard-kindle-email">Your Send-to-Kindle email</label>
            <input
              id="onboard-kindle-email"
              type="email"
              value={kindleEmail}
              onChange={(e) => setKindleEmail(e.target.value)}
              placeholder="you@kindle.com"
            />
          </div>
          <div className="kindle-test">
            <h3>Check it works</h3>
            {test === "idle" || test === "sending" ? (
              <>
                <p className="hint">
                  Once <code>my@dailyscribe.ca</code> is approved, we&apos;ll send a one-page welcome PDF
                  to your Kindle. Amazon gives no error if the sender isn&apos;t approved, so this is the
                  only way to know it works.
                </p>
                <button
                  type="button"
                  className="button"
                  onClick={sendTest}
                  disabled={test === "sending" || !kindleEmail.includes("@")}
                >
                  {test === "sending" ? "Sending…" : "Send a test page to my Kindle"}
                </button>
              </>
            ) : test === "sent" ? (
              <>
                <p className="hint">
                  Sent to <code>{testedEmail}</code>. It usually shows up within a few minutes. Make sure
                  your Kindle is on Wi-Fi, then sync it. Did &ldquo;Welcome to Daily Scribe&rdquo; arrive?
                </p>
                <div className="kindle-test-actions">
                  <button type="button" className="button" onClick={() => setTestState("confirmed")}>
                    Yes, it arrived
                  </button>
                  <button
                    type="button"
                    className="button button--secondary"
                    onClick={() => setTestState("missing")}
                  >
                    Not yet
                  </button>
                </div>
              </>
            ) : test === "confirmed" ? (
              <p className="message ok">Your Kindle is connected. On to your services.</p>
            ) : (
              <>
                <p className="hint">Nothing yet? The usual causes:</p>
                <ul className="kindle-test-causes">
                  <li>
                    <code>my@dailyscribe.ca</code> isn&apos;t on the Approved list yet, or was added on a
                    different Amazon site than the one your Kindle is registered to. Mail sent before you
                    approved it is gone, so send again once it&apos;s there.
                  </li>
                  <li>
                    The Send-to-Kindle address above has a typo. Copy it from the Send-to-Kindle
                    E-Mail Settings list rather than retyping it.
                  </li>
                  <li>The Kindle hasn&apos;t synced. Turn on Wi-Fi and choose Sync.</li>
                </ul>
                <div className="kindle-test-actions">
                  <button type="button" className="button" onClick={sendTest}>
                    Send again
                  </button>
                  {test === "missing" && (
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={() => setTestState("skipped")}
                    >
                      Continue without confirming
                    </button>
                  )}
                </div>
                {test === "skipped" && (
                  <p className="hint">
                    OK. If your first edition doesn&apos;t arrive, the Approved list is the first thing to
                    check (it&apos;s under Delivery on your dashboard).
                  </p>
                )}
              </>
            )}
            {testError && <p className="message err">{testError}</p>}
          </div>
          </>
          )}
        </section>
      )}

      {step === 1 && (
        <section className="section">
          <h2>Pick your daily services</h2>
          <p className="hint">You can add, remove, or fine-tune any of these later.</p>
          <div className="service-cards">
            {services.map((svc) => {
              const on = selected.has(svc.id);
              return (
                <button
                  key={svc.id}
                  type="button"
                  className={`service-card${on ? " selected" : ""}`}
                  aria-pressed={on}
                  disabled={svc.comingSoon}
                  onClick={() => toggleService(svc.id)}
                >
                  <span className="service-card-icon" aria-hidden="true">
                    {svc.iconSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={svc.iconSrc} alt="" width={22} height={22} />
                    ) : (
                      svc.icon
                    )}
                  </span>
                  <span>
                    <span className="service-card-title">
                      {svc.label}
                      {svc.comingSoon && " (coming soon)"}
                    </span>
                    <span className="service-card-blurb">{svc.blurb}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {needsHa && (
            <div className="ha-creds">
              <h3>Home Assistant connection</h3>
              <p className="hint">
                Stored encrypted at rest. The URL must be reachable from the public internet.
              </p>
              <div className="field">
                <label htmlFor="onboard-ha-url">Home Assistant Base URL</label>
                <input
                  id="onboard-ha-url"
                  type="url"
                  value={haUrl}
                  onChange={(e) => setHaUrl(e.target.value)}
                  placeholder="https://your-ha.nabu.casa"
                />
              </div>
              <div className="field">
                <label htmlFor="onboard-ha-token">Long-Lived Access Token</label>
                <input
                  id="onboard-ha-token"
                  type="password"
                  value={haToken}
                  onChange={(e) => setHaToken(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                />
              </div>
            </div>
          )}
        </section>
      )}

      {step === 2 && (
        <section className="section">
          <h2>When should it arrive?</h2>
          <p className="hint">
            Applied to every service you picked. Change it per service later if you want.
          </p>
          <DeliveryFields
            idPrefix="onboard"
            time={deliveryTime}
            setTime={setDeliveryTime}
            tz={deliveryTz}
            setTz={setDeliveryTz}
          />
          <label className="check">
            <input type="checkbox" checked={bundle} onChange={(e) => setBundle(e.target.checked)} />
            Send everything as a single combined PDF (digest)
          </label>
        </section>
      )}

      <div className="onboard-nav">
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0 || busy}
        >
          Back
        </button>
        {step < STEPS.length - 1 ? (
          <button
            type="button"
            className="button"
            onClick={() => setStep((s) => s + 1)}
            disabled={(step === 0 && !step1Ok) || (step === 1 && !step2Ok)}
          >
            Next
          </button>
        ) : (
          <button type="button" className="button" onClick={finish} disabled={busy}>
            {busy ? "Setting up…" : destination === "drive" ? "Finish and connect Google Drive" : "Finish"}
          </button>
        )}
      </div>

      {error && <p className="message err">{error}</p>}
    </div>
  );
}
