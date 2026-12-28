import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));

import { DashboardForm } from "./dashboard/dashboard-form";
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

  it("reads the delivery settings of someone whose only service is the novel", () => {
    const config = {
      bookId: "a-christmas-carol",
      pace: 10 as const,
      mode: "advance" as const,
      kindleEmail: "reader@kindle.com",
      deliveryTime: "06:30",
      timezone: "Europe/Dublin",
    };
    const html = renderToStaticMarkup(
      h(DashboardForm, { cbc: null, novel: { config, enabled: true }, kindlePaused: true } as Parameters<typeof DashboardForm>[0]),
    );
    expect(text(html)).toContain("Kindle deliveries are paused.");
    expect(html).toContain('value="reader@kindle.com"');
    expect(html).toContain('value="06:30"');
  });

  it("shows on the first sign-up step only while paused", () => {
    const flow = (kindlePaused: boolean) =>
      text(renderToStaticMarkup(h(OnboardingFlow, { email: "a@b.co", services: [], kindlePaused })));
    expect(flow(true)).toContain("Kindle delivery is paused right now.");
    expect(flow(false)).not.toContain("paused");
  });
});
