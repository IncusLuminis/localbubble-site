import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import aboutHtml from "../about.html?raw";
import privacyHtml from "../privacy.html?raw";
import notFoundHtml from "../404.html?raw";
import sitemapXml from "../public/sitemap.xml?raw";
import robotsTxt from "../public/robots.txt?raw";
import viteConfigSource from "../vite.config.ts?raw";
import controlsSource from "../src/ui/controls.ts?raw";
import infoDialogSource from "../src/ui/infoDialog.ts?raw";
import simplificationsSource from "../src/ui/simplificationsDialog.ts?raw";
import { ABOUT_PAGE_PATH } from "../src/ui/infoDialog";

const CANONICAL_HOME = "https://localbubble.space/";
const CANONICAL_ABOUT = "https://localbubble.space/about";
const CANONICAL_PRIVACY = "https://localbubble.space/privacy";

describe("Local Bubble sitemap and robots", () => {
  it("lists the canonical home, about, and privacy URLs", () => {
    expect(sitemapXml).toContain(`<loc>${CANONICAL_HOME}</loc>`);
    expect(sitemapXml).toContain(`<loc>${CANONICAL_ABOUT}</loc>`);
    expect(sitemapXml).toContain(`<loc>${CANONICAL_PRIVACY}</loc>`);
    expect(sitemapXml).not.toContain("privacy.html");
    expect(sitemapXml).not.toContain("/404");
  });

  it("allows crawling and points at the production sitemap", () => {
    expect(robotsTxt).toContain("User-agent: *");
    expect(robotsTxt).toContain("Allow: /");
    expect(robotsTxt).toContain("Sitemap: https://localbubble.space/sitemap.xml");
    expect(robotsTxt).not.toContain("Disallow:");
  });
});

describe("Local Bubble canonical metadata", () => {
  it("keeps the indexed home and about canonicals", () => {
    expect(indexHtml).toContain(`<link rel="canonical" href="${CANONICAL_HOME}" />`);
    expect(aboutHtml).toContain(`<link rel="canonical" href="${CANONICAL_ABOUT}" />`);
    expect(privacyHtml).toContain(`<link rel="canonical" href="${CANONICAL_PRIVACY}" />`);
  });

  it("does not give the 404 page a homepage canonical", () => {
    expect(notFoundHtml).toContain('name="robots" content="noindex"');
    expect(notFoundHtml).not.toContain('rel="canonical"');
    expect(notFoundHtml).toContain("<h1>Page not found</h1>");
  });
});

describe("Local Bubble crawlable HTML and internal links", () => {
  it("keeps the explorer mount and adds crawlable homepage content", () => {
    expect(indexHtml).toContain('<div id="app"></div>');
    expect(indexHtml).toContain("<h1>Local Bubble — Interactive 3D Map of the Solar Neighborhood</h1>");
    expect(indexHtml).toContain('href="/about"');
    expect(indexHtml).toContain('href="/privacy"');
    expect(indexHtml).toContain('id="crawlable-home"');
    expect(indexHtml).toContain("<details id=\"crawlable-home\">");
    expect(indexHtml).toContain("<summary>About this map</summary>");
    expect(indexHtml).not.toContain("visually-hidden");
    expect(indexHtml).toContain("/src/main.ts");
  });

  it("links the About page to the canonical privacy URL", () => {
    expect(aboutHtml).toContain('href="/privacy"');
    expect(aboutHtml).not.toContain("privacy.html");
  });

  it("states the current scene-record split and public source repository", () => {
    expect(aboutHtml).toContain("1,098 records");
    expect(aboutHtml).toContain("1,096 catalogued astronomical objects");
    expect(aboutHtml).toContain("https://github.com/IncusLuminis/localbubble-site");
    expect(aboutHtml).toContain("THIRD_PARTY_DATA.md");
    expect(aboutHtml).not.toContain("956 objects");
    expect(aboutHtml).not.toContain("visualization-studio-tools");
    expect(infoDialogSource).toContain("1,098 records");
    expect(infoDialogSource).toContain("1,096 catalogued astronomical objects");
    expect(infoDialogSource).toContain("THIRD_PARTY_DATA.md");
    expect(infoDialogSource).not.toContain("956 objects");
  });

  it("keeps Simplifications copy aligned with the current catalog", () => {
    expect(simplificationsSource).toContain("Solar neighborhood");
    expect(simplificationsSource).toContain("1,098 records");
    expect(simplificationsSource).not.toContain("1098-object catalog");
    expect(simplificationsSource).not.toContain("~800 pc radius");
    expect(simplificationsSource).not.toContain("live-resolved lookup");
  });

  it("points Settings at the canonical privacy URL", () => {
    expect(controlsSource).toContain('privacyLink.href = "/privacy"');
    expect(controlsSource).not.toContain("/privacy.html");
  });

  it("links the existing Info dialog to the About page", () => {
    expect(ABOUT_PAGE_PATH).toBe("/about");
    expect(infoDialogSource).toContain("ABOUT_PAGE_PATH");
    expect(infoDialogSource).toContain("aboutPageAnchor.href = ABOUT_PAGE_PATH");
  });

  it("builds the 404 page as a Vite HTML entry", () => {
    expect(viteConfigSource).toContain("./404.html");
    expect(viteConfigSource).toContain("./about.html");
    expect(viteConfigSource).toContain("./privacy.html");
    expect(notFoundHtml).toContain('href="/"');
    expect(notFoundHtml).toContain('href="/about"');
    expect(notFoundHtml).toContain('href="/privacy"');
  });
});
