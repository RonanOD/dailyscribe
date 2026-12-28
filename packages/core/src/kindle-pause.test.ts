import { afterEach, describe, expect, it, vi } from "vitest";
import { createResendDeliverer } from "./delivery/email";
import { isPausedKindleAddress, KINDLE_PAUSED_MESSAGE } from "./kindle-pause";

const send = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("resend", () => ({ Resend: class { emails = { send }; } }));

afterEach(() => {
  vi.unstubAllEnvs();
  send.mockClear();
});

describe("Kindle pause", () => {
  it("pauses Kindle addresses, in any case, unless the variable is exactly \"false\"", () => {
    for (const value of [undefined, "", "true", "FALSE"]) {
      vi.stubEnv("KINDLE_SENDS_PAUSED", value);
      expect(isPausedKindleAddress("Reader_aB1@Kindle.com")).toBe(true);
      expect(isPausedKindleAddress("reader@free.kindle.com")).toBe(true);
      expect(isPausedKindleAddress("reader@pbsync.com")).toBe(false);
    }
    vi.stubEnv("KINDLE_SENDS_PAUSED", "false");
    expect(isPausedKindleAddress("reader@kindle.com")).toBe(false);
  });

  it("stops the deliverer from emailing a Kindle, but not other addresses", async () => {
    vi.stubEnv("KINDLE_SENDS_PAUSED", undefined);
    const deliverer = createResendDeliverer({ apiKey: "re_test", from: "my@dailyscribe.ca" });
    const opts = { subject: "s", text: "t", assets: [] };
    await expect(deliverer.deliver({ ...opts, to: "reader@kindle.com" })).rejects.toThrow(KINDLE_PAUSED_MESSAGE);
    expect(send).not.toHaveBeenCalled();
    await deliverer.deliver({ ...opts, to: "reader@pbsync.com" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
