import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_AGAIN_MS, shouldOfferUpdate } from '../src/updateRules.js';

const now = 1_800_000_000_000;

test('an update is offered only when Google Play has one', () => {
  assert.equal(shouldOfferUpdate({ available: false, versionCode: 9, declined: null, now }), false);
  assert.equal(shouldOfferUpdate({ available: true, versionCode: 9, declined: null, now }), true);
});

test('a declined version is offered again after 3 days, a newer one at once', () => {
  const declined = { versionCode: 9, at: now };
  assert.equal(shouldOfferUpdate({ available: true, versionCode: 9, declined, now: now + 1000 }), false);
  assert.equal(shouldOfferUpdate({ available: true, versionCode: 9, declined, now: now + ASK_AGAIN_MS }), true);
  assert.equal(shouldOfferUpdate({ available: true, versionCode: 10, declined, now: now + 1000 }), true);
});
