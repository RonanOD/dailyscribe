"use client";

import { useState, type ReactNode } from "react";
import type { TextSize } from "@dailyscribe/core";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BBC_FEEDS } from "@/lib/bbc-feeds";
import { CBC_FEEDS, CBC_REGIONS } from "@/lib/cbc-feeds";
import { RTE_FEEDS } from "@/lib/rte-feeds";
import { SERVICE_CATALOG, getCatalogEntry } from "@/lib/service-catalog";
import { KindleSetupGuide } from "../onboarding/kindle-setup-guide";
import { DeliveryFields } from "./delivery-fields";
import { DriveDelivery } from "./drive-delivery";
import { KindlePausedBanner } from "./kindle-paused-banner";
import { TabNav, type TabDef } from "./tab-nav";

// The dashboard's HA tab key predates the "ha-summary" service id; keep the key
// stable (existing ?tab=home-assistant links, styling) while the tab list is
// otherwise derived from the catalog. Each service here still needs its own
// hand-written config <section> below.
const TAB_KEY_BY_SERVICE: Record<string, string> = { "ha-summary": "home-assistant" };
const tabKeyFor = (serviceId: string) => TAB_KEY_BY_SERVICE[serviceId] ?? serviceId;
const SERVICE_TAB_KEYS = SERVICE_CATALOG.filter((s) => !s.comingSoon).map((s) => tabKeyFor(s.id));
const TAB_KEYS = ["delivery", ...SERVICE_TAB_KEYS] as const;
type TabKey = (typeof TAB_KEYS)[number];
const DEFAULT_TAB: TabKey = "delivery";

/** Presentational fields for a service tab, from the single catalog source. */
function tabMeta(serviceId: string): Pick<TabDef, "label" | "icon" | "iconSrc"> {
  const e = getCatalogEntry(serviceId);
  return { label: e?.label ?? serviceId, icon: e?.icon ?? "📄", iconSrc: e?.iconSrc };
}

const REGION_KEYS = new Set(CBC_REGIONS.map((f) => f.key));

