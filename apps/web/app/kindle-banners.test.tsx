import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

import { KindlePausedBanner } from "./dashboard/kindle-paused-banner";
import { OnboardingFlow } from "./onboarding/onboarding-flow";

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");
const banner = (savedEmail: string, onDeliveryTab: boolean) =>
  text(renderToStaticMarkup(h(KindlePausedBanner, { savedEmail, onDeliveryTab, openDeliveryTab: () => {} })));

describe("Kindle pause banners", () => {
  it("shows on the dashboard only for a saved Kindle address", () => {
    expect(banner("Reader_aB1@Kindle.com", true)).toContain("change your delivery email below to your normal inbox.");
    expect(banner("reader@free.kindle.com", false)).toContain("delivery email on the Delivery tab to your normal inbox.");
    expect(banner("reader@example.com", true)).toBe("");
    expect(banner("", true)).toBe("");
  });

  it("shows on the first sign-up step only while paused", () => {
    const flow = (kindlePaused: boolean) =>
      text(renderToStaticMarkup(h(OnboardingFlow, { email: "a@b.co", services: [], kindlePaused })));
    expect(flow(true)).toContain("Kindle delivery is paused right now.");
    expect(flow(false)).not.toContain("paused");
  });
});
