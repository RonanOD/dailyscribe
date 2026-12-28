/** Pragmatic "looks like an email" check — one @, no whitespace, a dotted domain.
 *  Not RFC-5322; deliberately just enough to catch fat-fingered input. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailShaped(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/**
 * Case-insensitive exact matchers for a Mongo `$in`. `config.kindleEmail` keeps
 * the case the user typed, while `deliveryEvents.to` is stored lowercase, so
 * looking subscriptions up by a delivery event's address must ignore case.
 */
export function emailMatchers(addresses: string[]): RegExp[] {
  return addresses.map((a) => new RegExp(`^${a.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
}

/** Amazon's "Send to Kindle" personal-document domains. */
const KINDLE_DOMAINS = new Set(["kindle.com", "free.kindle.com"]);

/** True when the address is on a recognised Kindle document domain. A false
 *  result isn't fatal (users can point elsewhere) but is worth warning about. */
export function isKindleAddress(value: string): boolean {
  const at = value.lastIndexOf("@");
  if (at === -1) return false;
  return KINDLE_DOMAINS.has(value.slice(at + 1).trim().toLowerCase());
}

/**
 * Throwaway-inbox domains. Added in Dec 2026 after an automated prober signed
 * up 16 accounts from maildrop.cc, inboxkitten.com and mailto.plus. Not
 * exhaustive: these are the services such tools and spammers reach for most.
 * A subdomain of a listed domain counts too. Privacy forwarders (addy.io,
 * 33mail, Burner Mail, Spamgourmet) are left out on purpose: real people use
 * them in front of a real inbox.
 */
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com",
  "byom.de", "discard.email", "dispostable.com",
  "dropmail.me", "emailondeck.com", "emailtemp.org", "fakeinbox.com", "fakemail.net",
  "getairmail.com", "getnada.com", "guerrillamail.biz", "guerrillamail.com",
  "guerrillamail.de", "guerrillamail.info", "guerrillamail.net", "guerrillamail.org",
  "guerrillamailblock.com", "grr.la", "harakirimail.com", "inboxkitten.com",
  "incognitomail.org", "jetable.org", "mail.tm", "mail7.io", "maildrop.cc",
  "mailcatch.com", "mailinator.com", "mailinator.net", "mailinator2.com",
  "mailnesia.com", "mailpoof.com", "mailsac.com", "mailto.plus", "mintemail.com",
  "moakt.com", "mohmal.com", "mytemp.email", "nada.email", "sharklasers.com",
  "spam4.me", "spambox.us", "temp-mail.io", "temp-mail.org",
  "tempail.com", "tempmail.com", "tempmail.dev", "tempmail.net", "tempmail.plus",
  "tempmailo.com", "tempr.email", "throwawaymail.com", "trashmail.com", "trashmail.de",
  "trashmail.net", "yopmail.com", "yopmail.fr", "yopmail.net", "fexpost.com",
  "fexbox.org",
]);

/** True when the address is on a known throwaway-inbox domain (or a subdomain of one). */
export function isDisposableEmail(value: string): boolean {
  const at = value.lastIndexOf("@");
  if (at === -1) return false;
  const labels = value.slice(at + 1).trim().toLowerCase().replace(/\.$/, "").split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(labels.slice(i).join("."))) return true;
  }
  return false;
}
