import { describe, expect, it } from "vitest";
import privacyHtml from "../privacy.html?raw";
import controlsSource from "../src/ui/controls.ts?raw";
import viteConfigSource from "../vite.config.ts?raw";
import sitemapXml from "../public/sitemap.xml?raw";
import mainSource from "../src/main.ts?raw";

describe("Local Bubble privacy notice", () => {
  it("uses the approved project wording and contact", () => {
    expect(privacyHtml).toContain("Local Bubble is an IncusLuminis project");
    expect(privacyHtml).toContain("mailto:incusluminis@gmail.com");
    expect(privacyHtml).toContain("Last updated: 25 December 2026.");
    expect(privacyHtml).not.toContain("Draft for review");
    expect(privacyHtml).not.toContain("This draft is not a legally approved notice.");
    expect(privacyHtml).not.toContain("contact@mortain.band");
    expect(privacyHtml).not.toContain("YouTube");
  });

  it("describes Local Bubble storage, withdrawal, and unresolved RUM without claiming zero analytics", () => {
    expect(privacyHtml).toContain("il-consent-v1");
    expect(privacyHtml).toContain("lb-viewer-settings");
    expect(privacyHtml).toContain("180 days");
    expect(privacyHtml).toContain("star rendering style, radius, object size");
    expect(privacyHtml).toContain("Stop remembering");
    expect(privacyHtml).toContain("keeps the current live viewer");
    expect(privacyHtml).toContain("Cloudflare Pages");
    expect(privacyHtml).toContain("Cloudflare Web Analytics / RUM association and delivery for this site remain under separate");
    expect(privacyHtml).toContain("Live analytics or other third-party processing, if present, is outside");
    expect(privacyHtml).not.toContain("consent-core.js");
    expect(privacyHtml).not.toContain("/src/main.ts");
    expect(privacyHtml).toContain('href="/"');
  });

  it("exposes a persistent Settings link and a crawlable notice URL", () => {
    expect(controlsSource).toContain('privacyLink.href = "/privacy"');
    expect(controlsSource).not.toContain('privacyLink.href = "/privacy.html"');
    expect(controlsSource).toContain('privacyLink.textContent = "Privacy notice"');
    expect(viteConfigSource).toContain("./privacy.html");
    expect(sitemapXml).toContain("https://localbubble.space/privacy");
    expect(mainSource).toContain("syncConsentBannerInset()");
  });
});
