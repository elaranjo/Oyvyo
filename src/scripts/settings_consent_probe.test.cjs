'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { probeImageConsentControl } = require('./settings_consent_probe.cjs');

test('retries opening until the renderer listener and checkbox are ready', () => {
  let listenerReady = false, open = false, dispatches = 0;
  const checkbox = {};
  const modal = { querySelectorAll: () => [{ textContent: 'Permitir análise remota de screenshots', querySelector: () => checkbox }] };
  const context = { document: { querySelector: () => open ? modal : null },
    window: { dispatchEvent: () => { dispatches++; if (listenerReady) open = true; } }, Event: class { constructor(type) { this.type = type; } } };
  const probe = () => vm.runInNewContext(`(${probeImageConsentControl.toString()})()`, context);
  assert.equal(probe(), false);
  listenerReady = true;
  assert.equal(probe(), false);
  assert.equal(probe(), true);
  assert.equal(dispatches, 2);
});

test('does not report ready when the open modal lacks the requested checkbox', () => {
  let attempts = 0;
  const context = { document: { querySelector: () => ({ querySelectorAll: () => [] }) },
    window: { dispatchEvent: () => { attempts++; } }, Event: class {} };
  assert.equal(vm.runInNewContext(`(${probeImageConsentControl.toString()})()`, context), false);
  assert.equal(attempts, 1);
});
