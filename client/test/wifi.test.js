import { test } from 'node:test';
import assert from 'node:assert/strict';
import { networkBody, networkErrors, wifiString } from '../src/wifi.js';

test('QR codes follow the network type', () => {
  assert.equal(wifiString({ ssid: 'A;B', password: 'p:1' }), 'WIFI:T:WPA;S:A\\;B;P:p\\:1;;');
  assert.equal(wifiString({ ssid: 'Park', password: '', security: 'open' }), 'WIFI:T:nopass;S:Park;;');
  assert.equal(wifiString({ ssid: 'Hotel', password: 'room', security: 'portal', usesUsername: true }), 'WIFI:T:nopass;S:Hotel;;');
  assert.equal(wifiString({ ssid: 'Uni', password: 'x', security: 'enterprise', usesUsername: true }), null);
  assert.equal(wifiString({ ssid: 'Old', password: 'x', security: 'wpa', usesUsername: true }), null);
});

test('only the fields a network type needs are required', () => {
  const form = { ssid: 'X', security: 'open', password: '', usesUsername: false, username: '' };
  assert.deepEqual(networkErrors(form), {});
  assert.deepEqual(Object.keys(networkErrors({ ...form, security: 'wpa' })), ['password']);
  assert.deepEqual(Object.keys(networkErrors({ ...form, security: 'portal', password: 'p' })), []);
  assert.deepEqual(Object.keys(networkErrors({ ...form, security: 'enterprise' })), ['password', 'username']);
});

test('switching to an open network drops the typed password and username', () => {
  const body = networkBody({ ssid: ' X ', security: 'open', password: 'p', usesUsername: true, username: 'u' });
  assert.deepEqual(body, { ssid: 'X', security: 'open', password: '', usesUsername: false, username: '' });
});
