"use client";

import { useState } from "react";
import { LEAVE_REASONS, type LeaveReasonId } from "@/lib/leave-reasons";

async function postJson(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
}

const BREAK_WEEKS = [1, 2, 4] as const;

const breakDateLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(iso));

/**
 * "Take a break", "Stop all deliveries" and "Delete my account", tucked into a
 * closed <details> under the settings so they're findable but not in the way
 * (open while a break is running, for its "Resume now"). All three take an
 * optional "what didn't work?" answer (DAI-34): one-tap reasons, since nobody
 * filled in the free-text box alone, plus an "anything else?" box.
 */
export function AccountActions({ anyEnabled, breakUntil }: { anyEnabled: boolean; breakUntil?: string }) {
  const [reason, setReason] = useState("");
  const [reasons, setReasons] = useState<Set<LeaveReasonId>>(new Set());
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState<"break" | "resume" | "stop" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggleReason(id: LeaveReasonId) {
    setReasons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run(kind: "break" | "resume" | "stop" | "delete", fn: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  // Full reloads below, as for stopAll: the settings form's toggles are client state.
  const takeBreak = (weeks: number) =>
    run("break", async () => {
      await postJson("/api/account/break", { weeks, reason, reasons: [...reasons] });
      window.location.reload();
    });

  const resumeNow = () =>
    run("resume", async () => {
      await postJson("/api/account/resume", {});
      window.location.reload();
    });

  const stopAll = () =>
    run("stop", async () => {
      await postJson("/api/account/stop", { reason, reasons: [...reasons] });
      // Full reload, not router.refresh(): the settings form keeps its toggles in
      // client state, and a stale "on" there would switch everything back on at
      // the next Save.
      window.location.reload();
    });

  const deleteAccount = () =>
    run("delete", async () => {
      await postJson("/api/account/delete", { confirm: confirmText, reason, reasons: [...reasons] });
      window.location.href = "https://dailyscribe.ca/";
    });

  return (
    <details className="section account-actions" open={breakUntil ? true : undefined}>
      <summary>Take a break, stop deliveries, or delete your account</summary>

      {breakUntil && (
        <>
          <h2>You&apos;re on a break</h2>
          <p className="hint">
            Everything you had on switches back on by itself on {breakDateLabel(breakUntil)}.
          </p>
          <button className="button" onClick={resumeNow} disabled={busy !== null}>
            {busy === "resume" ? "Resuming…" : "Resume now"}
          </button>
        </>
      )}

      <fieldset className="field leave-reasons">
        <legend>What didn&apos;t work for you? (optional, tick any)</legend>
        {LEAVE_REASONS.map((r) => (
          <label key={r.id} className="check">
            <input type="checkbox" checked={reasons.has(r.id)} onChange={() => toggleReason(r.id)} />
            {r.label}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="leave-reason">Anything else? (optional)</label>
        <textarea
          id="leave-reason"
          rows={2}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <p className="hint">Only Ronan reads this. It helps decide what to fix next.</p>
      </div>

      {anyEnabled && (
        <>
          <h2>Take a break</h2>
          <p className="hint">
            Too much to read, or away for a while? Pause everything and it all switches back on by itself, with your
            settings and places kept.
          </p>
          <div className="break-buttons">
            {BREAK_WEEKS.map((w) => (
              <button key={w} className="button button--secondary" onClick={() => takeBreak(w)} disabled={busy !== null}>
                {busy === "break" ? "Pausing…" : w === 1 ? "1 week" : `${w} weeks`}
              </button>
            ))}
          </div>
        </>
      )}

      <h2>Stop all deliveries</h2>
      {anyEnabled || breakUntil ? (
        <>
          <p className="hint">
            Switches every service off at once{breakUntil ? ", and ends the break so nothing comes back on" : ""}. Your
            account and settings stay, so you can switch any service back on later.
          </p>
          <button className="button button--secondary" onClick={stopAll} disabled={busy !== null}>
            {busy === "stop" ? "Stopping…" : "Stop all deliveries"}
          </button>
        </>
      ) : (
        <p className="hint">Nothing is being delivered right now. Switch a service on above to start again.</p>
      )}

      <h2 className="account-actions__delete">Delete my account</h2>
      <p className="hint">
        Permanently deletes your account, settings, saved credentials, and history (including Kanji and DnD progress). This
        can&apos;t be undone. You can sign up again any time, starting fresh.
      </p>
      <div className="field">
        <label htmlFor="delete-confirm">Type &quot;delete&quot; to confirm</label>
        <input
          id="delete-confirm"
          type="text"
          autoComplete="off"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
        />
      </div>
      <button
        className="button button--danger"
        onClick={deleteAccount}
        disabled={busy !== null || confirmText.trim().toLowerCase() !== "delete"}
      >
        {busy === "delete" ? "Deleting…" : "Delete my account"}
      </button>

      {error && <p className="message err">{error}</p>}
    </details>
  );
}
