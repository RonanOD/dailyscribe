import {
  collections,
  isEmailShaped,
  isKindleAddress,
  parseChessConfig,
  parseFeedsConfig,
  parseNovelConfig,
  type BbcNewsConfig,
  type CbcNewsConfig,
  type ChessServiceConfig,
  type CustomFeedsConfig,
  type CrosswordVersion,
  type DigestConfig,
  type DndServiceConfig,
  type HaSummaryConfig,
  type KanjiServiceConfig,
  type NovelServiceConfig,
  type NytCrosswordConfig,
  type RteNewsConfig,
  type ServiceId,
  type SubscriptionConfig,
  type UniversalCrosswordConfig,
} from "@dailyscribe/core";
import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/session";
import { ALL_BBC_FEEDS } from "@/lib/bbc-feeds";
import { ALL_CBC_FEEDS } from "@/lib/cbc-feeds";
import { ALL_RTE_FEEDS } from "@/lib/rte-feeds";
import { DIGEST_MEMBER_SERVICES } from "@/lib/digest";
import { SERVICE_CATALOG } from "@/lib/service-catalog";

export const runtime = "nodejs";

// The catalog services, plus "digest" (a delivery mode, not a catalog entry)
// and "nyt-crossword" (paused plugin, still accepted for back-compat).
const SERVICES: ServiceId[] = [...SERVICE_CATALOG.map((s) => s.id), "digest", "nyt-crossword"];
const JLPT_LEVELS = [1, 2, 3, 4, 5] as const;
const VERSIONS: CrosswordVersion[] = ["games", "newspaper", "big", "southpaw"];
const CBC_FEED_KEYS = new Set(ALL_CBC_FEEDS.map((f) => f.key));
const BBC_FEED_KEYS = new Set(ALL_BBC_FEEDS.map((f) => f.key));
const RTE_FEED_KEYS = new Set(ALL_RTE_FEEDS.map((f) => f.key));

function parseService(value: unknown): ServiceId | null {
  return SERVICES.includes(value as ServiceId) ? (value as ServiceId) : null;
}

