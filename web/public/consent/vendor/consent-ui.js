/**
 * Reusable Consent V1 banner and settings UI.
 * No external assets or network requests.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.ILConsent = Object.assign(root.ILConsent || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_COPY = {
    banner: 'Necessary technologies deliver this site. Optional preferences and media stay off until you choose. You can change this later.',
    accept: 'Accept all',
    reject: 'Reject all',
    manage: 'Manage preferences',
    save: 'Save choices',
    cancel: 'Cancel',
    settingsTitle: 'Privacy and cookie settings',
    footer: 'Privacy & cookie settings',
    noticeMissing: 'Privacy notice copy is a release blocker and is not published here.',
    noticeLink: 'Privacy notice',
    purposes: {
      preferences: 'Remember optional interface settings on this device.',
      rememberObserverLocation: 'Remember the selected observer location on this device.',
      media: 'Load optional external media from named providers.'
    }
  };

  function decisionKey(decision) {
    return JSON.stringify({
      status: decision.status,
      decidedAt: decision.decidedAt,
      expiresAt: decision.expiresAt,
      choices: decision.choices
    });
  }

  function createConsentUI(options) {
    var opts = options || {};
    var consent = opts.consent;
    var doc = opts.document;
    var copy = Object.assign({}, DEFAULT_COPY, opts.copy || {});
    copy.purposes = Object.assign({}, DEFAULT_COPY.purposes, (opts.copy && opts.copy.purposes) || {});
    var footerHost = opts.footerHost || (doc && doc.body);
    var noticeHref = opts.noticeHref || null;
    var banner;
    var settings;
    var footerButton;
    var unsubscribe;
    var lastSyncedKey = null;
    var settingsOpen = false;
    var lastTrigger = null;

    if (!consent || !doc) {
      throw new Error('invalid-ui');
    }

    function el(tag, attrs, text) {
      var node = doc.createElement(tag);
      Object.keys(attrs || {}).forEach(function (name) {
        if (name === 'className') {
          node.className = attrs[name];
        } else {
          node.setAttribute(name, attrs[name]);
        }
      });
      if (text) {
        node.textContent = text;
      }
      return node;
    }

    function availablePurposes() {
      var manifest = consent.getManifest();
      return Object.keys(manifest.availablePurposes).filter(function (purpose) {
        return manifest.availablePurposes[purpose] === true;
      });
    }

    function purposeLabel(purpose) {
      var manifest = consent.getManifest();
      var base = copy.purposes[purpose] || purpose;
      if (purpose === 'media' && manifest.providers && manifest.providers.media && manifest.providers.media.length) {
        return base + ' Providers: ' + manifest.providers.media.join(', ') + '.';
      }
      return base;
    }

    function focusableSettings() {
      if (typeof settings.querySelectorAll === 'function') {
        return Array.prototype.slice.call(settings.querySelectorAll('input,button,a'));
      }
      var first = settings.querySelector('input,button');
      return first ? [first] : [];
    }

    function renderBanner() {
      banner = el('section', {
        className: 'il-consent-banner',
        role: 'dialog',
        'aria-modal': 'false',
        'aria-labelledby': 'il-consent-banner-title'
      });
      banner.appendChild(el('h2', { id: 'il-consent-banner-title' }, 'Optional features'));
      banner.appendChild(el('p', {}, copy.banner));
      var actions = el('div', { className: 'il-consent-actions' });
      var accept = el('button', { type: 'button', 'data-action': 'acceptAvailable' }, copy.accept);
      var reject = el('button', { type: 'button', 'data-action': 'rejectAll' }, copy.reject);
      var manage = el('button', { type: 'button', 'data-action': 'manage' }, copy.manage);
      accept.addEventListener('click', function () { consent.commit('acceptAvailable'); });
      reject.addEventListener('click', function () { consent.commit('rejectAll'); });
      manage.addEventListener('click', function () { openSettings(manage); });
      actions.appendChild(accept);
      actions.appendChild(reject);
      actions.appendChild(manage);
      banner.appendChild(actions);
      doc.body.appendChild(banner);
    }

    function renderSettings() {
      settings = el('section', {
        className: 'il-consent-settings',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'il-consent-settings-title',
        hidden: 'hidden'
      });
      settings.appendChild(el('h2', { id: 'il-consent-settings-title' }, copy.settingsTitle));
      if (noticeHref) {
        var link = el('a', { href: noticeHref, 'data-notice': 'privacy' }, copy.noticeLink);
        settings.appendChild(link);
      } else {
        settings.appendChild(el('p', { 'data-notice': 'missing' }, copy.noticeMissing));
      }
      availablePurposes().forEach(function (purpose) {
        var row = el('label', { className: 'il-consent-purpose' });
        var input = el('input', {
          type: 'checkbox',
          'data-purpose': purpose
        });
        input.checked = false;
        row.appendChild(input);
        row.appendChild(el('span', {}, purposeLabel(purpose)));
        settings.appendChild(row);
      });
      var actions = el('div', { className: 'il-consent-actions' });
      var save = el('button', { type: 'button', 'data-action': 'saveChoices' }, copy.save);
      var reject = el('button', { type: 'button', 'data-action': 'rejectAll' }, copy.reject);
      var accept = el('button', { type: 'button', 'data-action': 'acceptAvailable' }, copy.accept);
      var cancel = el('button', { type: 'button', 'data-action': 'cancelSettings' }, copy.cancel);
      save.addEventListener('click', function () {
        var choices = {};
        availablePurposes().forEach(function (purpose) {
          var input = settings.querySelector('[data-purpose="' + purpose + '"]');
          choices[purpose] = !!(input && input.checked);
        });
        consent.commit('saveChoices', choices);
        closeSettings();
      });
      reject.addEventListener('click', function () {
        consent.commit('rejectAll');
        closeSettings();
      });
      accept.addEventListener('click', function () {
        consent.commit('acceptAvailable');
        closeSettings();
      });
      cancel.addEventListener('click', closeSettings);
      actions.appendChild(save);
      actions.appendChild(reject);
      actions.appendChild(accept);
      actions.appendChild(cancel);
      settings.appendChild(actions);
      settings.addEventListener('keydown', onSettingsKey);
      doc.body.appendChild(settings);
    }

    function applyDecisionToDraft(decision) {
      availablePurposes().forEach(function (purpose) {
        var input = settings.querySelector('[data-purpose="' + purpose + '"]');
        if (input) {
          input.checked = decision.status === 'decided' && decision.choices[purpose] === true;
        }
      });
    }

    function sync(decision) {
      var next = decision || consent.getDecision();
      var nextKey = decisionKey(next);
      if (next.status === 'undecided') {
        banner.hidden = false;
      } else {
        banner.hidden = true;
      }
      if (settingsOpen && nextKey === lastSyncedKey) {
        return;
      }
      applyDecisionToDraft(next);
      lastSyncedKey = nextKey;
    }

    function openSettings(trigger) {
      lastTrigger = trigger || footerButton;
      settings.hidden = false;
      settingsOpen = true;
      applyDecisionToDraft(consent.getDecision());
      lastSyncedKey = decisionKey(consent.getDecision());
      var first = settings.querySelector('input,button');
      if (first && typeof first.focus === 'function') {
        first.focus();
      }
    }

    function closeSettings() {
      settings.hidden = true;
      settingsOpen = false;
      applyDecisionToDraft(consent.getDecision());
      if (lastTrigger && typeof lastTrigger.focus === 'function') {
        lastTrigger.focus();
      } else if (footerButton && typeof footerButton.focus === 'function') {
        footerButton.focus();
      }
    }

    function onSettingsKey(event) {
      if (!settingsOpen || !event) {
        return;
      }
      if (event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        closeSettings();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      var nodes = focusableSettings();
      if (!nodes.length) {
        return;
      }
      var first = nodes[0];
      var last = nodes[nodes.length - 1];
      var active = doc.activeElement;
      if (event.shiftKey && active === first) {
        if (typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        last.focus();
      } else if (!event.shiftKey && active === last) {
        if (typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        first.focus();
      }
    }

    renderBanner();
    renderSettings();
    footerButton = el('button', {
      type: 'button',
      className: 'il-consent-footer-button',
      'data-action': 'open-settings'
    }, copy.footer);
    footerButton.addEventListener('click', function () { openSettings(footerButton); });
    footerHost.appendChild(footerButton);
    unsubscribe = consent.subscribe(sync);
    sync();

    return {
      openSettings: function () { openSettings(footerButton); },
      closeSettings: closeSettings,
      getBanner: function () { return banner; },
      getSettings: function () { return settings; },
      dispose: function () {
        if (unsubscribe) {
          unsubscribe();
        }
        [banner, settings, footerButton].forEach(function (node) {
          if (node && node.parentNode) {
            node.parentNode.removeChild(node);
          }
        });
      }
    };
  }

  return {
    createConsentUI: createConsentUI
  };
});
