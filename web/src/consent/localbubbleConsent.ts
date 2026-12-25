import localbubbleManifest from "../../public/consent/vendor/localbubble.json";
import {
  DEFAULT_PERSISTED_SETTINGS,
  LEGACY_CONSENT_STORAGE_KEY,
  LEGACY_PERSISTED_SETTINGS_STORAGE_KEY,
  parsePersistedSettings,
  readLegacyConsentDecision,
  readLegacyPersistedSettings,
  type PersistedSettings,
} from "../ui/settingsPersistence";

export const VIEWER_SETTINGS_STORAGE_KEY = "lb-viewer-settings";

export interface ConsentChoices {
  preferences: boolean;
  rememberObserverLocation: boolean;
  analytics: boolean;
  media: boolean;
  ads: boolean;
}

export interface ConsentDecisionSnapshot {
  status: "undecided" | "decided";
  reason: string;
  persistence: "storage" | "memory" | "none";
  policyVersion: string;
  decidedAt: string | null;
  expiresAt: string | null;
  choices: ConsentChoices;
}

export interface ConsentManager {
  getDecision(): ConsentDecisionSnapshot;
  isAllowed(purpose: string): boolean;
  commit(action: "acceptAvailable" | "rejectAll" | "saveChoices", choices?: Partial<ConsentChoices>): ConsentDecisionSnapshot;
  subscribe(listener: (decision: ConsentDecisionSnapshot) => void): () => void;
  revalidate(): ConsentDecisionSnapshot;
}

export interface PreferencesStore {
  get(key: string): unknown;
  set(key: string, value: unknown): { persisted: boolean; memory: boolean };
  remove(key: string): void;
  clearPurpose(purpose: string): void;
}

interface ILConsentApi {
  createConsentManager(options: {
    manifest: typeof localbubbleManifest;
    storage: Storage | null;
    clock: { now: () => Date };
    eventTarget: Window | null;
  }): ConsentManager;
  createPreferencesStore(options: {
    consent: ConsentManager;
    storage: Storage | null;
    definitions: Array<{
      key: string;
      purpose: string;
      schemaVersion: number;
      validate: (value: unknown) => boolean;
    }>;
  }): PreferencesStore;
}

export interface LocalBubbleConsentRuntime {
  consent: ConsentManager;
  store: PreferencesStore;
  storage: Storage | null;
}

export interface SettingsWriteResult {
  persisted: boolean;
  memory: boolean;
}

export interface AcceptViewerSettingsResult {
  settings: PersistedSettings;
  write: SettingsWriteResult;
}

export function resolveBrowserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getILConsent(): ILConsentApi {
  const api = (globalThis as typeof globalThis & { ILConsent?: ILConsentApi }).ILConsent;
  if (!api || typeof api.createConsentManager !== "function" || typeof api.createPreferencesStore !== "function") {
    throw new Error("missing-consent-vendor");
  }
  return api;
}

