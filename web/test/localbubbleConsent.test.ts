import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PERSISTED_SETTINGS } from "../src/ui/settingsPersistence";
import {
  LEGACY_CONSENT_STORAGE_KEY,
  LEGACY_PERSISTED_SETTINGS_STORAGE_KEY,
} from "../src/ui/settingsPersistence";
import {
  VIEWER_SETTINGS_STORAGE_KEY,
  acceptViewerSettingsPersistence,
  createLocalBubbleConsentRuntime,
  loadAuthorizedPersistedSettings,
  persistViewerSettings,
  refuseViewerSettingsPersistence,
  retainSettingsWritePersisted,
  shouldShowLocalBubbleConsentBanner,
  viewerSettingsStatusText,
  withdrawViewerSettingsKeepingLiveState,
} from "../src/consent/localbubbleConsent";
import { DEFAULT_REALWORLD_STAR_TUNING } from "../src/scene/realworldStars";
import mainSource from "../src/main.ts?raw";
import consentCoreSource from "../public/consent/vendor/consent-core.js?raw";
import preferencesStoreSource from "../public/consent/vendor/preferences-store.js?raw";
import consentUiSource from "../public/consent/vendor/consent-ui.js?raw";
import localbubbleManifestSource from "../public/consent/vendor/localbubble.json?raw";
import vendorDoc from "../public/consent/VENDOR.md?raw";

const VENDOR_SOURCES = {
  "consent-core.js": consentCoreSource,
  "preferences-store.js": preferencesStoreSource,
  "consent-ui.js": consentUiSource,
  "localbubble.json": localbubbleManifestSource,
} as const;

