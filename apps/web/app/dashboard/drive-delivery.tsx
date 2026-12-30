"use client";

import { useState } from "react";

const OUTCOMES: Record<string, { ok: boolean; connected: boolean; text: string }> = {
  connected: { ok: true, connected: true, text: "Google Drive is connected. Your editions will be saved there from now on." },
  cancelled: { ok: false, connected: false, text: "Google Drive wasn't connected: the permission wasn't given." },
  unavailable: { ok: false, connected: true, text: "We couldn't reach your Google Drive. If it keeps happening, disconnect and connect it again." },
  failed: { ok: false, connected: false, text: "Google Drive couldn't be connected. Please try again." },
};

/** Connect or disconnect Google Drive delivery. `outcome` is the callback's `?drive=`. */
export function DriveDelivery({ connected, outcome }: { connected: boolean; outcome?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = outcome && Object.hasOwn(OUTCOMES, outcome) ? OUTCOMES[outcome] : undefined;

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/drive/disconnect", { method: "POST" });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      window.location.assign("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="field">
      <h3>Google Drive</h3>
      {result && result.connected === connected && (
        <p className={`message ${result.ok ? "ok" : "err"}`}>{result.text}</p>
      )}
      {connected ? (
        <>
          <p className="hint">
            Connected. Editions are saved to{" "}
            <a href="/api/drive/open" target="_blank" rel="noopener">
              your &ldquo;1 Daily Scribe&rdquo; folder
            </a>{" "}
            instead of being emailed. On a Kindle Scribe, open the Google Drive connection, find the latest edition
            and tap Import. This isn&apos;t the &ldquo;Kindle Scribe&rdquo; folder, which your Scribe makes itself. You
            can rename or move ours.
          </p>
          <p className="hint">
            <strong>Editions older than 7 days are moved to your Drive&apos;s bin</strong>, to keep the folder tidy.
            To keep one, move it to another folder.
          </p>
          <button type="button" className="button button--secondary" onClick={disconnect} disabled={busy}>
            {busy ? "Disconnecting…" : "Disconnect Google Drive"}
          </button>
        </>
      ) : (
        <>
          <p className="hint">
            Have editions saved to a folder in your Google Drive instead of emailed, then import them on your
            Kindle Scribe. Daily Scribe can only see files it creates. Save any changes on this page first.
          </p>
          <p className="hint">
            <strong>Editions older than 7 days are moved to your Drive&apos;s bin</strong>, to keep the folder tidy.
            To keep one, move it to another folder.
          </p>
          <a className="button button--secondary" href="/api/drive/connect">
            Connect Google Drive
          </a>
        </>
      )}
      {error && <p className="message err">{error}</p>}
    </div>
  );
}