function isSettingsObject(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createLocalBubbleConsentRuntime(
  storage: Storage | null,
  eventTarget: Window | null = typeof window === "undefined" ? null : window,
  clock: { now: () => Date } = { now: () => new Date() },
): LocalBubbleConsentRuntime {
  const api = getILConsent();
  const consent = api.createConsentManager({
    manifest: localbubbleManifest,
    storage,
    clock,
    eventTarget,
  });
  const store = api.createPreferencesStore({
    consent,
    storage,
    definitions: [
      {
        key: VIEWER_SETTINGS_STORAGE_KEY,
        purpose: "preferences",
        schemaVersion: 1,
        validate: isSettingsObject,
      },
    ],
  });
  return { consent, store, storage };
}

export function canRestorePersistedSettings(consent: ConsentManager): boolean {
  const decision = consent.getDecision();
  return decision.status === "decided" && decision.choices.preferences === true && decision.persistence === "storage";
}

export function shouldShowLocalBubbleConsentBanner(
  consent: ConsentManager,
  storage: Pick<Storage, "getItem"> | null,
): boolean {
  if (consent.getDecision().status === "decided") {
    return false;
  }
  return readLegacyConsentDecision(storage) !== "declined";
}

export function loadAuthorizedPersistedSettings(runtime: LocalBubbleConsentRuntime): PersistedSettings {
  if (!canRestorePersistedSettings(runtime.consent)) {
    return DEFAULT_PERSISTED_SETTINGS;
  }
  const stored = runtime.store.get(VIEWER_SETTINGS_STORAGE_KEY);
  return stored === undefined ? DEFAULT_PERSISTED_SETTINGS : parsePersistedSettings(stored);
}

export function persistViewerSettings(
  runtime: LocalBubbleConsentRuntime,
  settings: PersistedSettings,
): SettingsWriteResult {
  if (!runtime.consent.isAllowed("preferences")) {
    return { persisted: false, memory: false };
  }
  return runtime.store.set(VIEWER_SETTINGS_STORAGE_KEY, settings);
}

export function hasPersistedViewerSettings(runtime: LocalBubbleConsentRuntime): boolean {
  if (!canRestorePersistedSettings(runtime.consent)) {
    return false;
  }
  return runtime.store.get(VIEWER_SETTINGS_STORAGE_KEY) !== undefined;
}

/** Keep the last actual write outcome while a grant remains valid. */
export function retainSettingsWritePersisted(previousWritePersisted: boolean, preferencesAllowed: boolean): boolean {
  return preferencesAllowed ? previousWritePersisted : false;
}

export function viewerSettingsStatusText(
  runtime: LocalBubbleConsentRuntime,
  writePersisted: boolean,
): string {
  const decision = runtime.consent.getDecision();
  if (decision.status === "decided" && decision.choices.preferences) {
    return writePersisted && decision.persistence === "storage"
      ? "Viewer settings are remembered in this browser."
      : "Viewer settings work in this visit, but this browser is not saving them.";
  }
  if (decision.status === "decided" || !shouldShowLocalBubbleConsentBanner(runtime.consent, runtime.storage)) {
    return "Viewer settings are not remembered between visits.";
  }
  return "Choose whether this browser should remember viewer settings.";
}

/** Withdraws persistence only. The caller keeps the current live viewer settings. */
export function withdrawViewerSettingsKeepingLiveState(
  runtime: LocalBubbleConsentRuntime,
  liveSettings: PersistedSettings,
): PersistedSettings {
  refuseViewerSettingsPersistence(runtime);
  return liveSettings;
}

export function clearLegacyConsentStorage(storage: Storage | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(LEGACY_CONSENT_STORAGE_KEY);
    storage.removeItem(LEGACY_PERSISTED_SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage failures; live viewer state remains usable.
  }
}

export function migrateLegacySettingsIfNeeded(
  runtime: LocalBubbleConsentRuntime,
  currentSettings: PersistedSettings,
  sessionChanged: boolean,
): PersistedSettings {
  if (sessionChanged) {
    return currentSettings;
  }
  if (readLegacyConsentDecision(runtime.storage) !== "accepted") {
    return currentSettings;
  }
  const legacy = readLegacyPersistedSettings(runtime.storage);
  return legacy ?? currentSettings;
}

export function acceptViewerSettingsPersistence(
  runtime: LocalBubbleConsentRuntime,
  currentSettings: PersistedSettings,
  sessionChanged: boolean,
): AcceptViewerSettingsResult {
  runtime.consent.commit("acceptAvailable");
  const settings = migrateLegacySettingsIfNeeded(runtime, currentSettings, sessionChanged);
  const write = persistViewerSettings(runtime, settings);
  clearLegacyConsentStorage(runtime.storage);
  return { settings, write };
}

export function refuseViewerSettingsPersistence(runtime: LocalBubbleConsentRuntime): void {
  runtime.consent.commit("rejectAll");
  runtime.store.clearPurpose("preferences");
  clearLegacyConsentStorage(runtime.storage);
}