export async function GET(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const service = parseService(new URL(req.url).searchParams.get("service")) ?? "cbc";
  const { subscriptions } = await collections();
  const subscription = await subscriptions.findOne({ userId, service });
  return NextResponse.json({
    subscription: subscription
      ? { config: subscription.config, enabled: subscription.enabled }
      : null,
  });
}

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    service?: string;
    version?: string;
    feeds?: unknown;
    maxPerFeed?: unknown;
    weatherEntity?: string;
    wasteCalendar?: string;
    kanjiPerDay?: unknown;
    maxJlptLevel?: unknown;
    puzzlesPerDay?: unknown;
    difficulty?: unknown;
    deliveryTime?: string;
    timezone?: string;
    kindleEmail?: string;
    enabled?: boolean;
  };

  const service = parseService(body.service) ?? "cbc";

  // Shared scheduling/delivery fields.
  const deliveryTime = /^\d{2}:\d{2}$/.test(body.deliveryTime ?? "")
    ? (body.deliveryTime as string)
    : "08:00";
  const timezone = (body.timezone || "America/Toronto").trim();
  const kindleEmail = (body.kindleEmail ?? "").trim();
  if (!isEmailShaped(kindleEmail)) {
    return NextResponse.json({ error: "A valid delivery email is required" }, { status: 400 });
  }
  // Any inbox is a valid destination; only flag what looks like a mistyped
  // Kindle address (e.g. @kindle.co, @kindel.com), which Amazon would drop.
  const domain = kindleEmail.slice(kindleEmail.lastIndexOf("@") + 1).toLowerCase();
  const kindleEmailWarning =
    !isKindleAddress(kindleEmail) && /kind/.test(domain)
      ? "That looks like a mistyped Kindle address: it usually ends in @kindle.com."
      : undefined;
  const base = { deliveryTime, timezone, kindleEmail };

  // Service-specific config.
  let config: SubscriptionConfig;
  if (service === "cbc") {
    const requested = Array.isArray(body.feeds)
      ? body.feeds.filter((k): k is string => typeof k === "string" && CBC_FEED_KEYS.has(k))
      : [];
    const maxPerFeed =
      typeof body.maxPerFeed === "number" ? Math.min(Math.max(Math.floor(body.maxPerFeed), 1), 15) : 9;
    config = { ...base, feeds: requested, maxPerFeed } satisfies CbcNewsConfig;
  } else if (service === "bbc") {
    const requested = Array.isArray(body.feeds)
      ? body.feeds.filter((k): k is string => typeof k === "string" && BBC_FEED_KEYS.has(k))
      : [];
    const maxPerFeed =
      typeof body.maxPerFeed === "number" ? Math.min(Math.max(Math.floor(body.maxPerFeed), 1), 15) : 9;
    config = { ...base, feeds: requested, maxPerFeed } satisfies BbcNewsConfig;
  } else if (service === "rte") {
    const requested = Array.isArray(body.feeds)
      ? body.feeds.filter((k): k is string => typeof k === "string" && RTE_FEED_KEYS.has(k))
      : [];
    const maxPerFeed =
      typeof body.maxPerFeed === "number" ? Math.min(Math.max(Math.floor(body.maxPerFeed), 1), 15) : 9;
    config = { ...base, feeds: requested, maxPerFeed } satisfies RteNewsConfig;
  } else if (service === "ha-summary") {
    config = {
      ...base,
      weatherEntity: (body.weatherEntity || "weather.forecast_home").trim(),
      wasteCalendar: (body.wasteCalendar || "calendar.halifax_ns").trim(),
    } satisfies HaSummaryConfig;
  } else if (service === "kanji") {
    const kanjiPerDay =
      typeof body.kanjiPerDay === "number" ? Math.min(Math.max(Math.floor(body.kanjiPerDay), 1), 10) : 3;
    const levelNum = typeof body.maxJlptLevel === "number" ? Math.floor(body.maxJlptLevel) : 5;
    const maxJlptLevel = (JLPT_LEVELS as readonly number[]).includes(levelNum)
      ? (levelNum as 1 | 2 | 3 | 4 | 5)
      : 5;
    config = { ...base, kanjiPerDay, maxJlptLevel } satisfies KanjiServiceConfig;
  } else if (service === "universal-crossword") {
    config = { ...base } satisfies UniversalCrosswordConfig;
  } else if (service === "dnd") {
    config = { ...base } satisfies DndServiceConfig;
  } else if (service === "chess") {
    config = { ...base, ...parseChessConfig(body) } satisfies ChessServiceConfig;
  } else if (service === "feeds") {
    const parsed = parseFeedsConfig(body);
    // Saving it switched on with no feeds would just fail every morning.
    if ((body.enabled ?? true) && parsed.feeds.length === 0) {
      return NextResponse.json({ error: "Add at least one feed to Your Feeds, or switch it off." }, { status: 400 });
    }
    config = { ...base, ...parsed } satisfies CustomFeedsConfig;
  } else if (service === "novel") {
    config = { ...base, ...parseNovelConfig(body) } satisfies NovelServiceConfig;
  } else if (service === "digest") {
    config = { ...base } satisfies DigestConfig;
  } else {
    const version = VERSIONS.includes(body.version as CrosswordVersion)
      ? (body.version as CrosswordVersion)
      : "games";
    config = { ...base, version } satisfies NytCrosswordConfig;
  }

  const { subscriptions } = await collections();
  const enabled = body.enabled ?? true;
  // A Save while on a break posts every service as still off: keep the break
  // (its resume date and banner). Switching a service on ends its break.
  const onBreak = !enabled && (await subscriptions.findOne({ userId, service, resumeAt: { $exists: true } }, { projection: { _id: 1 } }));
  await subscriptions.updateOne(
    { userId, service },
    {
      $set: { config, enabled },
      // The user is actively reconfiguring — clear any system auto-disable note
      // (e.g. from a past bounce) so a fixed address gets a clean slate.
      ...(onBreak ? {} : { $unset: { disabledReason: "", resumeAt: "" } }),
      $setOnInsert: { userId, service, createdAt: new Date() },
    },
    { upsert: true },
  );

  // A digest with nothing to bundle would fail every morning and, after a
  // week, get auto-paused with a confusing "your Digest failed" email. So
  // once no member service is on (the last one switched off, or the digest
  // switched on with none), turn the digest off too and tell the caller.
  const anyMemberOn = await subscriptions.findOne({
    userId,
    service: { $in: DIGEST_MEMBER_SERVICES },
    enabled: true,
  });
  let digestSwitchedOff = false;
  if (!anyMemberOn) {
    const res = await subscriptions.updateOne({ userId, service: "digest", enabled: true }, { $set: { enabled: false } });
    digestSwitchedOff = res.modifiedCount > 0;
  }
  return NextResponse.json({ ok: true, kindleEmailWarning, digestSwitchedOff });
}
