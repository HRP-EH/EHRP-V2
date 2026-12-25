'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PREMIUM_FRAMES, normalizePremiumCode, premiumCodeHash, createPremiumCode, isValidPremiumDuration, parsePremiumDuration, formatPremiumDuration } = require('../premium-utils');

test('Premium-Codes haben ein kopierbares EHRP-Format und werden eindeutig erzeugt', () => {
  const a = createPremiumCode();
  const b = createPremiumCode();
  assert.match(a, /^EHRP-[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}$/);
  assert.notEqual(a, b);
});

test('Premium-Code Normalisierung macht Eingaben unabhängig von Trennzeichen und Großschreibung', () => {
  assert.equal(normalizePremiumCode('ehrp-abcd-1234'), 'EHRPABCD1234');
  assert.equal(premiumCodeHash('ehrp-abcd-1234'), premiumCodeHash('EHRPABCD1234'));
  assert.notEqual(premiumCodeHash('EHRPABCD1234'), premiumCodeHash('EHRPABCD1235'));
});

test('Flexible Premium-Laufzeiten von 1 Stunde bis permanent werden geparst', () => {
  for (const value of ['1h','3h','6h','12h','1d','3d','7d','10d','14d','30d','90d','365d','perma']) assert.ok(parsePremiumDuration(value), value);
  assert.equal(parsePremiumDuration('1h').seconds, 3600);
  assert.equal(parsePremiumDuration('14d').seconds, 14 * 86400);
  assert.equal(parsePremiumDuration('perma').seconds, 0);
  assert.equal(parsePremiumDuration('400d'), null);
  assert.equal(parsePremiumDuration('abc'), null);
  assert.equal(formatPremiumDuration(3600), '1 Stunde');
  assert.equal(formatPremiumDuration(0), 'Unbefristet');
  for (const days of [0, 30, 90, 365]) assert.equal(isValidPremiumDuration(days), true);
  for (const days of [-1, 1, 7, 180, 999]) assert.equal(isValidPremiumDuration(days), false);
});

test('Alle animierten Premium-Rahmen haben Beschriftung und CSS-Klasse', () => {
  assert.deepEqual(Object.keys(PREMIUM_FRAMES), ['aurora', 'snow', 'christmas', 'gold', 'neon']);
  for (const frame of Object.values(PREMIUM_FRAMES)) {
    assert.ok(frame.label);
    assert.ok(frame.description);
    assert.match(frame.className, /^premium-frame-/);
  }
});
