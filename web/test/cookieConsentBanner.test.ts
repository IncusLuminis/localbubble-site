import { describe, expect, it } from "vitest";
import { shouldShowConsentBanner } from "../src/ui/cookieConsentBanner";
import { shouldShowLocalBubbleConsentBanner } from "../src/consent/localbubbleConsent";
import indexHtml from "../index.html?raw";
import controlsSource from "../src/ui/controls.ts?raw";

describe("shouldShowConsentBanner", () => {
  it("is true when the user hasn't yet answered", () => {
    expect(shouldShowConsentBanner("undecided")).toBe(true);
  });

  it("is false once the user has accepted", () => {
    expect(shouldShowConsentBanner("accepted")).toBe(false);
  });

  it("is false once the user has declined", () => {
    expect(shouldShowConsentBanner("declined")).toBe(false);
  });
});

describe("Local Bubble consent entry points", () => {
  it("keeps a single existing banner and does not load the generic Consent V1 UI", () => {
    expect(indexHtml).toContain("/consent/vendor/consent-core.js");
    expect(indexHtml).toContain("/consent/vendor/preferences-store.js");
    expect(indexHtml).not.toContain("consent-ui.js");
    expect(indexHtml).not.toContain("consent-ui.css");
    expect(controlsSource).toContain("Remember settings");
    expect(controlsSource).toContain("Change choice");
    expect(controlsSource).toContain("Stop remembering");
    expect(controlsSource).toContain("Privacy notice");
  });

  it("does not treat a missing Consent V1 decision as granted", () => {
    const consent = {
      getDecision: () => ({
        status: "undecided" as const,
        reason: "missing",
        persistence: "none" as const,
        policyVersion: "2026-12-v1",
        decidedAt: null,
        expiresAt: null,
        choices: {
          preferences: false,
          rememberObserverLocation: false,
          analytics: false,
          media: false,
          ads: false,
        },
      }),
    };
    expect(shouldShowLocalBubbleConsentBanner(consent as never, null)).toBe(true);
  });
});
