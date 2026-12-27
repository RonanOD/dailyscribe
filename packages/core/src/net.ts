import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/** How a hostname is resolved to IPs. Injectable so the guard can be unit-tested. */
export type HostResolver = (host: string) => Promise<string[]>;

const defaultResolver: HostResolver = async (host) => {
  const records = await lookup(host, { all: true });
  return records.map((r) => r.address);
};

/**
 * Address space a server-side fetch of a user-supplied URL must never reach.
 * Node's BlockList parses every spelling of an address, so IPv4-mapped IPv6
 * in hex ("::ffff:a9fe:a9fe", which is 169.254.169.254) is matched against
 * the IPv4 rules. A hand-rolled string check missed that form, and a prober
 * used it in Dec 2026.
 */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. the 169.254.169.254 metadata endpoint
  ["172.16.0.0", 12],
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["224.0.0.0", 3], // multicast, reserved, broadcast (224/4 + 240/4)
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 96], // unspecified, loopback, and deprecated IPv4-compatible (::a.b.c.d)
  ["64:ff9b::", 96], // NAT64, which embeds an IPv4 address
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4, which embeds an IPv4 address
  ["fc00::", 7], // unique-local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // deprecated site-local
  ["ff00::", 8], // multicast
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv6");
}

/**
 * True for IPs that must never be reachable from a server-side fetch of a
 * user-supplied URL: loopback, private, link-local (incl. the cloud metadata
 * endpoint), CGNAT, multicast and reserved space, in IPv4 and every IPv6 form
 * (IPv4-mapped, IPv4-compatible, NAT64, 6to4). Anything that isn't a valid IP
 * counts as private: refuse rather than guess.
 */
export function isPrivateIp(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "").replace(/%.*$/, ""); // brackets, zone id
  const family = isIP(addr);
  if (family === 4) return BLOCKED.check(addr, "ipv4");
  if (family === 6) return BLOCKED.check(addr, "ipv6");
  return true;
}

/**
 * Validate a user-supplied URL before the server fetches it. Rejects non-http(s)
 * schemes and any host that resolves into loopback/private/link-local space.
 * Returns the parsed URL on success; throws an Error with a user-safe message
 * otherwise.
 */
export async function assertPublicHttpUrl(raw: string, resolve: HostResolver = defaultResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That doesn't look like a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("URL must use http:// or https://.");
  }

  const host = url.hostname.replace(/^\[|\]$/g, ""); // strip IPv6 brackets
  let ips: string[];
  if (isIP(host)) {
    ips = [host];
  } else {
    if (/^localhost$/i.test(host) || /\.local$/i.test(host) || /\.internal$/i.test(host)) {
      throw new Error("URL must not point at a local address.");
    }
    try {
      ips = await resolve(host);
    } catch {
      throw new Error("Could not resolve that URL's host.");
    }
    if (ips.length === 0) throw new Error("Could not resolve that URL's host.");
  }

  if (ips.some(isPrivateIp)) {
    throw new Error("URL must point at a public address, not a private or local network.");
  }
  return url;
}

export interface PublicFetchResult {
  /** The URL that finally answered, after any redirects. */
  url: string;
  status: number;
  contentType: string;
  body: string;
}

export interface PublicFetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  resolve?: HostResolver;
  fetchImpl?: typeof fetch;
}

/**
 * GET a user-supplied URL without letting it reach a private network. Every
 * hop is checked with assertPublicHttpUrl, since fetch's own redirect
 * following would happily go from a public host to 169.254.169.254. The body
 * is read up to `maxBytes` and then abandoned, so a huge or endless response
 * can't exhaust the function's memory.
 */
export async function fetchPublicUrl(raw: string, opts: PublicFetchOptions = {}): Promise<PublicFetchResult> {
  const {
    headers,
    timeoutMs = 15000,
    maxBytes = 5 * 1024 * 1024,
    maxRedirects = 5,
    resolve = defaultResolver,
    fetchImpl = fetch,
  } = opts;
  const signal = AbortSignal.timeout(timeoutMs);
  let current = raw;
  for (let hop = 0; ; hop++) {
    const url = await assertPublicHttpUrl(current, resolve);
    const res = await fetchImpl(url, { headers, redirect: "manual", signal });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= maxRedirects) throw new Error("Too many redirects.");
      await res.body?.cancel();
      current = new URL(location, url).toString();
      continue;
    }
    return {
      url: url.toString(),
      status: res.status,
      contentType: res.headers.get("content-type") ?? "",
      body: await readCapped(res, maxBytes),
    };
  }
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`Response is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
