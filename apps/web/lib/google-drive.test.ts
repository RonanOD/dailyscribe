import type { Subscription } from "@dailyscribe/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  collections: vi.fn(),
  claimDispatchAttempt: vi.fn(),
  getPlugin: vi.fn(),
  emailed: vi.fn(),
}));
vi.mock("@dailyscribe/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dailyscribe/core")>()),
  collections: mocks.collections,
  getPlugin: mocks.getPlugin,
  createResendDeliverer: () => ({ deliver: mocks.emailed }),
}));

import { encryptSecret } from "@dailyscribe/core";
import { DRIVE_RECONNECT_ERROR, DRIVE_SCOPE, driveAuthUrl, exchangeDriveCode, saveToDrive } from "./google-drive";
import { runSubscription } from "./runner";

const pdf = { filename: "edition.pdf", contentType: "application/pdf", bytes: Buffer.from("%PDF-1.3 fake") };
const calls: { method: string; url: URL; body: string }[] = [];
/** Google, faked: `existing` holds the ids files.list returns for the folder, the file and old editions. */
function google(existing: { folder?: string; file?: string; old?: string[]; oldFails?: boolean } = {}, token: { status?: number; body?: object } = {}) {
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const body = init.body instanceof Uint8Array ? Buffer.from(init.body).toString() : String(init.body ?? "");
    calls.push({ method: init.method ?? "GET", url, body });
    if (url.hostname === "oauth2.googleapis.com") {
      return Response.json(token.body ?? { access_token: "at" }, { status: token.status ?? 200 });
    }
    if (!init.method) {
      const q = url.searchParams.get("q")!;
      if (q.includes("createdTime <")) {
        if (existing.oldFails) return Response.json({}, { status: 500 });
        return Response.json({ files: (existing.old ?? []).map((id) => ({ id })) });
      }
      const id = q.includes("in parents") ? existing.file : existing.folder;
      return Response.json({ files: id ? [{ id }] : [] });
    }
    return Response.json({ id: "new-id" });
  });
}

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  vi.stubEnv("AUTH_GOOGLE_ID", "client");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "secret");
  vi.stubEnv("KINDLE_SENDS_PAUSED", undefined);
  vi.stubEnv("SECRETS_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("connecting", () => {
  it("asks only for drive.file, with offline access", () => {
    const url = new URL(driveAuthUrl("https://my.dailyscribe.ca", "s1"));
    expect(url.searchParams.get("scope")).toBe(DRIVE_SCOPE);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("redirect_uri")).toBe("https://my.dailyscribe.ca/api/drive/callback");
  });

  it("notices when the Drive permission was unticked", async () => {
    google({}, { body: { access_token: "at", refresh_token: "rt", scope: "openid" } });
    expect(await exchangeDriveCode("c", "https://x.test")).toBe("not-granted");
    google({}, { body: { access_token: "at", refresh_token: "rt", scope: `openid ${DRIVE_SCOPE}` } });
    expect(await exchangeDriveCode("c", "https://x.test")).toEqual({ accessToken: "at", refreshToken: "rt" });
  });
});

describe("saveToDrive", () => {
  it("creates the folder and uploads into it the first time", async () => {
    google();
    await saveToDrive("rt", [pdf]);
    const [folder, upload] = calls.filter((c) => c.url.hostname === "www.googleapis.com" && c.method === "POST");
    expect(JSON.parse(folder.body).name).toBe("1 Daily Scribe");
    expect(upload.url.pathname).toBe("/upload/drive/v3/files");
    expect(upload.body).toContain('"parents":["new-id"]');
    expect(upload.body).toContain("%PDF-1.3 fake");
  });

  it("replaces a same-named edition instead of adding a duplicate", async () => {
    google({ folder: "f1", file: "e1" });
    await saveToDrive("rt", [pdf]);
    const writes = calls.filter((c) => c.url.hostname === "www.googleapis.com" && c.method !== "GET");
    expect(writes.map((c) => [c.method, c.url.pathname])).toEqual([["PATCH", "/upload/drive/v3/files/e1"]]);
  });

  it("bins editions over 7 days old, after saving the new one", async () => {
    google({ folder: "f1", old: ["o1", "o2"] });
    await saveToDrive("rt", [pdf], new Date("2027-01-10T12:00:00Z"));
    const list = calls.find((c) => c.url.searchParams.get("q")?.includes("createdTime <"))!;
    expect(list.url.searchParams.get("q")).toContain("'f1' in parents");
    expect(list.url.searchParams.get("q")).toContain("createdTime < '2027-01-03T12:00:00'");
    const writes = calls.filter((c) => c.url.hostname === "www.googleapis.com" && c.method !== "GET");
    expect(writes.map((c) => [c.method, c.url.pathname])).toEqual([
      ["POST", "/upload/drive/v3/files"],
      ["PATCH", "/drive/v3/files/o1"],
      ["PATCH", "/drive/v3/files/o2"],
    ]);
    expect(JSON.parse(writes[1].body)).toEqual({ trashed: true });
  });

  it("still counts the edition as saved when the tidy-up fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    google({ folder: "f1", oldFails: true });
    await expect(saveToDrive("rt", [pdf])).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("asks for a reconnect when access was revoked", async () => {
    google({}, { status: 400, body: { error: "invalid_grant" } });
    await expect(saveToDrive("rt", [pdf])).rejects.toThrow(DRIVE_RECONNECT_ERROR);
  });
});

describe("runSubscription with Drive connected", () => {
  it("saves a paused Kindle reader's edition to Drive, emails nothing, and hides the token from plugins", async () => {
    google({ folder: "f1" });
    const doc = { provider: "google-drive", data: encryptSecret("rt") };
    const insertOne = vi.fn();
    mocks.collections.mockResolvedValue({
      userSecrets: { findOne: async () => doc, find: () => ({ toArray: async () => [doc] }) },
      deliveries: { insertOne },
    });
    const run = vi.fn(async () => [pdf]);
    mocks.getPlugin.mockReturnValue({ id: "cbc", label: "CBC News", run });
    const sub = {
      userId: "u1",
      service: "cbc",
      config: { kindleEmail: "a@kindle.com", timezone: "UTC", deliveryTime: "00:00" },
    } as unknown as Subscription;

    const res = await runSubscription(sub, new Date("2026-12-29T12:00:00Z"), { force: true });

    expect(res).toMatchObject({ status: "success", savedToDrive: true });
    expect(calls.some((c) => c.url.pathname.startsWith("/upload/"))).toBe(true);
    expect(mocks.emailed).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ secrets: {} }));
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }));
  });
});
