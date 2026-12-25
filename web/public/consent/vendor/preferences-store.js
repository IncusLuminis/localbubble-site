/**
 * Consent-aware preferences store.
 * Optional keys are persisted only for a stored decision and a permitted purpose.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.ILConsent = Object.assign(root.ILConsent || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function decisionKey(decision) {
    return JSON.stringify({
      status: decision.status,
      reason: decision.reason,
      persistence: decision.persistence,
      decidedAt: decision.decidedAt,
      expiresAt: decision.expiresAt,
      choices: decision.choices
    });
  }

  function createPreferencesStore(options) {
    var opts = options || {};
    var consent = opts.consent;
    var storage = opts.storage;
    var definitions = Array.isArray(opts.definitions) ? opts.definitions.slice() : [];
    var memory = {};
    var pending = {};
    var accessLog = [];
    var unsubscribe = null;
    var disposed = false;
    var lastDecisionKey = null;

    if (!consent || typeof consent.isAllowed !== 'function' || typeof consent.getDecision !== 'function') {
      throw new Error('invalid-consent');
    }

    function definitionFor(key) {
      for (var i = 0; i < definitions.length; i += 1) {
        if (definitions[i].key === key) {
          return definitions[i];
        }
      }
      return null;
    }

    function log(op, key, allowed) {
      accessLog.push({ op: op, key: key, allowed: allowed === true });
    }

    function cancelPending(key) {
      if (pending[key]) {
        clearTimeout(pending[key].timer);
        delete pending[key];
      }
    }

    function cancelAllPending() {
      Object.keys(pending).forEach(cancelPending);
    }

    function currentDecision() {
      return consent.getDecision();
    }

    function purposeAllowed(definition) {
      return consent.isAllowed(definition.purpose) === true;
    }

    function canPersist(definition) {
      var decision = currentDecision();
      return decision.status === 'decided'
        && decision.persistence === 'storage'
        && purposeAllowed(definition);
    }

    function envelopeExpiry(decision) {
      return decision.expiresAt || null;
    }

    function readOwned(definition) {
      log('read', definition.key, true);
      if (!storage || typeof storage.getItem !== 'function') {
        return undefined;
      }
      var raw;
      try {
        raw = storage.getItem(definition.key);
      } catch (err) {
        return undefined;
      }
      if (raw == null) {
        return undefined;
      }
      var parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return undefined;
      }
      var decision = currentDecision();
      if (!isObject(parsed)
        || parsed.schemaVersion !== definition.schemaVersion
        || parsed.policyVersion !== decision.policyVersion
        || typeof parsed.expiresAt !== 'string') {
        return undefined;
      }
      if (decision.expiresAt && parsed.expiresAt !== decision.expiresAt) {
        return undefined;
      }
      if (decision.status !== 'decided' || parsed.expiresAt !== decision.expiresAt) {
        return undefined;
      }
      if (typeof definition.validate === 'function' && definition.validate(parsed.value) !== true) {
        return undefined;
      }
      return parsed.value;
    }

    function writeOwned(definition, value) {
      log('write', definition.key, true);
      if (!storage || typeof storage.setItem !== 'function') {
        return false;
      }
      var decision = currentDecision();
      try {
        storage.setItem(definition.key, JSON.stringify({
          schemaVersion: definition.schemaVersion,
          policyVersion: decision.policyVersion,
          expiresAt: envelopeExpiry(decision),
          value: value
        }));
        return true;
      } catch (err) {
        return false;
      }
    }

    function removeOwnedKey(definition) {
      log('remove', definition.key, canPersist(definition));
      if (storage && typeof storage.removeItem === 'function') {
        try {
          storage.removeItem(definition.key);
        } catch (err) {}
      }
    }

    function dropPersistedCache(definition) {
      cancelPending(definition.key);
      delete memory[definition.key];
      removeOwnedKey(definition);
    }

    function handleDecision(decision) {
      var nextKey = decisionKey(decision);
      if (nextKey === lastDecisionKey) {
        return;
      }
      var previous = lastDecisionKey ? JSON.parse(lastDecisionKey) : null;
      lastDecisionKey = nextKey;
      definitions.forEach(function (definition) {
        var wasAllowed = previous
          && previous.status === 'decided'
          && previous.choices
          && previous.choices[definition.purpose] === true
          && previous.persistence === 'storage';
        var nowAllowed = canPersist(definition);
        if (wasAllowed && !nowAllowed) {
          dropPersistedCache(definition);
        } else if (!nowAllowed) {
          cancelPending(definition.key);
        }
        if (decision.status !== 'decided' && (decision.reason === 'expired' || decision.reason === 'policy' || decision.reason === 'schema' || decision.reason === 'clock')) {
          removeOwnedKey(definition);
          delete memory[definition.key];
        }
      });
    }

    function cleanupInvalidOwnedKeys() {
      var decision = currentDecision();
      if (decision.status === 'decided') {
        return;
      }
      if (decision.reason === 'expired' || decision.reason === 'policy' || decision.reason === 'schema' || decision.reason === 'clock') {
        definitions.forEach(function (definition) {
          removeOwnedKey(definition);
        });
      }
    }

    cleanupInvalidOwnedKeys();
    lastDecisionKey = decisionKey(currentDecision());
    unsubscribe = consent.subscribe(handleDecision);

    return {
      get: function (key) {
        if (disposed) {
          return undefined;
        }
        var definition = definitionFor(key);
        if (!definition) {
          return undefined;
        }
        if (!canPersist(definition)) {
          log('read-blocked', key, false);
          return Object.prototype.hasOwnProperty.call(memory, key) ? clone(memory[key]) : undefined;
        }
        if (Object.prototype.hasOwnProperty.call(memory, key)) {
          return clone(memory[key]);
        }
        var stored = readOwned(definition);
        if (stored !== undefined) {
          memory[key] = stored;
        }
        return clone(stored);
      },
      set: function (key, value) {
        if (disposed) {
          throw new Error('disposed');
        }
        var definition = definitionFor(key);
        if (!definition) {
          throw new Error('unknown-key');
        }
        if (typeof definition.validate === 'function' && definition.validate(value) !== true) {
          throw new Error('invalid-value');
        }
        cancelPending(key);
        memory[key] = clone(value);
        if (!canPersist(definition)) {
          log('write-blocked', key, false);
          return { persisted: false, memory: true };
        }
        return { persisted: writeOwned(definition, value), memory: true };
      },
      setLater: function (key, value, delayMs) {
        if (disposed) {
          throw new Error('disposed');
        }
        var definition = definitionFor(key);
        if (!definition) {
          throw new Error('unknown-key');
        }
        if (typeof definition.validate === 'function' && definition.validate(value) !== true) {
          throw new Error('invalid-value');
        }
        var captured = clone(value);
        var generation = consent.getGeneration();
        cancelPending(key);
        if (!canPersist(definition)) {
          memory[key] = captured;
          log('write-blocked', key, false);
          return;
        }
        pending[key] = {
          timer: setTimeout(function () {
            delete pending[key];
            if (disposed || !consent.isCurrentGeneration(generation) || !canPersist(definition)) {
              log('write-blocked', key, false);
              return;
            }
            memory[key] = clone(captured);
            writeOwned(definition, captured);
          }, delayMs || 0)
        };
        if (pending[key].timer && typeof pending[key].timer.unref === 'function') {
          pending[key].timer.unref();
        }
      },
      remove: function (key) {
        var definition = definitionFor(key);
        if (!definition) {
          return;
        }
        cancelPending(definition.key);
        delete memory[definition.key];
        removeOwnedKey(definition);
      },
      clearPurpose: function (purpose) {
        definitions.forEach(function (definition) {
          if (definition.purpose === purpose) {
            cancelPending(definition.key);
            delete memory[definition.key];
            removeOwnedKey(definition);
          }
        });
      },
      getAccessLog: function () {
        return accessLog.slice();
      },
      dispose: function () {
        disposed = true;
        cancelAllPending();
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
      }
    };
  }

  function createMediaGate(options) {
    var consent = (options || {}).consent;
    var allowedItems = {};
    var lastDecisionKey = null;
    var unsubscribe = null;
    var disposed = false;
    if (!consent || typeof consent.getManifest !== 'function' || typeof consent.getDecision !== 'function') {
      throw new Error('invalid-consent');
    }

    function providerAllowed(provider) {
      var manifest = consent.getManifest();
      if (!manifest.availablePurposes || manifest.availablePurposes.media !== true) {
        return false;
      }
      if (typeof provider !== 'string' || !provider) {
        return false;
      }
      return (manifest.providers.media || []).indexOf(provider) !== -1;
    }

    function itemKey(itemId, provider) {
      return provider + ':' + itemId;
    }

    function authorityUsable(decision) {
      return disposed !== true && decision && decision.reason !== 'disposed';
    }

    function syncDecision(decision) {
      var next = decision || consent.getDecision();
      if (!authorityUsable(next)) {
        allowedItems = {};
        lastDecisionKey = decisionKey(next);
        return next;
      }
      var nextKey = decisionKey(next);
      if (nextKey === lastDecisionKey) {
        return next;
      }
      lastDecisionKey = nextKey;
      var expiredOrInvalid = next.status !== 'decided';
      var explicitDenial = next.status === 'decided' && next.choices.media !== true;
      if (expiredOrInvalid || explicitDenial) {
        allowedItems = {};
      }
      return next;
    }

    lastDecisionKey = decisionKey(consent.getDecision());
    unsubscribe = consent.subscribe(syncDecision);

    return {
      requestItem: function (itemId, provider) {
        if (typeof itemId !== 'string' || !itemId) {
          throw new Error('invalid-item');
        }
        var decision = syncDecision();
        if (!authorityUsable(decision) || !providerAllowed(provider)) {
          return { itemId: itemId, provider: provider || null, allowed: false, globalDecisionChanged: false };
        }
        allowedItems[itemKey(itemId, provider)] = true;
        return { itemId: itemId, provider: provider, allowed: true, globalDecisionChanged: false };
      },
      isItemAllowed: function (itemId, provider) {
        var decision = syncDecision();
        if (!authorityUsable(decision) || !providerAllowed(provider)) {
          return false;
        }
        return allowedItems[itemKey(itemId, provider)] === true;
      },
      dispose: function () {
        disposed = true;
        allowedItems = {};
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
      }
    };
  }

  function createMediaAdapter(options) {
    var opts = options || {};
    var gate = opts.gate;
    var started = {};
    if (!gate || typeof gate.isItemAllowed !== 'function') {
      throw new Error('invalid-gate');
    }
    return {
      start: function (itemId, provider) {
        if (!gate.isItemAllowed(itemId, provider)) {
          return { started: false };
        }
        var key = provider + ':' + itemId;
        if (started[key] === true) {
          return { started: true };
        }
        started[key] = true;
        if (typeof opts.onStart === 'function') {
          opts.onStart(itemId, provider);
        }
        return { started: true };
      },
      stop: function (itemId, provider) {
        var key = provider + ':' + itemId;
        if (started[key] !== true) {
          return;
        }
        delete started[key];
        if (typeof opts.onStop === 'function') {
          opts.onStop(itemId, provider);
        }
      },
      cancel: function (itemId, provider) {
        this.stop(itemId, provider);
      },
      isStarted: function (itemId, provider) {
        return started[provider + ':' + itemId] === true;
      }
    };
  }

  return {
    createPreferencesStore: createPreferencesStore,
    createMediaGate: createMediaGate,
    createMediaAdapter: createMediaAdapter
  };
});
