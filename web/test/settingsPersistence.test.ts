import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERSISTED_SETTINGS,
  LEGACY_CONSENT_STORAGE_KEY,
  LEGACY_PERSISTED_SETTINGS_STORAGE_KEY,
  parsePersistedSettings,
  readLegacyConsentDecision,
  readLegacyPersistedSettings,
} from "../src/ui/settingsPersistence";
import { DEFAULT_MARKER_OPACITY_TUNING } from "../src/scene/objects";
import { DEFAULT_REALWORLD_STAR_TUNING } from "../src/scene/realworldStars";
import { DEFAULT_BLOOM_TUNING } from "../src/ui/controls";

function makeFakeStorage(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null;
  data: Record<string, string>;
} {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
  };
}

describe("DEFAULT_PERSISTED_SETTINGS", () => {
  it("matches every field's own pre-#19 hardcoded default", () => {
    expect(DEFAULT_PERSISTED_SETTINGS).toEqual({
      starRenderStyle: "VISUAL",
      radiusPc: 800,
      sizeScale: 1,
      modelMarkerOpacityTuning: DEFAULT_MARKER_OPACITY_TUNING,
      bloomTuning: DEFAULT_BLOOM_TUNING,
      realworldStarTuning: DEFAULT_REALWORLD_STAR_TUNING,
    });
  });
});

describe("parsePersistedSettings", () => {
  it("returns all defaults for an empty object", () => {
    expect(parsePersistedSettings({})).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("returns all defaults for null/undefined/a non-object", () => {
    expect(parsePersistedSettings(null)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(parsePersistedSettings(undefined)).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(parsePersistedSettings("not an object")).toEqual(DEFAULT_PERSISTED_SETTINGS);
    expect(parsePersistedSettings(42)).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });

  it("round-trips a fully-populated, valid blob unchanged", () => {
    const settings = {
      starRenderStyle: "VISUAL",
      radiusPc: 250,
      sizeScale: 2.1,
      modelMarkerOpacityTuning: { opaqueMarkerOpacity: 0.5, extendedStructureOpacity: 0.2 },
      bloomTuning: { strength: 2, radius: 0.6, threshold: 0.1 },
      realworldStarTuning: { ...DEFAULT_REALWORLD_STAR_TUNING, normalBoost: 4.5, intensity: 2.2 },
    };
    expect(parsePersistedSettings(settings)).toEqual(settings);
  });

  it("falls back to the default starRenderStyle for a corrupt/stale value, independent of every other field", () => {
    const result = parsePersistedSettings({ starRenderStyle: "not-a-real-style", radiusPc: 250 });
    expect(result.starRenderStyle).toBe(DEFAULT_PERSISTED_SETTINGS.starRenderStyle);
    expect(result.radiusPc).toBe(250);
  });

  it("falls back to the default radiusPc for a value outside RADIUS_PRESETS_PC", () => {
    expect(parsePersistedSettings({ radiusPc: 12345 }).radiusPc).toBe(DEFAULT_PERSISTED_SETTINGS.radiusPc);
    expect(parsePersistedSettings({ radiusPc: "800" }).radiusPc).toBe(DEFAULT_PERSISTED_SETTINGS.radiusPc);
  });

  it("falls back to the default sizeScale for a non-finite-number value", () => {
    expect(parsePersistedSettings({ sizeScale: "2" }).sizeScale).toBe(DEFAULT_PERSISTED_SETTINGS.sizeScale);
    expect(parsePersistedSettings({ sizeScale: Number.NaN }).sizeScale).toBe(DEFAULT_PERSISTED_SETTINGS.sizeScale);
    expect(parsePersistedSettings({ sizeScale: null }).sizeScale).toBe(DEFAULT_PERSISTED_SETTINGS.sizeScale);
  });

  it("falls back per-field within a nested tuning object rather than discarding the whole object", () => {
    const result = parsePersistedSettings({
      modelMarkerOpacityTuning: { opaqueMarkerOpacity: 0.4, extendedStructureOpacity: "garbage" },
    });
    expect(result.modelMarkerOpacityTuning).toEqual({
      opaqueMarkerOpacity: 0.4,
      extendedStructureOpacity: DEFAULT_MARKER_OPACITY_TUNING.extendedStructureOpacity,
    });
  });

  it("falls back to every default field for a missing/non-object nested tuning value", () => {
    expect(parsePersistedSettings({ bloomTuning: "not an object" }).bloomTuning).toEqual(DEFAULT_BLOOM_TUNING);
    expect(parsePersistedSettings({}).realworldStarTuning).toEqual(DEFAULT_REALWORLD_STAR_TUNING);
  });

  it("ignores unrecognized extra fields (a hypothetical future/older build's differently-shaped blob)", () => {
    expect(parsePersistedSettings({ someFutureField: true })).toEqual(DEFAULT_PERSISTED_SETTINGS);
  });
});

describe("legacy consent helpers", () => {
  it("reads only the legacy consent key and never throws", () => {
    expect(readLegacyConsentDecision(null)).toBe("undecided");
    expect(readLegacyConsentDecision(makeFakeStorage())).toBe("undecided");
    expect(readLegacyConsentDecision(makeFakeStorage({ [LEGACY_CONSENT_STORAGE_KEY]: "accepted" }))).toBe("accepted");
    expect(readLegacyConsentDecision(makeFakeStorage({ [LEGACY_CONSENT_STORAGE_KEY]: "declined" }))).toBe("declined");
    expect(readLegacyConsentDecision(makeFakeStorage({ [LEGACY_CONSENT_STORAGE_KEY]: "garbage" }))).toBe("undecided");
  });

  it("parses a legacy settings blob only when asked after an explicit grant", () => {
    const settings = { ...DEFAULT_PERSISTED_SETTINGS, radiusPc: 250, sizeScale: 1.5 };
    const storage = makeFakeStorage({
      [LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]: JSON.stringify(settings),
    });
    expect(readLegacyPersistedSettings(storage)).toEqual(settings);
    expect(readLegacyPersistedSettings(makeFakeStorage({ [LEGACY_PERSISTED_SETTINGS_STORAGE_KEY]: "{not json" }))).toBeNull();
    expect(readLegacyPersistedSettings(null)).toBeNull();
  });
});
