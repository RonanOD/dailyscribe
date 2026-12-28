import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), insertOne: vi.fn(), updateMany: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    webhooks = { verify: mocks.verify };
  },
}));
vi.mock("@dailyscribe/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dailyscribe/core")>()),
  collections: async () => ({
    deliveryEvents: { insertOne: mocks.insertOne },
    subscriptions: { updateMany: mocks.updateMany },
  }),
}));

import { POST } from "./route";

const send = (type: string, bounceType?: string) => {
  mocks.verify.mockReturnValue({
    type,
    created_at: "2026-12-01T00:00:00Z",
    data: {
      email_id: "e1",
      to: ["Jane.Doe@Kindle.com"],
      ...(bounceType ? { bounce: { type: bounceType, subType: "General", message: "no such user" } } : {}),
    },
  });
  return POST(new Request("http://localhost/api/webhooks/resend-events", { method: "POST", body: "{}" }));
};

describe("resend-events webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("RESEND_EVENTS_WEBHOOK_SECRET", "test");
    vi.stubEnv("RESEND_API_KEY", "test");
    mocks.updateMany.mockResolvedValue({ modifiedCount: 1 });
  });

  it.each([
    ["email.bounced", "Permanent"],
    ["email.complained", undefined],
  ])("disables subscriptions saved with a mixed-case address on %s", async (type, bounceType) => {
    const res = await send(type, bounceType);
    expect(await res.json()).toMatchObject({ ok: true, disabled: 1 });
    expect(mocks.insertOne.mock.calls[0][0].to).toEqual(["jane.doe@kindle.com"]);

    const [filter, update] = mocks.updateMany.mock.calls[0];
    const matchers: RegExp[] = filter["config.kindleEmail"].$in;
    const matches = (stored: string) => matchers.some((re) => re.test(stored));
    expect(matches("Jane.Doe@Kindle.com")).toBe(true);
    expect(matches("jane.doe@kindle.com")).toBe(true);
    expect(matches("someone.else@kindle.com")).toBe(false);
    expect(filter.enabled).toBe(true);
    expect(update.$set.enabled).toBe(false);
  });

  it("leaves subscriptions on after a temporary bounce", async () => {
    await send("email.bounced", "Transient");
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