interface CbcConfig {
  feeds?: string[];
  maxPerFeed?: number;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface BbcConfig {
  feeds?: string[];
  maxPerFeed?: number;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface RteConfig {
  feeds?: string[];
  maxPerFeed?: number;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface HaConfig {
  weatherEntity?: string;
  wasteCalendar?: string;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface KanjiConfig {
  kanjiPerDay?: number;
  maxJlptLevel?: number;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface CrosswordConfig {
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface ChessConfig {
  puzzlesPerDay?: number;
  difficulty?: string;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface FeedEntry {
  url: string;
  title: string;
}

interface FeedsConfig {
  feeds?: FeedEntry[];
  maxPerFeed?: number;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface NovelConfig {
  bookId?: string;
  pace?: number;
  mode?: string;
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

interface NovelBookOption {
  id: string;
  title: string;
  author: string;
  readings: number;
}

interface DndConfig {
  deliveryTime?: string;
  timezone?: string;
  kindleEmail?: string;
}

// Keep in sync with AVAILABLE_JLPT_LEVELS in packages/core/src/plugins/kanji.ts
// (the levels KANJI_CURRICULUM actually has entries for).
const JLPT_LEVELS = [5, 4, 3, 2, 1] as const;
// Keep in sync with CHESS_DIFFICULTY_LABELS in packages/core/src/plugins/chess.ts
// (core isn't importable from this client component).
const CHESS_LEVELS = [
  { key: "beginner", label: "Beginner (under 1200)" },
  { key: "intermediate", label: "Intermediate (1200–1599)" },
  { key: "club", label: "Club player (1600–1999)" },
  { key: "advanced", label: "Advanced (2000–2399)" },
  { key: "expert", label: "Expert (2400+)" },
] as const;
const MAX_CHESS_PER_DAY = 4;
// Keep in sync with MAX_CUSTOM_FEEDS / MAX_FEED_POSTS in packages/core/src/plugins/feeds.ts.
const MAX_CUSTOM_FEEDS = 10;
const MAX_FEED_POSTS = 15;

function clampToAvailableJlpt(level: number | undefined): number {
  if (level !== undefined && (JLPT_LEVELS as readonly number[]).includes(level)) return level;
  return 5;
}

interface Props {
  cbc: { config: CbcConfig; enabled: boolean } | null;
  bbc?: { config: BbcConfig; enabled: boolean } | null;
  rte?: { config: RteConfig; enabled: boolean } | null;
  ha?: { config: HaConfig; enabled: boolean } | null;
  kanji?: { config: KanjiConfig; enabled: boolean } | null;
  crossword?: { config: CrosswordConfig; enabled: boolean } | null;
  /** `status`: a read-only line on where the player's game stands. */
  dnd?: { config: DndConfig; enabled: boolean; status?: string } | null;
  chess?: { config: ChessConfig; enabled: boolean } | null;
  feeds?: { config: FeedsConfig; enabled: boolean } | null;
  /** `status`: a read-only line on how far along the chosen book is. */
  novel?: { config: NovelConfig & { deliveryTime?: string; timezone?: string; kindleEmail?: string }; enabled: boolean; status?: string } | null;
  /** The book list (server-side catalog), for the picker. */
  novelBooks?: NovelBookOption[];
  /** Whether "send all enabled services as one PDF" is on. Membership is
   *  implicit — whichever services are enabled elsewhere — so there's no
   *  separate config to pass here. */
  digestEnabled?: boolean;
  /** The account-wide Text size setting (users.textSize). */
  textSize?: TextSize;
  configured?: { ha: boolean; haUrl?: string };
  /** Set when delivery to this user's Kindle address bounced hard or was marked
   *  as spam and the system auto-disabled their services (see the
   *  resend-events webhook). Shown as a banner so they can fix the address /
   *  approved-sender list and re-enable. */
  deliveryAlert?: string;
  /** Kindle sends are paused app-wide (kindle-pause.ts in core). */
  kindlePaused?: boolean;
  /** Google Drive delivery. */
  drive?: { connected: boolean; outcome?: string };
  /** Server-rendered content (e.g. the Kanji check-in status) shown above the
   *  Save button, so the button stays the last element on the page. */
  afterFields?: ReactNode;
}

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errorMsg =
      (data.error as string) ??
      (data.result as { error?: string })?.error ??
      `Request failed (${res.status})`;
    throw new Error(errorMsg);
  }
  return data;
}

export function DashboardForm({
  cbc,
  bbc,
  rte,
  ha,
  kanji,
  crossword,
  dnd,
  chess,
  feeds,
  novel,
  novelBooks = [],
  digestEnabled: initialDigestEnabled,
  textSize: initialTextSize = "standard",
  configured,
  deliveryAlert,
  kindlePaused = false,
  drive = { connected: false },
  afterFields,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab: TabKey = (TAB_KEYS as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as TabKey)
    : DEFAULT_TAB;

  function setTab(key: string) {
    router.replace(`${pathname}?tab=${key}`, { scroll: false });
  }

  const browserTz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "America/Toronto";

  // Initial values snapshot for dirty checking
  const initialKindleEmail =
    cbc?.config.kindleEmail ??
    bbc?.config.kindleEmail ??
    rte?.config.kindleEmail ??
    ha?.config.kindleEmail ??
    kanji?.config.kindleEmail ??
    crossword?.config.kindleEmail ??
    dnd?.config.kindleEmail ??
    chess?.config.kindleEmail ??
    feeds?.config.kindleEmail ??
    novel?.config.kindleEmail ??
    "";
  const initialHaUrl = configured?.haUrl ?? "";

  const initialDelivery = {
    time:
      cbc?.config.deliveryTime ??
      bbc?.config.deliveryTime ??
      rte?.config.deliveryTime ??
      ha?.config.deliveryTime ??
      kanji?.config.deliveryTime ??
      crossword?.config.deliveryTime ??
      dnd?.config.deliveryTime ??
      chess?.config.deliveryTime ??
      feeds?.config.deliveryTime ??
      novel?.config.deliveryTime ??
      "08:00",
    timezone:
      cbc?.config.timezone ??
      bbc?.config.timezone ??
      rte?.config.timezone ??
      ha?.config.timezone ??
      kanji?.config.timezone ??
      crossword?.config.timezone ??
      dnd?.config.timezone ??
      chess?.config.timezone ??
      feeds?.config.timezone ??
      novel?.config.timezone ??
      browserTz,
  };

  const savedFeeds = cbc?.config.feeds?.length ? cbc.config.feeds : null;
  const initialGeneral = savedFeeds
    ? savedFeeds.filter((k) => !REGION_KEYS.has(k))
    : CBC_FEEDS.map((f) => f.key);
  const initialRegion = savedFeeds?.find((k) => REGION_KEYS.has(k));

  // `enabled` defaults to false when there's no subscription row yet: a service
  // the user didn't choose (in onboarding or here) shows as off, not on.
  const initialCbc = {
    feeds: new Set(initialGeneral),
    regionOn: Boolean(initialRegion),
    regionKey: initialRegion ?? "canada-novascotia",
    maxPerFeed: cbc?.config.maxPerFeed ?? 5,
    enabled: cbc?.enabled ?? false,
  };

  const initialBbc = {
    feeds: new Set(bbc?.config.feeds?.length ? bbc.config.feeds : BBC_FEEDS.map((f) => f.key)),
    maxPerFeed: bbc?.config.maxPerFeed ?? 5,
    enabled: bbc?.enabled ?? false,
  };

  const initialRte = {
    feeds: new Set(rte?.config.feeds?.length ? rte.config.feeds : RTE_FEEDS.map((f) => f.key)),
    maxPerFeed: rte?.config.maxPerFeed ?? 5,
    enabled: rte?.enabled ?? false,
  };

  const initialHa = {
    weatherEntity: ha?.config.weatherEntity ?? "weather.forecast_home",
    wasteCalendar: ha?.config.wasteCalendar ?? "calendar.halifax_ns",
    enabled: ha?.enabled ?? false,
  };

  const initialKanji = {
    kanjiPerDay: kanji?.config.kanjiPerDay ?? 3,
    maxJlptLevel: clampToAvailableJlpt(kanji?.config.maxJlptLevel),
    enabled: kanji?.enabled ?? false,
  };

  const initialCrossword = {
    enabled: crossword?.enabled ?? false,
  };

  const initialDnd = {
    enabled: dnd?.enabled ?? false,
  };

  const initialChess = {
    puzzlesPerDay: chess?.config.puzzlesPerDay ?? 1,
    difficulty: chess?.config.difficulty ?? "beginner",
    enabled: chess?.enabled ?? false,
  };

  const initialNovel = {
    bookId: novel?.config.bookId ?? "a-christmas-carol",
    pace: novel?.config.pace ?? 10,
    mode: novel?.config.mode ?? "advance",
    enabled: novel?.enabled ?? false,
  };

  const initialFeeds = {
    feeds: feeds?.config.feeds ?? [],
    maxPerFeed: feeds?.config.maxPerFeed ?? 5,
    enabled: feeds?.enabled ?? false,
  };

  // State
  const [kindleEmail, setKindleEmail] = useState(initialKindleEmail);
  const [deliveryTime, setDeliveryTime] = useState(initialDelivery.time);
  const [deliveryTz, setDeliveryTz] = useState(initialDelivery.timezone);

  // CBC State
  const [cbcFeeds, setCbcFeeds] = useState<Set<string>>(initialCbc.feeds);
  const [regionOn, setRegionOn] = useState(initialCbc.regionOn);
  const [regionKey, setRegionKey] = useState(initialCbc.regionKey);
  const [cbcMax, setCbcMax] = useState(initialCbc.maxPerFeed);
  const [cbcEnabled, setCbcEnabled] = useState(initialCbc.enabled);

  // BBC State
  const [bbcFeeds, setBbcFeeds] = useState<Set<string>>(initialBbc.feeds);
  const [bbcMax, setBbcMax] = useState(initialBbc.maxPerFeed);
  const [bbcEnabled, setBbcEnabled] = useState(initialBbc.enabled);

  // RTÉ State
  const [rteFeeds, setRteFeeds] = useState<Set<string>>(initialRte.feeds);
  const [rteMax, setRteMax] = useState(initialRte.maxPerFeed);
  const [rteEnabled, setRteEnabled] = useState(initialRte.enabled);

  // HA State
  const [haUrl, setHaUrl] = useState(initialHaUrl);
  const [haToken, setHaToken] = useState("");
  const [haSaved, setHaSaved] = useState(Boolean(configured?.ha));
  const [weatherEntity, setWeatherEntity] = useState(initialHa.weatherEntity);
  const [wasteCalendar, setWasteCalendar] = useState(initialHa.wasteCalendar);
  const [haEnabled, setHaEnabled] = useState(initialHa.enabled);

  // Kanji State
  const [kanjiPerDay, setKanjiPerDay] = useState(initialKanji.kanjiPerDay);
  const [maxJlptLevel, setMaxJlptLevel] = useState(initialKanji.maxJlptLevel);
  const [kanjiEnabled, setKanjiEnabled] = useState(initialKanji.enabled);

  // Crossword State
  const [crosswordEnabled, setCrosswordEnabled] = useState(initialCrossword.enabled);

  // DnD State
  const [dndEnabled, setDndEnabled] = useState(initialDnd.enabled);

  // Chess State
  const [chessPerDay, setChessPerDay] = useState(initialChess.puzzlesPerDay);
  const [chessDifficulty, setChessDifficulty] = useState(initialChess.difficulty);
  const [chessEnabled, setChessEnabled] = useState(initialChess.enabled);

  // Your Feeds State
  const [customFeeds, setCustomFeeds] = useState<FeedEntry[]>(initialFeeds.feeds);
  const [feedsMax, setFeedsMax] = useState(initialFeeds.maxPerFeed);
  const [feedsEnabled, setFeedsEnabled] = useState(initialFeeds.enabled);
  const [feedUrl, setFeedUrl] = useState("");

  // Digest State — "send all enabled services as one PDF", using the same
  // shared delivery time/timezone/kindle email as everything else.
  const [digestEnabled, setDigestEnabled] = useState(initialDigestEnabled ?? false);
  const [textSize, setTextSize] = useState<TextSize>(initialTextSize);
  const [baseTextSize, setBaseTextSize] = useState<TextSize>(initialTextSize);

  // Baseline reference snapshot to compare dirty status against
  const [baseKindle, setBaseKindle] = useState(initialKindleEmail);
  const [baseDelivery, setBaseDelivery] = useState(initialDelivery);
  const [baseCbc, setBaseCbc] = useState(initialCbc);
  const [baseBbc, setBaseBbc] = useState(initialBbc);
  const [baseRte, setBaseRte] = useState(initialRte);
  const [baseHa, setBaseHa] = useState(initialHa);
  const [baseHaUrl, setBaseHaUrl] = useState(initialHaUrl);
  const [baseKanji, setBaseKanji] = useState(initialKanji);
  const [baseCrossword, setBaseCrossword] = useState(initialCrossword);
  const [baseDnd, setBaseDnd] = useState(initialDnd);
  const [baseChess, setBaseChess] = useState(initialChess);
  const [baseFeeds, setBaseFeeds] = useState(initialFeeds);
  const [baseNovel, setBaseNovel] = useState(initialNovel);
  const [novelBook, setNovelBook] = useState(initialNovel.bookId);
  const [novelPace, setNovelPace] = useState(initialNovel.pace);
  const [novelMode, setNovelMode] = useState(initialNovel.mode);
  const [novelEnabled, setNovelEnabled] = useState(initialNovel.enabled);
  const [baseDigestEnabled, setBaseDigestEnabled] = useState(initialDigestEnabled ?? false);

  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Dirty checking
  const isDeliveryDirty =
    deliveryTime !== baseDelivery.time || deliveryTz !== baseDelivery.timezone;

  const cbcFeedsChanged =
    cbcFeeds.size !== baseCbc.feeds.size || [...cbcFeeds].some((f) => !baseCbc.feeds.has(f));
  const isCbcDirty =
    cbcFeedsChanged ||
    regionOn !== baseCbc.regionOn ||
    regionKey !== baseCbc.regionKey ||
    cbcMax !== baseCbc.maxPerFeed ||
    cbcEnabled !== baseCbc.enabled;

  const bbcFeedsChanged =
    bbcFeeds.size !== baseBbc.feeds.size || [...bbcFeeds].some((f) => !baseBbc.feeds.has(f));
  const isBbcDirty =
    bbcFeedsChanged || bbcMax !== baseBbc.maxPerFeed || bbcEnabled !== baseBbc.enabled;

  const rteFeedsChanged =
    rteFeeds.size !== baseRte.feeds.size || [...rteFeeds].some((f) => !baseRte.feeds.has(f));
  const isRteDirty =
    rteFeedsChanged || rteMax !== baseRte.maxPerFeed || rteEnabled !== baseRte.enabled;

  const isHaCredsDirty = haUrl.trim() !== baseHaUrl.trim() || Boolean(haToken.trim());

  const isHaSettingsDirty =
    weatherEntity !== baseHa.weatherEntity ||
    wasteCalendar !== baseHa.wasteCalendar ||
    haEnabled !== baseHa.enabled;

  const isKindleDirty = kindleEmail !== baseKindle;

  const isKanjiDirty =
    kanjiPerDay !== baseKanji.kanjiPerDay ||
    maxJlptLevel !== baseKanji.maxJlptLevel ||
    kanjiEnabled !== baseKanji.enabled;

  const isCrosswordDirty = crosswordEnabled !== baseCrossword.enabled;

  const isDndDirty = dndEnabled !== baseDnd.enabled;

  const isChessDirty =
    chessPerDay !== baseChess.puzzlesPerDay ||
    chessDifficulty !== baseChess.difficulty ||
    chessEnabled !== baseChess.enabled;

  const isFeedsDirty =
    customFeeds.map((f) => f.url).join("\n") !== baseFeeds.feeds.map((f) => f.url).join("\n") ||
    feedsMax !== baseFeeds.maxPerFeed ||
    feedsEnabled !== baseFeeds.enabled;

  const isNovelDirty =
    novelBook !== baseNovel.bookId ||
    novelPace !== baseNovel.pace ||
    novelMode !== baseNovel.mode ||
    novelEnabled !== baseNovel.enabled;

  const isDigestDirty = digestEnabled !== baseDigestEnabled;
  const isTextSizeDirty = textSize !== baseTextSize;

  const isDirty =
    isKindleDirty ||
    isDeliveryDirty ||
    isCbcDirty ||
    isBbcDirty ||
    isRteDirty ||
    isHaCredsDirty ||
    isHaSettingsDirty ||
    isKanjiDirty ||
    isCrosswordDirty ||
    isDndDirty ||
    isChessDirty ||
    isFeedsDirty ||
    isNovelDirty ||
    isDigestDirty ||
    isTextSizeDirty;

  const tabs: TabDef[] = [
    {
      key: "delivery",
      label: "Delivery",
      icon: "📬",
      dirty: isKindleDirty || isDeliveryDirty || isDigestDirty || isTextSizeDirty,
    },
    { key: "feeds", ...tabMeta("feeds"), dirty: isFeedsDirty },
    { key: "rte", ...tabMeta("rte"), dirty: isRteDirty },
    { key: "cbc", ...tabMeta("cbc"), dirty: isCbcDirty },
    { key: "bbc", ...tabMeta("bbc"), dirty: isBbcDirty },
    { key: "home-assistant", ...tabMeta("ha-summary"), dirty: isHaCredsDirty || isHaSettingsDirty },
    { key: "kanji", ...tabMeta("kanji"), dirty: isKanjiDirty },
    { key: "universal-crossword", ...tabMeta("universal-crossword"), dirty: isCrosswordDirty },
    { key: "dnd", ...tabMeta("dnd"), dirty: isDndDirty },
    { key: "novel", ...tabMeta("novel"), dirty: isNovelDirty },
    { key: "chess", ...tabMeta("chess"), dirty: isChessDirty },
  ];

  function ok(text: string) {
    setMessage({ kind: "ok", text });
  }
  function fail(err: unknown) {
    setMessage({ kind: "err", text: err instanceof Error ? err.message : String(err) });
  }

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  function toggleFeed(key: string) {
    setCbcFeeds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleBbcFeed(key: string) {
    setBbcFeeds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleRteFeed(key: string) {
    setRteFeeds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const addFeed = () =>
    run("add-feed", async () => {
      if (!feedUrl.trim()) throw new Error("Paste a feed or website address first.");
      if (customFeeds.length >= MAX_CUSTOM_FEEDS) {
        throw new Error(`You can have up to ${MAX_CUSTOM_FEEDS} feeds. Remove one to add another.`);
      }
      const data = await postJson("/api/feeds/check", { url: feedUrl });
      const url = data.url as string;
      const title = data.title as string;
      if (customFeeds.some((f) => f.url === url)) throw new Error(`"${title}" is already in your feeds.`);
      setCustomFeeds((prev) => [...prev, { url, title }]);
      setFeedUrl("");
      // Adding the first feed is a clear sign they want the service on.
      if (customFeeds.length === 0) setFeedsEnabled(true);
      const latest = data.latest ? ` Latest post: "${data.latest as string}".` : "";
      ok(`Found "${title}".${latest} Save to keep it.`);
    });

  const saveAll = () =>
    run("save-all", async () => {
      if (!kindleEmail.includes("@")) {
        throw new Error("A valid delivery email is required under Delivery setup.");
      }
      if (feedsEnabled && customFeeds.length === 0) {
        throw new Error("Your Feeds is on but has no feeds. Add one, or switch it off.");
      }

      // 1. Save HA credentials if changed or entered
      if (haUrl.trim() !== baseHaUrl.trim() || haToken.trim()) {
        await postJson("/api/secrets", {
          provider: "ha",
          value: { url: haUrl.trim(), token: haToken.trim() },
        });
        setHaSaved(true);
        setHaToken("");
        setBaseHaUrl(haUrl.trim());
      }

      // 2. Save CBC settings (its response carries any Kindle-address warning —
      //    the shared kindleEmail is identical across every service call below).
      const firstSave = await postJson("/api/subscriptions", {
        service: "cbc",
        feeds: [...cbcFeeds, ...(regionOn ? [regionKey] : [])],
        maxPerFeed: cbcMax,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: cbcEnabled,
      });

      // 3. Save BBC settings
      await postJson("/api/subscriptions", {
        service: "bbc",
        feeds: [...bbcFeeds],
        maxPerFeed: bbcMax,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: bbcEnabled,
      });

      // 4. Save RTÉ settings
      await postJson("/api/subscriptions", {
        service: "rte",
        feeds: [...rteFeeds],
        maxPerFeed: rteMax,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: rteEnabled,
      });

      // 5. Save HA settings
      await postJson("/api/subscriptions", {
        service: "ha-summary",
        weatherEntity,
        wasteCalendar,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: haEnabled,
      });

      // 6. Save Kanji settings
      await postJson("/api/subscriptions", {
        service: "kanji",
        kanjiPerDay,
        maxJlptLevel,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: kanjiEnabled,
      });

      // 7. Save Crossword settings
      await postJson("/api/subscriptions", {
        service: "universal-crossword",
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: crosswordEnabled,
      });

      // 8. Save DnD settings
      await postJson("/api/subscriptions", {
        service: "dnd",
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: dndEnabled,
      });

      // 9. Save Chess settings
      await postJson("/api/subscriptions", {
        service: "chess",
        puzzlesPerDay: chessPerDay,
        difficulty: chessDifficulty,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: chessEnabled,
      });

      // 10. Save Your Feeds settings
      await postJson("/api/subscriptions", {
        service: "feeds",
        feeds: customFeeds,
        maxPerFeed: feedsMax,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: feedsEnabled,
      });

      // 10b. Save Classic Novel settings
      await postJson("/api/subscriptions", {
        service: "novel",
        bookId: novelBook,
        pace: novelPace,
        mode: novelMode,
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: novelEnabled,
      });

      // 11. Save Digest setting (bundles whichever services above are enabled).
      //     The server switches it off when none of them are.
      const digestSave = await postJson("/api/subscriptions", {
        service: "digest",
        deliveryTime,
        timezone: deliveryTz,
        kindleEmail: kindleEmail.trim(),
        enabled: digestEnabled,
      });

      // 12. Text size (account-wide, on the user rather than each subscription).
      if (isTextSizeDirty) {
        await postJson("/api/account/text-size", { size: textSize });
        setBaseTextSize(textSize);
      }

      // Update baseline snapshots
      setBaseKindle(kindleEmail.trim());
      setBaseDelivery({ time: deliveryTime, timezone: deliveryTz });
      setBaseCbc({
        feeds: new Set(cbcFeeds),
        regionOn,
        regionKey,
        maxPerFeed: cbcMax,
        enabled: cbcEnabled,
      });
      setBaseBbc({
        feeds: new Set(bbcFeeds),
        maxPerFeed: bbcMax,
        enabled: bbcEnabled,
      });
      setBaseRte({
        feeds: new Set(rteFeeds),
        maxPerFeed: rteMax,
        enabled: rteEnabled,
      });
      setBaseHa({
        weatherEntity,
        wasteCalendar,
        enabled: haEnabled,
      });
      setBaseKanji({
        kanjiPerDay,
        maxJlptLevel,
        enabled: kanjiEnabled,
      });
      setBaseCrossword({
        enabled: crosswordEnabled,
      });
      setBaseDnd({
        enabled: dndEnabled,
      });
      setBaseChess({
        puzzlesPerDay: chessPerDay,
        difficulty: chessDifficulty,
        enabled: chessEnabled,
      });
      setBaseNovel({ bookId: novelBook, pace: novelPace, mode: novelMode, enabled: novelEnabled });
      setBaseFeeds({
        feeds: customFeeds,
        maxPerFeed: feedsMax,
        enabled: feedsEnabled,
      });
      const digestOff = Boolean(digestSave.digestSwitchedOff);
      if (digestOff) setDigestEnabled(false);
      setBaseDigestEnabled(digestEnabled && !digestOff);

      const warning = firstSave.kindleEmailWarning as string | undefined;
      const notes = [
        warning,
        digestOff ? "Digest is now off too, since none of your services are on to bundle." : undefined,
      ].filter(Boolean);
      ok(notes.length > 0 ? `Settings saved. ${notes.join(" ")}` : "All settings saved successfully.");
    });

  const sendTest = (service: string, key: string) =>
    run(key, async () => {
      // The test sends what's saved, not what's on screen: a test with unsaved
      // changes silently sends the old settings (or skips a just-enabled service).
      if (isDirty) throw new Error("You have unsaved changes. Save first, then send a test.");
      const data = await postJson("/api/deliver-now", { service });
      const result = data.result as { status?: string; error?: string; savedToDrive?: boolean } | undefined;
      if (result?.status === "success") {
        ok(result.savedToDrive ? "Saved to the \"1 Daily Scribe\" folder in your Google Drive." : "Sent! Check your Kindle inbox.");
      }
      else throw new Error(result?.error ?? "Delivery failed.");
    });

  return (
    <>
      <TabNav tabs={tabs} active={activeTab} onChange={setTab} />

      {kindlePaused && !drive.connected && (
        <KindlePausedBanner
          savedEmail={baseKindle}
          onDeliveryTab={activeTab === "delivery"}
          openDeliveryTab={() => setTab("delivery")}
        />
      )}

      {deliveryAlert && (
        <div className="alert" role="alert">
          {deliveryAlert}
        </div>
      )}

      {/* Delivery Setup Section */}
      <div hidden={activeTab !== "delivery"}>
        <section className="section">
          <h2>Delivery setup</h2>
          <DriveDelivery {...drive} />
          <h3>Kindle or other email</h3>
          <KindleSetupGuide paused={kindlePaused} offerDrive={!drive.connected} />
          <div className="field">
            <label htmlFor="global-kindle-email">Delivery email</label>
            <input
              id="global-kindle-email"
              type="email"
              value={kindleEmail}
              onChange={(e) => setKindleEmail(e.target.value)}
              placeholder="you@kindle.com"
            />
            <p className="hint">
              {drive.connected
                ? "Not used while Google Drive is connected. Editions come here again if you disconnect it."
                : "Your Send-to-Kindle address, or any inbox if you'd rather read it elsewhere."}
            </p>
          </div>

          <DeliveryFields
            idPrefix="delivery"
            time={deliveryTime}
            setTime={setDeliveryTime}
            tz={deliveryTz}
            setTz={setDeliveryTz}
          />

          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={digestEnabled}
                onChange={(e) => setDigestEnabled(e.target.checked)}
              />
              Send all selected Daily Scribe services as a single PDF
            </label>
          </div>

          <div className="field">
            <label htmlFor="delivery-text-size">Text size</label>
            <select
              id="delivery-text-size"
              value={textSize}
              onChange={(e) => setTextSize(e.target.value as TextSize)}
            >
              <option value="standard">Standard</option>
              <option value="large">Large</option>
              <option value="xlarge">Extra large</option>
            </select>
            <p className="hint">
              For news, Your Feeds, the Classic Novel, Home Assistant and D&amp;D. Try Large on a 6&quot; or 7&quot;
              Kindle. Crosswords, chess and kanji keep their layout.
            </p>
          </div>

          {digestEnabled && (
            <div className="actions">
              <button
                className="link"
                onClick={() => sendTest("digest", "test-digest")}
                disabled={busy !== null}
              >
                {busy === "test-digest" ? "Sending…" : "Send test now"}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* RTÉ News Section */}
      <div hidden={activeTab !== "rte"}>
        <section className="section">
          <h2>RTÉ News</h2>
          <p className="hint">A daily PDF of RTÉ headlines and summaries. Choose your sections.</p>

          <div className="field">
            <label>Sections</label>
            <div className="checkgrid">
              {RTE_FEEDS.map((f) => (
                <label key={f.key} className="check">
                  <input
                    type="checkbox"
                    checked={rteFeeds.has(f.key)}
                    onChange={() => toggleRteFeed(f.key)}
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </div>

          <div className="field" style={{ maxWidth: 220 }}>
            <label htmlFor="rte-max">Articles per section</label>
            <input
              id="rte-max"
              type="number"
              min={1}
              max={15}
              value={rteMax}
              onChange={(e) => setRteMax(Math.min(Math.max(Number(e.target.value) || 1, 1), 15))}
            />
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={rteEnabled}
                onChange={(e) => setRteEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("rte", "test-rte")}
              disabled={busy !== null}
            >
              {busy === "test-rte" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone RTÉ PDF.
            </p>
          )}
        </section>
      </div>

      {/* CBC News Section */}
      <div hidden={activeTab !== "cbc"}>
        <section className="section">
          <h2>CBC News</h2>
          <p className="hint">A daily PDF of CBC headlines and summaries. Choose your sections.</p>

          <div className="field">
            <label>Sections</label>
            <div className="checkgrid">
              {CBC_FEEDS.map((f) => (
                <label key={f.key} className="check">
                  <input
                    type="checkbox"
                    checked={cbcFeeds.has(f.key)}
                    onChange={() => toggleFeed(f.key)}
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="cbc-region">Regional news</label>
            <div className="regionrow">
              <label className="check">
                <input
                  type="checkbox"
                  checked={regionOn}
                  onChange={(e) => setRegionOn(e.target.checked)}
                />
                Include a region
              </label>
              <select
                id="cbc-region"
                value={regionKey}
                onChange={(e) => setRegionKey(e.target.value)}
                disabled={!regionOn}
              >
                {CBC_REGIONS.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field" style={{ maxWidth: 220 }}>
            <label htmlFor="cbc-max">Articles per section</label>
            <input
              id="cbc-max"
              type="number"
              min={1}
              max={15}
              value={cbcMax}
              onChange={(e) => setCbcMax(Math.min(Math.max(Number(e.target.value) || 1, 1), 15))}
            />
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={cbcEnabled}
                onChange={(e) => setCbcEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("cbc", "test-cbc")}
              disabled={busy !== null}
            >
              {busy === "test-cbc" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone CBC PDF.
            </p>
          )}
        </section>
      </div>

      {/* BBC News Section */}
      <div hidden={activeTab !== "bbc"}>
        <section className="section">
          <h2>BBC News</h2>
          <p className="hint">A daily PDF of BBC headlines and summaries. Choose your sections.</p>

          <div className="field">
            <label>Sections</label>
            <div className="checkgrid">
              {BBC_FEEDS.map((f) => (
                <label key={f.key} className="check">
                  <input
                    type="checkbox"
                    checked={bbcFeeds.has(f.key)}
                    onChange={() => toggleBbcFeed(f.key)}
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </div>

          <div className="field" style={{ maxWidth: 220 }}>
            <label htmlFor="bbc-max">Articles per section</label>
            <input
              id="bbc-max"
              type="number"
              min={1}
              max={15}
              value={bbcMax}
              onChange={(e) => setBbcMax(Math.min(Math.max(Number(e.target.value) || 1, 1), 15))}
            />
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={bbcEnabled}
                onChange={(e) => setBbcEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("bbc", "test-bbc")}
              disabled={busy !== null}
            >
              {busy === "test-bbc" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone BBC PDF.
            </p>
          )}
        </section>
      </div>

      {/* Your Feeds Section */}
      <div hidden={activeTab !== "feeds"}>
        <section className="section">
          <h2>Your Feeds</h2>
          <p className="hint">
            Add any site with an RSS or Atom feed: your local paper or TV station, a Substack, a blog.
            Paste the feed address, or just the site&apos;s homepage and Daily Scribe will look for
            its feed. Each edition carries posts from the last day, so a quiet day sends nothing.
          </p>
          <p className="hint">
            Some sites (like the New York Times) need JavaScript to work, so their homepage
            can&apos;t be read here. If a site won&apos;t add, look on it for an RSS link and paste
            that instead.
          </p>

          <div className="field">
            <label htmlFor="feed-url">Add a feed</label>
            <div className="feed-add">
              <input
                id="feed-url"
                type="url"
                inputMode="url"
                placeholder="e.g. yourwriter.substack.com or a news site's RSS link"
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFeed();
                  }
                }}
              />
              <button
                className="button button--secondary"
                onClick={addFeed}
                disabled={busy !== null || customFeeds.length >= MAX_CUSTOM_FEEDS}
              >
                {busy === "add-feed" ? "Checking…" : "Add"}
              </button>
            </div>
          </div>

          {customFeeds.length > 0 ? (
            <ul className="feed-list">
              {customFeeds.map((f) => (
                <li key={f.url}>
                  <span className="feed-list-text">
                    <strong>{f.title}</strong>
                    <span className="feed-list-url">{f.url}</span>
                  </span>
                  <button
                    className="link"
                    onClick={() => setCustomFeeds((prev) => prev.filter((x) => x.url !== f.url))}
                    aria-label={`Remove ${f.title}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No feeds yet.</p>
          )}
          <p className="hint">
            {customFeeds.length} of {MAX_CUSTOM_FEEDS} feeds. Each post prints as a headline and a
            short summary, like the other news sections, and the headline links to the original.
          </p>

          <div className="field" style={{ maxWidth: 220 }}>
            <label htmlFor="feeds-max">Posts per feed</label>
            <input
              id="feeds-max"
              type="number"
              min={1}
              max={MAX_FEED_POSTS}
              value={feedsMax}
              onChange={(e) =>
                setFeedsMax(Math.min(Math.max(Number(e.target.value) || 1, 1), MAX_FEED_POSTS))
              }
            />
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={feedsEnabled}
                onChange={(e) => setFeedsEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("feeds", "test-feeds")}
              disabled={busy !== null}
            >
              {busy === "test-feeds" ? "Sending…" : "Send test now"}
            </button>
          </div>
          <p className="hint">
            A test sends your feeds&apos; latest posts even if they&apos;re older than a day.
          </p>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone Your Feeds PDF.
            </p>
          )}
        </section>
      </div>

      {/* Home Assistant Credentials Section */}
      <div hidden={activeTab !== "home-assistant"}>
        <section className="section">
          <h2>
            Home Assistant credentials{" "}
            <span className={`badge${haSaved ? " on" : ""}`}>{haSaved ? "stored" : "not set"}</span>
          </h2>
          <p className="hint">
            Connect to your Home Assistant instance using your URL and a Long-Lived Access Token.
            Credentials are stored encrypted at rest. Your Home Assistant must be reachable from the
            internet (for example through Nabu Casa); a local address like 192.168.x.x won&apos;t work.
          </p>
          <p className="hint">
            Rather not expose it? Daily Scribe is{" "}
            <a href="https://github.com/RonanOD/dailyscribe" target="_blank" rel="noopener noreferrer">
              open source
            </a>
            , so you can run your own copy on your network.
          </p>

          <div className="field">
            <label htmlFor="ha-url">Home Assistant Base URL</label>
            <input
              id="ha-url"
              type="url"
              value={haUrl}
              onChange={(e) => setHaUrl(e.target.value)}
              placeholder="https://your-ha.ui.nabu.casa"
            />
          </div>

          <div className="field">
            <label htmlFor="ha-token">Long-Lived Access Token</label>
            <input
              id="ha-token"
              type="password"
              value={haToken}
              onChange={(e) => setHaToken(e.target.value)}
              placeholder={
                haSaved
                  ? "******************************"
                  : "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              }
            />
          </div>
        </section>

        {/* Home Assistant Summary Section */}
        <section className="section">
          <h2>Home Assistant Summary</h2>
          <p className="hint">
            Daily morning PDF briefing of your home status, 12h weather forecast, climate, and
            security alerts.
          </p>

          <div className="row">
            <div className="field">
              <label htmlFor="weather-entity">Weather Entity</label>
              <input
                id="weather-entity"
                type="text"
                value={weatherEntity}
                onChange={(e) => setWeatherEntity(e.target.value)}
                placeholder="weather.forecast_home"
              />
            </div>
            <div className="field">
              <label htmlFor="waste-calendar">Waste Calendar Entity</label>
              <input
                id="waste-calendar"
                type="text"
                value={wasteCalendar}
                onChange={(e) => setWasteCalendar(e.target.value)}
                placeholder="calendar.halifax_ns"
              />
            </div>
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={haEnabled}
                onChange={(e) => setHaEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("ha-summary", "test-ha")}
              disabled={busy !== null}
            >
              {busy === "test-ha" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone Home Assistant PDF.
            </p>
          )}
        </section>
      </div>

      {/* Kanji A Day Section */}
      <div hidden={activeTab !== "kanji"}>
        <section className="section">
          <h2>Kanji A Day</h2>
          <p className="hint">
            A daily kanji practice sheet — stroke order, readings, an example word, and a writing
            grid. Each day introduces new kanji; nothing repeats until you reach the end of the
            level.
          </p>

          <div className="row">
            <div className="field" style={{ maxWidth: 220 }}>
              <label htmlFor="kanji-per-day">New kanji per day</label>
              <input
                id="kanji-per-day"
                type="number"
                min={1}
                max={10}
                value={kanjiPerDay}
                onChange={(e) =>
                  setKanjiPerDay(Math.min(Math.max(Number(e.target.value) || 1, 1), 10))
                }
              />
            </div>
            <div className="field" style={{ maxWidth: 220 }}>
              <label htmlFor="kanji-level">Study up to</label>
              <select
                id="kanji-level"
                value={maxJlptLevel}
                onChange={(e) => setMaxJlptLevel(Number(e.target.value))}
              >
                {JLPT_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    JLPT N{lvl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={kanjiEnabled}
                onChange={(e) => setKanjiEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("kanji", "test-kanji")}
              disabled={busy !== null}
            >
              {busy === "test-kanji" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone Kanji PDF.
            </p>
          )}
        </section>

        {afterFields}
      </div>

      {/* Crossword Section */}
      <div hidden={activeTab !== "universal-crossword"}>
        <section className="section">
          <h2>Universal Crossword</h2>
          <p className="hint">
            The real daily Universal Crossword — a full-size grid and clues on page one, the answer
            key on page two. No need to mail anything back.
          </p>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={crosswordEnabled}
                onChange={(e) => setCrosswordEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("universal-crossword", "test-crossword")}
              disabled={busy !== null}
            >
              {busy === "test-crossword" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone Crossword PDF.
            </p>
          )}
        </section>
      </div>

      {/* Classic Novel Section */}
      <div hidden={activeTab !== "novel"}>
        <section className="section">
          <h2>Classic Novel</h2>
          <p className="hint">
            A classic book in short daily readings, from the carefully proofread public-domain editions at
            Standard Ebooks. Each reading ends at a chapter or a natural break where it can.
          </p>
          {novel?.status && <p className="hint">{novel.status}</p>}

          <div className="row">
            <div className="field" style={{ maxWidth: 420 }}>
              <label htmlFor="novel-book">Book</label>
              <select id="novel-book" value={novelBook} onChange={(e) => setNovelBook(e.target.value)}>
                {novelBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.author}) · {Math.ceil(b.readings / (novelPace === 20 ? 2 : 1))} days
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ maxWidth: 200 }}>
              <label htmlFor="novel-pace">Reading time</label>
              <select id="novel-pace" value={novelPace} onChange={(e) => setNovelPace(Number(e.target.value))}>
                <option value={10}>About 10 minutes</option>
                <option value={20}>About 20 minutes</option>
              </select>
            </div>
          </div>

          <fieldset className="radio-group">
            <legend>When a reading arrives</legend>
            <label>
              <input
                type="radio"
                name="novel-mode"
                checked={novelMode === "advance"}
                onChange={() => setNovelMode("advance")}
              />
              Advance daily: each edition carries the next reading.
            </label>
            <label>
              <input
                type="radio"
                name="novel-mode"
                checked={novelMode === "repeat"}
                onChange={() => setNovelMode("repeat")}
              />
              Repeat until done: the same reading comes back until you tick Done and mail the page to
              my@dailyscribe.ca (or tap the link on that page). After 7 days it pauses.
            </label>
          </fieldset>
          <p className="hint">Switching books keeps your place in each one.</p>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={novelEnabled}
                onChange={(e) => setNovelEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("novel", "test-novel")}
              disabled={busy !== null}
            >
              {busy === "test-novel" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone reading.
            </p>
          )}
        </section>
      </div>

      {/* Chess Section */}
      <div hidden={activeTab !== "chess"}>
        <section className="section">
          <h2>Chess Puzzles</h2>
          <p className="hint">
            Daily puzzles from the Lichess puzzle database, picked for your level. Each one shows the
            board, whose move it is, and the task. Write your answer in the margin; the solutions are
            behind a spacer page. No need to mail anything back.
          </p>

          <div className="row">
            <div className="field" style={{ maxWidth: 220 }}>
              <label htmlFor="chess-per-day">Puzzles per day</label>
              <input
                id="chess-per-day"
                type="number"
                min={1}
                max={MAX_CHESS_PER_DAY}
                value={chessPerDay}
                onChange={(e) =>
                  setChessPerDay(Math.min(Math.max(Number(e.target.value) || 1, 1), MAX_CHESS_PER_DAY))
                }
              />
            </div>
            <div className="field" style={{ maxWidth: 260 }}>
              <label htmlFor="chess-difficulty">Difficulty</label>
              <select
                id="chess-difficulty"
                value={chessDifficulty}
                onChange={(e) => setChessDifficulty(e.target.value)}
              >
                {CHESS_LEVELS.map((lvl) => (
                  <option key={lvl.key} value={lvl.key}>
                    {lvl.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={chessEnabled}
                onChange={(e) => setChessEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("chess", "test-chess")}
              disabled={busy !== null}
            >
              {busy === "test-chess" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone Chess PDF.
            </p>
          )}
        </section>
      </div>

      {/* DnD Section */}
      <div hidden={activeTab !== "dnd"}>
        <section className="section">
          <h2>DnD 5e Campaign</h2>
          <p className="hint">
            A solo Dungeons &amp; Dragons campaign, one room a day. Write your move in the boxes by
            hand, mail the page back, and Daily Scribe reads it and continues the story on your
            next edition.
          </p>
          {dnd?.status && (
            <p className="hint">
              <strong>Your game:</strong> {dnd.status}
            </p>
          )}

          <div className="actions">
            <label className="toggle">
              <input
                type="checkbox"
                checked={dndEnabled}
                onChange={(e) => setDndEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <button
              className="link"
              onClick={() => sendTest("dnd", "test-dnd")}
              disabled={busy !== null}
            >
              {busy === "test-dnd" ? "Sending…" : "Send test now"}
            </button>
          </div>
          {digestEnabled && (
            <p className="hint">
              Digest is on — this sends your bundled digest, not a standalone DnD PDF.
            </p>
          )}
        </section>
      </div>

      {/* Single Unified Save Button at bottom */}
      <section className="section">
        <button
          className="button"
          onClick={saveAll}
          disabled={busy !== null || !isDirty}
          style={{ width: "100%", padding: "12px 20px", fontSize: 16 }}
        >
          {busy === "save-all" ? "Saving changes…" : "Save changes"}
        </button>
      </section>

      {message && <p className={`message ${message.kind}`}>{message.text}</p>}
    </>
  );
}
