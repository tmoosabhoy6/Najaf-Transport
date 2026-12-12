import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashToken, headerShape, parseLoginHeader, testKeyOk, vajbaMay } from './auth.ts';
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
  assert.equal(vajbaMay('edit', 'POST', { type: 'wave', key: 'k', value: { vajbaPacket: 'water' } }), true, 'the packet kind of a pick-up');
  assert.equal(vajbaMay('vajba-packets', 'POST', { packets: [] }), true);
  assert.equal(vajbaMay('files', 'POST', { section: 'vajba', name: 'Register', url: 'https://x' }), true);
  assert.equal(vajbaMay('files', 'POST', { section: 'accounts', name: 'Maintenance' }), false, 'not the accounts files');
  assert.equal(vajbaMay('files', 'POST', { section: 'vajba', id: 'F1', remove: true }), false, 'cannot remove files');
  assert.equal(vajbaMay('feedback/admin', 'GET', {}), false, 'not the feedback');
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

test('the test login header is read as typed, after a word, or base64 like a Basic credential', () => {
  assert.deepEqual(parseLoginHeader('20340000:secret:with:colons'), { id: '20340000', password: 'secret:with:colons', raw: '20340000:secret:with:colons' });
  assert.equal(parseLoginHeader('  Bearer 2034:pw ')?.id, '2034');
  const basic = 'Basic ' + Buffer.from('2034:pässword').toString('base64');
  assert.deepEqual(parseLoginHeader(basic), { id: '2034', password: 'pässword', raw: '2034:pässword' });
  assert.equal(parseLoginHeader(Buffer.from('2034:pw').toString('base64'))?.password, 'pw');
  assert.equal(parseLoginHeader(Buffer.from('2034:pw').toString('base64url'))?.password, 'pw');
  assert.deepEqual(parseLoginHeader('{"user":"2034","password":"p w:x"}'), { id: '2034', password: 'p w:x', raw: '2034:p w:x' });
  assert.equal(parseLoginHeader('{"Username": 2034, "Password": "pw"}')?.id, '2034');
  assert.equal(parseLoginHeader('user=2034&password=pw')?.password, 'pw');
  assert.equal(parseLoginHeader('username=2034\npassword=pw')?.id, '2034');
  assert.deepEqual(parseLoginHeader('2034 pw'), { id: '2034', password: 'pw', raw: '2034:pw' });
  assert.equal(parseLoginHeader('2034\npw')?.password, 'pw');
  assert.equal(parseLoginHeader('2034 / pw')?.password, 'pw');
  assert.equal(parseLoginHeader('"2034:pw"')?.id, '2034');
  assert.equal(parseLoginHeader('justapassword'), null);
  assert.equal(parseLoginHeader(':nouser'), null);
  assert.equal(parseLoginHeader(''), null);
});

test('an unreadable header is described by its marks and length only', () => {
  assert.deepEqual(headerShape(' ab12 c#d '), { length: 8, marks: ['space', '#'], words: 2 });
  assert.deepEqual(headerShape('secret'), { length: 6, marks: [], words: 1 });
});

test('the test key works only as stored, before it expires', async () => {
  const key = 'k'.repeat(20) + 'x9'.repeat(10);
  const now = 1_800_000_000_000;
  const stored = `${await hashToken(key)}.${now + 86_400_000}`;
  assert.equal(await testKeyOk(key, stored, now), true);
  assert.equal(await testKeyOk(key + 'y', stored, now), false, 'another key');
  assert.equal(await testKeyOk(key, stored, now + 2 * 86_400_000), false, 'expired');
  assert.equal(await testKeyOk(key, `${await hashToken(key)}.${now + 40 * 86_400_000}`, now), false, 'too far ahead');
  assert.equal(await testKeyOk(key, undefined, now), false, 'no secret set');
  assert.equal(await testKeyOk('short', `${await hashToken('short')}.${now + 1000}`, now), false, 'too short');
  assert.equal(await testKeyOk('', stored, now), false);
});
