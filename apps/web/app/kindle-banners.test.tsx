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
    expect(banner("Reader_aB1@Kindle.com", true)).toContain("connect Google Drive or change your delivery email to your normal inbox, both below.");
    expect(banner("reader@free.kindle.com", false)).toContain("normal inbox, both on the Delivery tab.");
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

  it("offers Google Drive to everyone, and hides the pause banner once it is connected", () => {
    const form = (drive?: { connected: boolean }) => {
      const cbc = { config: { kindleEmail: "reader@kindle.com" }, enabled: true };
      return text(renderToStaticMarkup(h(DashboardForm, { cbc, kindlePaused: true, drive } as Parameters<typeof DashboardForm>[0])));
    };
    expect(form()).toContain("Kindle deliveries are paused.");
    expect(form()).toContain("Connect Google Drive at the top of this page");
    expect(form({ connected: true })).not.toContain("at the top of this page");
    expect(form({ connected: true })).toContain("Disconnect Google Drive");
    expect(form({ connected: true })).not.toContain("Kindle deliveries are paused.");
    // Drive comes first, ahead of the Kindle address.
    const shown = form({ connected: true });
    expect(shown.indexOf("Google Drive")).toBeLessThan(shown.indexOf("Delivery email"));
  });

  it("warns in the dashboard's Kindle guide only while paused", () => {
    const form = (kindlePaused: boolean) =>
      text(renderToStaticMarkup(h(DashboardForm, { cbc: null, kindlePaused } as Parameters<typeof DashboardForm>[0])));
    const warning = /paste it into the text box below\.We are currently unable to send Daily Scribe PDFs by email/;
    expect(form(true)).toMatch(warning);
    expect(form(false)).not.toContain("currently unable");
  });

  it("shows on the first sign-up step only while paused", () => {
    const flow = (kindlePaused: boolean) =>
      text(renderToStaticMarkup(h(OnboardingFlow, { email: "a@b.co", services: [], kindlePaused })));
    expect(flow(true)).toContain("Kindle delivery is paused right now.");
    expect(flow(false)).not.toContain("paused");
    // Google Drive is the default while Kindle can't be chosen.
    expect(flow(true)).toContain("My Kindle (paused)");
    expect(flow(true)).toContain("Google will ask you to allow this");
    expect(flow(false)).toContain("Send a test page to my Kindle");
  });
});
