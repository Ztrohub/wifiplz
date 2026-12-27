// Unit tests for the ad and terms rules. Run with: npm test (in the client folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AD_TTL_MS, MIN_ACTIONS, MIN_GAP_MS, TERMS_VERSION, canShowInterstitial, isAdFresh, needsTermsAccept } from '../src/adsRules.js';

const MIN = 60 * 1000;
const now = 10_000_000_000;

test('an ad is fresh for one hour after it loads', () => {
  assert.equal(isAdFresh(0, now), false, 'never loaded');
  assert.equal(isAdFresh(now - 5 * MIN, now), true);
  assert.equal(isAdFresh(now - AD_TTL_MS, now), false, 'expired at one hour');
});

test('an interstitial needs consent, a fresh ad, the 3 minute gap and two taps', () => {
  const ready = { now, loadedAt: now - MIN, lastShownAt: 0, consentOk: true, actionsBefore: MIN_ACTIONS };
  assert.equal(canShowInterstitial(ready), true);
  assert.equal(canShowInterstitial({ ...ready, consentOk: false }), false, 'no consent, no ad');
  assert.equal(canShowInterstitial({ ...ready, loadedAt: 0 }), false, 'nothing loaded');
  assert.equal(canShowInterstitial({ ...ready, loadedAt: now - AD_TTL_MS }), false, 'stale ad');
  assert.equal(canShowInterstitial({ ...ready, lastShownAt: now - MIN_GAP_MS + 1 }), false, 'too soon after the last one');
  assert.equal(canShowInterstitial({ ...ready, lastShownAt: now - MIN_GAP_MS }), true, 'exactly 3 minutes is allowed');
  assert.equal(canShowInterstitial({ ...ready, lastShownAt: 0, actionsBefore: Infinity }), true, 'the first ad has no tap rule (ads.js passes Infinity)');
  assert.equal(canShowInterstitial({ ...ready, lastShownAt: now - 10 * MIN, actionsBefore: 1 }), false, 'one tap is not enough');
  assert.equal(canShowInterstitial({ ...ready, lastShownAt: now - 10 * MIN, actionsBefore: MIN_ACTIONS }), true, 'two taps are enough');
});

test('the terms prompt blocks the Android app until accepted', () => {
  assert.equal(needsTermsAccept({ native: true, acceptedVersion: null, path: '/' }), true);
  assert.equal(needsTermsAccept({ native: true, acceptedVersion: TERMS_VERSION, path: '/' }), false);
  assert.equal(needsTermsAccept({ native: true, acceptedVersion: 'old', path: '/' }), true, 'older version must accept again');
});

test('the terms prompt never blocks the web app, and terms pages stay readable', () => {
  assert.equal(needsTermsAccept({ native: false, acceptedVersion: null, path: '/' }), false);
  assert.equal(needsTermsAccept({ native: true, acceptedVersion: null, path: '/terms' }), false);
  assert.equal(needsTermsAccept({ native: true, acceptedVersion: null, path: '/privacy' }), false);
});
