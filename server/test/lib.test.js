// Unit tests for pure server helpers. Run with: npm test (in the server folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptPassword, decryptPassword, dedupeKey, normalizeName, wilsonLowerBound, levelProgress } from '../src/lib.js';
import { rateLimit } from '../src/rateLimit.js';

test('password encryption round-trips and is not deterministic', () => {
  const a = encryptPassword('correct horse');
  const b = encryptPassword('correct horse');
  assert.notEqual(a, 'correct horse');
  assert.notEqual(a, b, 'a random IV is used each time');
  assert.equal(decryptPassword(a), 'correct horse');
  assert.equal(decryptPassword(b), 'correct horse');
});

test('password decryption rejects tampered data', () => {
  const sealed = encryptPassword('secret-pass');
  const tampered = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decryptPassword(tampered));
});

test('dedupe key depends on location, SSID and password', () => {
  const base = dedupeKey('loc-1', 'HomeNet', 'pw');
  assert.equal(base, dedupeKey('loc-1', 'HomeNet', 'pw'));
  assert.notEqual(base, dedupeKey('loc-2', 'HomeNet', 'pw'));
  assert.notEqual(base, dedupeKey('loc-1', 'OtherNet', 'pw'));
  assert.notEqual(base, dedupeKey('loc-1', 'HomeNet', 'pw2'));
});

test('names are trimmed, collapsed and lower-cased', () => {
  assert.equal(normalizeName('  Cafe   Kopi  Tua '), 'cafe kopi tua');
});

test('Wilson lower bound is 0 without votes and grows with positive votes', () => {
  assert.equal(wilsonLowerBound(0, 0), 0);
  const few = wilsonLowerBound(3, 4);
  const many = wilsonLowerBound(30, 40);
  assert.ok(few > 0 && few < 1);
  assert.ok(many > few, 'more evidence at the same ratio ranks higher');
});

test('level progress starts at level 1 with zero progress', () => {
  const p = levelProgress(0);
  assert.equal(p.level, 1);
  assert.equal(p.current, 0);
  assert.ok(p.pct >= 0 && p.pct <= 1);
});

test('rate limiter lets requests through until the limit, then answers 429', () => {
  const limit = rateLimit({ windowMs: 60_000, max: 2 });
  const req = { ip: '203.0.113.7' };
  const results = [];
  for (let i = 0; i < 3; i++) {
    let status = 200;
    let body = null;
    const res = {
      set() {},
      status(code) {
        status = code;
        return this;
      },
      json(data) {
        body = data;
        return this;
      },
    };
    limit(req, res, () => results.push('next'));
    if (body) results.push(`${status}`);
  }
  assert.deepEqual(results, ['next', 'next', '429']);
});
