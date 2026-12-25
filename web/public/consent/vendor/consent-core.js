/**
 * Consent V1 shared decision core.
 * Classic browser global: ILConsent
 * CommonJS: require('./consent-core.js')
 *
 * No network, no visitor identifiers, deny by default.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.ILConsent = Object.assign(root.ILConsent || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'il-consent-v1';
  var SCHEMA_VERSION = 1;
  var TTL_MS = 180 * 24 * 60 * 60 * 1000;
  var PURPOSES = [
    'preferences',
    'rememberObserverLocation',
    'analytics',
    'media',
    'ads'
  ];
  var ACTIONS = {
    acceptAvailable: true,
    rejectAll: true,
    saveChoices: true
  };

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function defaultChoices() {
    return {
      preferences: false,
      rememberObserverLocation: false,
      analytics: false,
      media: false,
      ads: false
    };
  }

  function isoUtc(date) {
    return new Date(date.getTime()).toISOString();
  }

  function parseUtc(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
      return null;
    }
    var ms = Date.parse(value);
    if (!isFinite(ms)) {
      return null;
    }
    var date = new Date(ms);
    if (isoUtc(date) !== value) {
      return null;
    }
    return date;
  }

  function nowDate(clock) {
    var value = clock && typeof clock.now === 'function' ? clock.now() : new Date();
    var date = value instanceof Date ? value : new Date(value);
    if (!isFinite(date.getTime())) {
      throw new Error('invalid-clock');
    }
    return date;
  }

  function normalizeManifest(manifest) {
    if (!isObject(manifest)) {
      throw new Error('invalid-manifest');
    }
    if (typeof manifest.siteId !== 'string' || !manifest.siteId) {
      throw new Error('invalid-manifest-site');
    }
    if (typeof manifest.policyVersion !== 'string' || !manifest.policyVersion) {
      throw new Error('invalid-manifest-policy');
    }
    var available = defaultChoices();
    var sourceAvailable = isObject(manifest.availablePurposes) ? manifest.availablePurposes : {};
    PURPOSES.forEach(function (purpose) {
      available[purpose] = sourceAvailable[purpose] === true;
    });
    available.analytics = false;
    available.ads = false;

    var providers = {};
    var sourceProviders = isObject(manifest.providers) ? manifest.providers : {};
    PURPOSES.forEach(function (purpose) {
      var list = sourceProviders[purpose];
      providers[purpose] = Array.isArray(list)
        ? list.filter(function (item) { return typeof item === 'string' && item; })
        : [];
    });

    return {
      siteId: manifest.siteId,
      policyVersion: manifest.policyVersion,
      availablePurposes: available,
      providers: providers
    };
  }

  function normalizeChoices(input, manifest) {
    var choices = defaultChoices();
    var source = isObject(input) ? input : {};
    PURPOSES.forEach(function (purpose) {
      choices[purpose] = source[purpose] === true && manifest.availablePurposes[purpose] === true;
    });
    return choices;
  }

  function exactChoiceKeys(choices) {
    if (!isObject(choices)) {
      return false;
    }
    var keys = Object.keys(choices);
    if (keys.length !== PURPOSES.length) {
      return false;
    }
    return PURPOSES.every(function (purpose) {
      return Object.prototype.hasOwnProperty.call(choices, purpose) && typeof choices[purpose] === 'boolean';
    });
  }

  function snapshot(fields) {
    return {
      status: fields.status,
      reason: fields.reason,
      persistence: fields.persistence,
      schemaVersion: SCHEMA_VERSION,
      policyVersion: fields.policyVersion,
      decidedAt: fields.decidedAt || null,
      expiresAt: fields.expiresAt || null,
      choices: clone(fields.choices || defaultChoices()),
      generation: fields.generation
    };
  }

  function undecided(manifest, generation, reason, persistence) {
    return snapshot({
      status: 'undecided',
      reason: reason || 'missing',
      persistence: persistence || 'none',
      policyVersion: manifest.policyVersion,
      choices: defaultChoices(),
      generation: generation
    });
  }

  function decidedSnapshot(record, generation, reason, persistence) {
    return snapshot({
      status: 'decided',
      reason: reason,
      persistence: persistence,
      policyVersion: record.policyVersion,
      decidedAt: record.decidedAt,
      expiresAt: record.expiresAt,
      choices: record.choices,
      generation: generation
    });
  }

  function validateRecord(raw, manifest, now) {
    if (raw == null || raw === '') {
      return { ok: false, reason: 'missing' };
    }
    var parsed = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return { ok: false, reason: 'malformed' };
      }
    }
    if (!isObject(parsed)) {
      return { ok: false, reason: 'malformed' };
    }
    var keys = Object.keys(parsed).sort().join(',');
    if (keys !== 'choices,decidedAt,expiresAt,policyVersion,schemaVersion') {
      return { ok: false, reason: 'malformed' };
    }
    if (parsed.schemaVersion !== SCHEMA_VERSION) {
      return { ok: false, reason: 'schema' };
    }
    if (parsed.policyVersion !== manifest.policyVersion) {
      return { ok: false, reason: 'policy' };
    }
    if (!exactChoiceKeys(parsed.choices)) {
      return { ok: false, reason: 'malformed' };
    }
    var decidedAt = parseUtc(parsed.decidedAt);
    var expiresAt = parseUtc(parsed.expiresAt);
    if (!decidedAt || !expiresAt) {
      return { ok: false, reason: 'malformed' };
    }
    if (expiresAt.getTime() !== decidedAt.getTime() + TTL_MS) {
      return { ok: false, reason: 'malformed' };
    }
    if (now.getTime() < decidedAt.getTime()) {
      return { ok: false, reason: 'clock' };
    }
    if (now.getTime() >= expiresAt.getTime()) {
      return { ok: false, reason: 'expired' };
    }
    return {
      ok: true,
      record: {
        schemaVersion: SCHEMA_VERSION,
        policyVersion: parsed.policyVersion,
        decidedAt: parsed.decidedAt,
        expiresAt: parsed.expiresAt,
        choices: normalizeChoices(parsed.choices, manifest)
      }
    };
  }

  function recordsEqual(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  function createConsentManager(options) {
    var opts = options || {};
    var manifest = normalizeManifest(opts.manifest);
    var storage = opts.storage;
    var clock = opts.clock || { now: function () { return new Date(); } };
    var timers = opts.timers || {
      setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
      clearTimeout: function (id) { clearTimeout(id); }
    };
    var eventTarget = opts.eventTarget || null;
    var onListenerError = typeof opts.onListenerError === 'function' ? opts.onListenerError : null;
    var listeners = [];
    var memoryRecord = null;
    var staleRaw = null;
    var staleUnknown = false;
    var lastKnownRaw = null;
    var generation = 0;
    var disposed = false;
    var expiryTimer = null;
    var current = undecided(manifest, generation, 'missing', 'none');

    function reportListenerError(err) {
      if (onListenerError) {
        try {
          onListenerError(err);
        } catch (ignored) {}
        return;
      }
      if (typeof console !== 'undefined' && typeof console.error === 'function') {
        console.error(err);
      }
    }

    function emit() {
      listeners.slice().forEach(function (listener) {
        try {
          listener(snapshot(current));
        } catch (err) {
          reportListenerError(err);
        }
      });
    }

    function clearExpiryTimer() {
      if (expiryTimer != null) {
        timers.clearTimeout(expiryTimer);
        expiryTimer = null;
      }
    }

    function scheduleExpiry() {
      clearExpiryTimer();
      if (disposed || current.status !== 'decided' || !current.expiresAt) {
        return;
      }
      var now;
      try {
        now = nowDate(clock);
      } catch (err) {
        return;
      }
      var delay = Date.parse(current.expiresAt) - now.getTime();
      if (!isFinite(delay)) {
        return;
      }
      if (delay < 0) {
        delay = 0;
      }
      if (delay > 2147483647) {
        delay = 2147483647;
      }
      expiryTimer = timers.setTimeout(function () {
        expiryTimer = null;
        ensureFresh(true);
        scheduleExpiry();
      }, delay);
      if (expiryTimer && typeof expiryTimer.unref === 'function') {
        expiryTimer.unref();
      }
    }

    function applyDecision(next, shouldEmit) {
      current = next;
      scheduleExpiry();
      if (shouldEmit !== false) {
        emit();
      }
      return snapshot(current);
    }

    function readRaw() {
      if (!storage || typeof storage.getItem !== 'function') {
        throw new Error('storage-unavailable');
      }
      var raw = storage.getItem(STORAGE_KEY);
      lastKnownRaw = raw;
      return raw;
    }

    function writeRecord(record) {
      if (!storage || typeof storage.setItem !== 'function') {
        throw new Error('storage-unavailable');
      }
      storage.setItem(STORAGE_KEY, JSON.stringify(record));
    }

    function removeOwnedRecord() {
      if (storage && typeof storage.removeItem === 'function') {
        try {
          storage.removeItem(STORAGE_KEY);
          return true;
        } catch (err) {
          return false;
        }
      }
      return false;
    }

    function currentStillFresh(now) {
      if (current.status !== 'decided') {
        return true;
      }
      var decidedAt = parseUtc(current.decidedAt);
      var expiresAt = parseUtc(current.expiresAt);
      if (!decidedAt || !expiresAt) {
        return false;
      }
      if (now.getTime() < decidedAt.getTime()) {
        return false;
      }
      return now.getTime() < expiresAt.getTime();
    }

    function ensureFresh(shouldEmit) {
      if (disposed) {
        return snapshot(current);
      }
      var now;
      try {
        now = nowDate(clock);
      } catch (err) {
        if (current.status === 'decided' || current.reason !== 'clock') {
          generation += 1;
          memoryRecord = null;
          staleRaw = null;
          staleUnknown = false;
          return applyDecision(undecided(manifest, generation, 'clock', 'none'), shouldEmit);
        }
        return snapshot(current);
      }
      if (!currentStillFresh(now)) {
        generation += 1;
        memoryRecord = null;
        staleRaw = null;
        staleUnknown = false;
        return applyDecision(undecided(manifest, generation, now.getTime() < Date.parse(current.decidedAt || 0) ? 'clock' : 'expired', 'none'), shouldEmit);
      }
      return snapshot(current);
    }

    function readDecision(shouldEmit) {
      generation += 1;
      var now;
      try {
        now = nowDate(clock);
      } catch (err) {
        memoryRecord = null;
        staleRaw = null;
        staleUnknown = false;
        return applyDecision(undecided(manifest, generation, 'clock', 'none'), shouldEmit);
      }

      var raw;
      var readFailed = false;
      try {
        raw = readRaw();
      } catch (err) {
        readFailed = true;
        raw = null;
      }

      if (memoryRecord) {
        var memoryCheck = validateRecord(memoryRecord, manifest, now);
        if (!memoryCheck.ok) {
          memoryRecord = null;
          staleRaw = null;
          staleUnknown = false;
        } else if (readFailed || raw == null || raw === '' || raw === staleRaw) {
          return applyDecision(decidedSnapshot(memoryCheck.record, generation, 'memory', 'memory'), shouldEmit);
        } else {
          var external = validateRecord(raw, manifest, now);
          if (!external.ok) {
            return applyDecision(decidedSnapshot(memoryCheck.record, generation, 'memory', 'memory'), shouldEmit);
          }
          if (recordsEqual(external.record, memoryCheck.record)) {
            memoryRecord = null;
            staleRaw = null;
            staleUnknown = false;
            return applyDecision(decidedSnapshot(external.record, generation, 'stored', 'storage'), shouldEmit);
          }
          var externalIsNewer = Date.parse(external.record.decidedAt) > Date.parse(memoryCheck.record.decidedAt);
          if (staleUnknown && !externalIsNewer) {
            return applyDecision(decidedSnapshot(memoryCheck.record, generation, 'memory', 'memory'), shouldEmit);
          }
          memoryRecord = null;
          staleRaw = null;
          staleUnknown = false;
          return applyDecision(decidedSnapshot(external.record, generation, 'stored', 'storage'), shouldEmit);
        }
      }

      if (readFailed) {
        return applyDecision(undecided(manifest, generation, 'storage-error', 'none'), shouldEmit);
      }

      var validated = validateRecord(raw, manifest, now);
      if (!validated.ok) {
        return applyDecision(undecided(manifest, generation, validated.reason, 'none'), shouldEmit);
      }

      return applyDecision(decidedSnapshot(validated.record, generation, 'stored', 'storage'), shouldEmit);
    }

    function onStorage(event) {
      if (disposed) {
        return;
      }
      if (event && event.key && event.key !== STORAGE_KEY) {
        return;
      }
      readDecision(true);
    }

    function onPageShow() {
      if (!disposed) {
        readDecision(true);
      }
    }

    function onVisibility() {
      if (disposed) {
        return;
      }
      if (!eventTarget || eventTarget.visibilityState === 'visible' || typeof eventTarget.visibilityState === 'undefined') {
        readDecision(true);
      }
    }

    if (eventTarget && typeof eventTarget.addEventListener === 'function') {
      eventTarget.addEventListener('storage', onStorage);
      eventTarget.addEventListener('pageshow', onPageShow);
      eventTarget.addEventListener('visibilitychange', onVisibility);
    }

    readDecision(false);

    return {
      getDecision: function () {
        ensureFresh(true);
        return snapshot(current);
      },
      getGeneration: function () {
        return generation;
      },
      isCurrentGeneration: function (value) {
        ensureFresh(true);
        return disposed !== true && value === generation;
      },
      isAllowed: function (purpose, provider) {
        ensureFresh(true);
        if (disposed) {
          return false;
        }
        if (PURPOSES.indexOf(purpose) === -1) {
          return false;
        }
        if (manifest.availablePurposes[purpose] !== true) {
          return false;
        }
        if (current.status !== 'decided' || current.choices[purpose] !== true) {
          return false;
        }
        if (provider == null || provider === '') {
          return true;
        }
        return manifest.providers[purpose].indexOf(provider) !== -1;
      },
      commit: function (action, choices) {
        if (disposed) {
          throw new Error('disposed');
        }
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
          throw new Error('invalid-action');
        }
        var now = nowDate(clock);
        var nextChoices = defaultChoices();
        if (action === 'acceptAvailable') {
          nextChoices = normalizeChoices(manifest.availablePurposes, manifest);
        } else if (action === 'saveChoices') {
          nextChoices = normalizeChoices(choices, manifest);
        }
        var record = {
          schemaVersion: SCHEMA_VERSION,
          policyVersion: manifest.policyVersion,
          decidedAt: isoUtc(now),
          expiresAt: isoUtc(new Date(now.getTime() + TTL_MS)),
          choices: nextChoices
        };
        var persistence = 'storage';
        var reason = 'stored';
        var previousRaw = lastKnownRaw;
        var previousReadFailed = false;
        try {
          previousRaw = readRaw();
        } catch (err) {
          previousReadFailed = true;
          previousRaw = lastKnownRaw;
        }
        try {
          writeRecord(record);
          memoryRecord = null;
          staleRaw = null;
          staleUnknown = false;
          lastKnownRaw = JSON.stringify(record);
        } catch (err) {
          memoryRecord = record;
          staleRaw = previousRaw;
          staleUnknown = previousReadFailed;
          persistence = 'memory';
          reason = 'memory';
          if (removeOwnedRecord()) {
            lastKnownRaw = null;
            staleRaw = null;
            staleUnknown = false;
          }
        }
        generation += 1;
        return applyDecision(decidedSnapshot(record, generation, reason, persistence), true);
      },
      subscribe: function (listener) {
        if (typeof listener !== 'function') {
          throw new Error('invalid-listener');
        }
        listeners.push(listener);
        return function () {
          listeners = listeners.filter(function (item) { return item !== listener; });
        };
      },
      revalidate: function () {
        if (disposed) {
          return snapshot(current);
        }
        return readDecision(true);
      },
      dispose: function () {
        if (disposed) {
          return;
        }
        disposed = true;
        generation += 1;
        memoryRecord = null;
        staleRaw = null;
        staleUnknown = false;
        lastKnownRaw = null;
        clearExpiryTimer();
        listeners = [];
        current = undecided(manifest, generation, 'disposed', 'none');
        if (eventTarget && typeof eventTarget.removeEventListener === 'function') {
          eventTarget.removeEventListener('storage', onStorage);
          eventTarget.removeEventListener('pageshow', onPageShow);
          eventTarget.removeEventListener('visibilitychange', onVisibility);
        }
      },
      getManifest: function () {
        return clone(manifest);
      }
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    TTL_MS: TTL_MS,
    PURPOSES: PURPOSES.slice(),
    defaultChoices: defaultChoices,
    normalizeManifest: normalizeManifest,
    validateRecord: validateRecord,
    createConsentManager: createConsentManager
  };
});
