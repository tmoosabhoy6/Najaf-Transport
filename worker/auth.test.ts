import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vajbaMay } from './auth.ts';
import { phoneOf } from './nkerp.ts';

test('a vajba login can only work on vajba', () => {
  assert.equal(vajbaMay('board', 'GET', {}), true);
  assert.equal(vajbaMay('stock', 'POST', { id: 'V1', received: 40 }), true);
  assert.equal(vajbaMay('stock', 'POST', { id: '', name: 'Khajur', unit: 'packs' }), true);
  assert.equal(vajbaMay('stock', 'POST', { id: 'V1', remove: true }), false, 'cannot remove stock items');
  assert.equal(vajbaMay('edit', 'POST', { type: 'wave', key: 'k', value: { vajbaCount: 30 } }), true);
  assert.equal(vajbaMay('edit', 'POST', { type: 'wave', key: 'k', value: { vajba: false } }), true);
  assert.equal(vajbaMay('edit', 'POST', { type: 'wave', key: 'k', value: { count: { bus: 2 } } }), false, 'not the vehicle mix');
  assert.equal(vajbaMay('edit', 'POST', { type: 'wave', key: 'k', value: null }), false);
  assert.equal(vajbaMay('edit', 'POST', { type: 'vehicle', key: 'k', value: { driver: 'x' } }), false);
  for (const path of ['settings', 'cars', 'account', 'accounts', 'search', 'day', 'people', 'sync', 'users']) {
    assert.equal(vajbaMay(path, 'POST', {}), false, path);
    assert.equal(vajbaMay(path, 'GET', {}), false, path);
  }
});

test('zaereen phone numbers are read from NKERP applicants when there', () => {
  assert.equal(phoneOf({ MobileNo: '+964 780 123 4567' }), '+964 780 123 4567');
  assert.equal(phoneOf({ User: { WhatsAppNumber: '00971501234567' } }), '00971501234567');
  assert.equal(phoneOf({ CountryCode: '964', ContactNo: '07801234567' }), '07801234567');
  assert.equal(phoneOf({ IsMobileVerified: 1234567, PhoneNo: '' }), undefined);
  assert.equal(phoneOf({ Name: 'x' }), undefined);
});
