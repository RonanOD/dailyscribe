import { isKindleAddress } from "./validation";

/** Shown to a user whose test send is refused while Kindle delivery is paused. */
export const KINDLE_PAUSED_MESSAGE =
  "Kindle delivery is paused for everyone right now: Amazon has stopped accepting documents from Daily Scribe. " +
  "Your settings are safe. To get your editions now, connect Google Drive or use another delivery email " +
  "on your dashboard's Delivery tab.";

/**
 * Amazon suspended our sender from Send to Kindle on 2026-12-27 ("E012 - Email
 * Throttle Error") and says to stop sending while it reviews. Paused unless
 * KINDLE_SENDS_PAUSED is exactly "false", so a missing variable can't quietly
 * resume sending; set that (and redeploy) once Amazon lifts the suspension.
 */
export function kindleSendsPaused(): boolean {
  return process.env.KINDLE_SENDS_PAUSED !== "false";
}

/** True when mail to this address must not be sent at the moment. */
export function isPausedKindleAddress(address: string): boolean {
  return kindleSendsPaused() && isKindleAddress(address);
}
