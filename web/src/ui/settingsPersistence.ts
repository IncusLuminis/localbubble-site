import {
  DEFAULT_STAR_RENDER_STYLE,
  parseStarRenderStyle,
  type StarRenderStyle,
} from "../scene/starRenderStyle";
import { DEFAULT_RADIUS_PC, RADIUS_PRESETS_PC } from "../scene/radiusFilter";
import { DEFAULT_MARKER_OPACITY_TUNING, type MarkerOpacityTuning } from "../scene/objects";
import { DEFAULT_REALWORLD_STAR_TUNING, type RealworldStarTuning } from "../scene/realworldStars";
import { DEFAULT_BLOOM_TUNING, type BloomTuning } from "./controls";

/**
 * Viewer-settings schema for the Local Bubble explorer. Consent V1 now owns
 * whether those settings may be restored or written. This module keeps the
 * typed parser/defaults and the legacy key names used only for a post-grant
 * migration or an explicit refusal cleanup.
 */

export interface PersistedSettings {
  starRenderStyle: StarRenderStyle;
  radiusPc: number;
  sizeScale: number;
  modelMarkerOpacityTuning: MarkerOpacityTuning;
  bloomTuning: BloomTuning;
  realworldStarTuning: RealworldStarTuning;
}

export const DEFAULT_PERSISTED_SETTINGS: PersistedSettings = {
  starRenderStyle: DEFAULT_STAR_RENDER_STYLE,
  radiusPc: DEFAULT_RADIUS_PC,
  sizeScale: 1,
  modelMarkerOpacityTuning: { ...DEFAULT_MARKER_OPACITY_TUNING },
  bloomTuning: { ...DEFAULT_BLOOM_TUNING },
  realworldStarTuning: { ...DEFAULT_REALWORLD_STAR_TUNING },
};

export const LEGACY_PERSISTED_SETTINGS_STORAGE_KEY = "lb-persisted-settings";
export const LEGACY_CONSENT_STORAGE_KEY = "lb-cookie-consent";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function numericObjectOr<T extends object>(raw: unknown, defaults: T): T {
  const result: Record<string, number> = { ...(defaults as unknown as Record<string, number>) };
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(defaults)) {
      const value = (raw as Record<string, unknown>)[key];
      if (isFiniteNumber(value)) {
        result[key] = value;
      }
    }
  }
  return result as unknown as T;
}

export function parsePersistedSettings(raw: unknown): PersistedSettings {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    starRenderStyle: parseStarRenderStyle(typeof value.starRenderStyle === "string" ? value.starRenderStyle : null),
    radiusPc:
      isFiniteNumber(value.radiusPc) && (RADIUS_PRESETS_PC as readonly number[]).includes(value.radiusPc)
        ? value.radiusPc
        : DEFAULT_PERSISTED_SETTINGS.radiusPc,
    sizeScale: isFiniteNumber(value.sizeScale) ? value.sizeScale : DEFAULT_PERSISTED_SETTINGS.sizeScale,
    modelMarkerOpacityTuning: numericObjectOr(value.modelMarkerOpacityTuning, DEFAULT_MARKER_OPACITY_TUNING),
    bloomTuning: numericObjectOr(value.bloomTuning, DEFAULT_BLOOM_TUNING),
    realworldStarTuning: numericObjectOr(value.realworldStarTuning, DEFAULT_REALWORLD_STAR_TUNING),
  };
}

export type LegacyConsentDecision = "accepted" | "declined" | "undecided";

export function readLegacyConsentDecision(storage: Pick<Storage, "getItem"> | null): LegacyConsentDecision {
  if (!storage) {
    return "undecided";
  }
  try {
    const value = storage.getItem(LEGACY_CONSENT_STORAGE_KEY);
    return value === "accepted" || value === "declined" ? value : "undecided";
  } catch {
    return "undecided";
  }
}

/** Reads the legacy settings blob only after an explicit Consent V1 grant. */
export function readLegacyPersistedSettings(storage: Pick<Storage, "getItem"> | null): PersistedSettings | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(LEGACY_PERSISTED_SETTINGS_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    return parsePersistedSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}
