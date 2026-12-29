import type { Subscription } from "@dailyscribe/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  collections: vi.fn(),
  claimDispatchAttempt: vi.fn(async () => null),
}));
vi.mock("@dailyscribe/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dailyscribe/core")>()),
  ...mocks,
}));

import { dispatchDue, runSubscription } from "./runner";

const sub = (kindleEmail: string) =>
  ({
    userId: "u1",
    service: "cbc",
    enabled: true,
    config: { kindleEmail, timezone: "UTC", deliveryTime: "00:00" },
  }) as unknown as Subscription;
const now = new Date("2026-12-28T12:00:00Z");

const insertDelivery = vi.fn();
const noDrive = { userSecrets: { findOne: async () => null }, deliveries: { insertOne: insertDelivery } };
beforeEach(() => {
  vi.stubEnv("KINDLE_SENDS_PAUSED", undefined);
  mocks.collections.mockResolvedValue(noDrive);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("runSubscription while Kindle sends are paused", () => {
  it.each([{ force: false }, { force: true }])("skips a Kindle and records nothing (%o)", async (opts) => {
    const res = await runSubscription(sub("Reader@Kindle.com"), now, opts);
    expect(res.status).toBe("skipped");
    expect(res.error).toMatch(/paused/);
    expect(insertDelivery).not.toHaveBeenCalled();
    expect(mocks.claimDispatchAttempt).not.toHaveBeenCalled();
  });

  it("still dispatches other addresses", async () => {
    mocks.collections.mockResolvedValue({
      ...noDrive,
      subscriptions: { find: () => ({ toArray: async () => [sub("a@kindle.com"), sub("b@pbsync.com")] }) },
    });
    await dispatchDue(now);
    expect(mocks.claimDispatchAttempt).toHaveBeenCalledTimes(1);
  });

  it("resumes Kindle sends when the variable is \"false\"", async () => {
    vi.stubEnv("KINDLE_SENDS_PAUSED", "false");
    mocks.collections.mockResolvedValue({});
    await runSubscription(sub("a@kindle.com"), now);
    expect(mocks.claimDispatchAttempt).toHaveBeenCalledTimes(1);
  });
});