const VENDOR_HASHES = {
  "consent-core.js": "7a9ceb6fb0f9146ab451002b6129d0a68bc95eb6113a44ecb6756d37df19d272",
  "preferences-store.js": "582467c6c5198af42d2d69541f55a5615998f918fcecaf0a1cf396b1debf7e4e",
  "consent-ui.js": "c1ddb3634d70abfb216fb8753959c6f8ad0f01b8504d64f1f344dc856d28bfae",
  "localbubble.json": "7119bd60dc35671598b69b65022d7ef6f1f235577014db9a9407310bdf03f8ec",
} as const;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function makeMemoryStorage(initial: Record<string, string> = {}): Storage & {
  data: Record<string, string>;
  reads: string[];
  writes: string[];
} {
  const data: Record<string, string> = { ...initial };
  const reads: string[] = [];
  const writes: string[] = [];
  return {
    data,
    reads,
    writes,
    get length() {
      return Object.keys(data).length;
    },
    clear() {
      for (const key of Object.keys(data)) {
        delete data[key];
      }
    },
    getItem(key: string) {
      reads.push(key);
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    key(index: number) {
      return Object.keys(data)[index] ?? null;
    },
    removeItem(key: string) {
      writes.push(`remove:${key}`);
      delete data[key];
    },
    setItem(key: string, value: string) {
      writes.push(key);
      data[key] = String(value);
    },
  };
}

beforeAll(() => {
  new Function(consentCoreSource)();
  new Function(preferencesStoreSource)();
});

describe("vendored Consent V1 snapshot", () => {
  it("matches the accepted C01/C02 hashes", async () => {
    for (const [file, expected] of Object.entries(VENDOR_HASHES)) {
      expect(await sha256(VENDOR_SOURCES[file as keyof typeof VENDOR_SOURCES])).toBe(expected);
    }
    expect(vendorDoc).toContain("7775f5e866ab8acd0fd502473f25c5747f3715b5eb288a9970da76d4ce80a621");
  });
});

describe("Local Bubble Consent V1 adapter", () => {
  it("does not restore or write optional settings on a first visit", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    persistViewerSettings(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 });
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(storage.data["il-consent-v1"]).toBeUndefined();
    expect(storage.reads).not.toContain(LEGACY_PERSISTED_SETTINGS_STORAGE_KEY);
    expect(storage.reads).not.toContain(VIEWER_SETTINGS_STORAGE_KEY);
  });

  it("keeps session changes in memory under refusal and writes no optional settings", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    refuseViewerSettingsPersistence(runtime);
    persistViewerSettings(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250, sizeScale: 1.8 });
    expect(runtime.consent.isAllowed("preferences")).toBe(false);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("saves and restores viewer settings after an explicit grant", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    const chosen = { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250, sizeScale: 1.4 };
    acceptViewerSettingsPersistence(runtime, chosen, true);
    expect(runtime.consent.isAllowed("preferences")).toBe(true);
    expect(JSON.parse(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).value).toEqual(chosen);

    const reloaded = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(chosen);
  });

  it("clears owned settings on revoke and does not restore them on reload", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    acceptViewerSettingsPersistence(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }, true);
    refuseViewerSettingsPersistence(runtime);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    const reloaded = createLocalBubbleConsentRuntime(storage, null);
    expect(reloaded.consent.isAllowed("preferences")).toBe(false);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("honors a revoke written by another tab after revalidate", () => {
    const storage = makeMemoryStorage();
    const first = createLocalBubbleConsentRuntime(storage, null);
    acceptViewerSettingsPersistence(first, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }, true);
    const second = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(second).radiusPc).toBe(250);

    refuseViewerSettingsPersistence(first);
    second.consent.revalidate();
    expect(second.consent.isAllowed("preferences")).toBe(false);
    expect(loadAuthorizedPersistedSettings(second)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("expires a stored grant after the Consent V1 TTL", () => {
    let now = new Date("2026-12-25T12:00:00.000Z");
    const clock = { now: () => now };
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null, clock);
    acceptViewerSettingsPersistence(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }, true);
    now = new Date("2027-06-24T12:00:00.000Z");
    runtime.consent.revalidate();
    expect(runtime.consent.getDecision().status).toBe("undecided");
    expect(runtime.consent.getDecision().reason).toBe("expired");
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
  });

  it("falls back to defaults for an invalid owned settings envelope", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    acceptViewerSettingsPersistence(runtime, DEFAULT_PERSISTED_SETTINGS, true);
    storage.setItem(VIEWER_SETTINGS_STORAGE_KEY, "{not-json");
    const reloaded = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("does not invent persistence when storage is blocked", () => {
    const runtime = createLocalBubbleConsentRuntime(null, null);
    acceptViewerSettingsPersistence(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }, true);
    expect(runtime.consent.getDecision().persistence).toBe("memory");
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    persistViewerSettings(runtime, { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 });
    const reloaded = createLocalBubbleConsentRuntime(null, null);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("does not treat a legacy accepted flag as a new grant or read the old blob first", () => {
    const legacySettings = { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 };
    const storage = makeMemoryStorage({
      [LEGACY_CONSENT_STORAGE_KEY]: "accepted",
      [LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]: JSON.stringify(legacySettings),
    });
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    expect(shouldShowLocalBubbleConsentBanner(runtime.consent, storage)).toBe(true);
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(storage.reads).not.toContain(LEGACY_PERSISTED_SETTINGS_STORAGE_KEY);

    const migrated = acceptViewerSettingsPersistence(runtime, DEFAULT_PERSISTED_SETTINGS, false);
    expect(migrated.settings.radiusPc).toBe(250);
    expect(migrated.write.persisted).toBe(true);
    expect(storage.data[LEGACY_CONSENT_STORAGE_KEY]).toBeUndefined();
    expect(storage.data[LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(loadAuthorizedPersistedSettings(runtime).radiusPc).toBe(250);
  });

  it("lets current session state win over a legacy blob after grant", () => {
    const storage = makeMemoryStorage({
      [LEGACY_CONSENT_STORAGE_KEY]: "accepted",
      [LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]: JSON.stringify({ ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }),
    });
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    const session = { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 100, sizeScale: 2 };
    const next = acceptViewerSettingsPersistence(runtime, session, true);
    expect(next.settings).toEqual(session);
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(session);
  });

  it("keeps a legacy decline denied until a new explicit choice", () => {
    const storage = makeMemoryStorage({
      [LEGACY_CONSENT_STORAGE_KEY]: "declined",
      [LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]: JSON.stringify({ ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 }),
    });
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    expect(shouldShowLocalBubbleConsentBanner(runtime.consent, storage)).toBe(false);
    expect(runtime.consent.isAllowed("preferences")).toBe(false);
    expect(loadAuthorizedPersistedSettings(runtime)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(storage.reads).not.toContain(LEGACY_PERSISTED_SETTINGS_STORAGE_KEY);

    refuseViewerSettingsPersistence(runtime);
    expect(storage.data[LEGACY_CONSENT_STORAGE_KEY]).toBeUndefined();
    expect(storage.data[LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]).toBeUndefined();
  });

  it("does not enable analytics, media, ads, or observer-location memory", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    acceptViewerSettingsPersistence(runtime, DEFAULT_PERSISTED_SETTINGS, true);
    expect(runtime.consent.isAllowed("preferences")).toBe(true);
    expect(runtime.consent.isAllowed("analytics")).toBe(false);
    expect(runtime.consent.isAllowed("media")).toBe(false);
    expect(runtime.consent.isAllowed("ads")).toBe(false);
    expect(runtime.consent.isAllowed("rememberObserverLocation")).toBe(false);
  });

  it("keeps live viewer settings when persistence is withdrawn", () => {
    const storage = makeMemoryStorage();
    const runtime = createLocalBubbleConsentRuntime(storage, null);
    const live = {
      ...DEFAULT_PERSISTED_SETTINGS,
      starRenderStyle: "MODEL" as const,
      radiusPc: 250,
      sizeScale: 1.7,
      bloomTuning: { strength: 1.4, radius: 0.5, threshold: 0.2 },
      realworldStarTuning: { ...DEFAULT_REALWORLD_STAR_TUNING, intensity: 2.1 },
    };
    acceptViewerSettingsPersistence(runtime, live, true);
    const kept = withdrawViewerSettingsKeepingLiveState(runtime, live);
    expect(kept).toEqual(live);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(runtime.consent.isAllowed("preferences")).toBe(false);
    expect(persistViewerSettings(runtime, live).persisted).toBe(false);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();

    const reloaded = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(mainSource).toContain("withdrawViewerSettingsKeepingLiveState(consentRuntime, currentPersistedSettings())");
    expect(mainSource).not.toContain("applyPersistedSettingsToLiveState(DEFAULT_PERSISTED_SETTINGS)");
    expect(mainSource).toContain("function handleConsentRevoke(): void {\n  withdrawViewerSettingsPersistence();\n}");
  });

  it("does not claim settings are remembered when the settings write fails, then recovers", () => {
    const storage = makeMemoryStorage();
    const originalSetItem = storage.setItem.bind(storage);
    let failSettingsWrites = true;
    storage.setItem = (key: string, value: string) => {
      if (failSettingsWrites && key === VIEWER_SETTINGS_STORAGE_KEY) {
        throw new DOMException("simulated quota failure", "QuotaExceededError");
      }
      originalSetItem(key, value);
    };

    const runtime = createLocalBubbleConsentRuntime(storage, null);
    const live = { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250 };
    let settingsWritePersisted = false;
    runtime.consent.subscribe(() => {
      settingsWritePersisted = retainSettingsWritePersisted(
        settingsWritePersisted,
        runtime.consent.isAllowed("preferences"),
      );
    });
    const accepted = acceptViewerSettingsPersistence(runtime, live, true);
    settingsWritePersisted = accepted.write.persisted;
    expect(runtime.consent.getDecision().persistence).toBe("storage");
    expect(accepted.write.persisted).toBe(false);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(viewerSettingsStatusText(runtime, settingsWritePersisted)).toBe(
      "Viewer settings work in this visit, but this browser is not saving them.",
    );
    expect(live.radiusPc).toBe(250);

    runtime.consent.revalidate();
    expect(settingsWritePersisted).toBe(false);
    expect(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).toBeUndefined();
    expect(viewerSettingsStatusText(runtime, settingsWritePersisted)).toBe(
      "Viewer settings work in this visit, but this browser is not saving them.",
    );
    expect(mainSource).toContain("settingsWritePersisted = retainSettingsWritePersisted(settingsWritePersisted, allowed);");
    expect(mainSource).toContain("let settingsWritePersisted = hasPersistedViewerSettings(consentRuntime);");
    expect(mainSource).not.toMatch(/else if \(allowed\) \{\s*settingsWritePersisted = hasPersistedViewerSettings/);

    const reloaded = createLocalBubbleConsentRuntime(storage, null);
    expect(loadAuthorizedPersistedSettings(reloaded)).toEqual(DEFAULT_PERSISTED_SETTINGS);

    failSettingsWrites = false;
    const recovered = persistViewerSettings(runtime, live);
    settingsWritePersisted = recovered.persisted;
    expect(recovered.persisted).toBe(true);
    expect(JSON.parse(storage.data[VIEWER_SETTINGS_STORAGE_KEY]).value.radiusPc).toBe(250);
    expect(viewerSettingsStatusText(runtime, settingsWritePersisted)).toBe(
      "Viewer settings are remembered in this browser.",
    );

    runtime.consent.revalidate();
    expect(settingsWritePersisted).toBe(true);
    expect(viewerSettingsStatusText(runtime, settingsWritePersisted)).toBe(
      "Viewer settings are remembered in this browser.",
    );
  });
});
