import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMagnet } from '../src/main/magnet.js';

// Helper to convert base32 to hex for test expectation
function base32ToHex(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const upper = str.toUpperCase();
  let buffer = 0;
  let bits = 0;
  const bytes = [];
  for (const ch of upper) {
    const val = alphabet.indexOf(ch);
    if (val === -1) throw new Error('Invalid base32 char');
    buffer = (buffer << 5) | val;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      const byte = (buffer >> bits) & 0xFF;
      bytes.push(byte);
    }
  }
  return Buffer.from(bytes).toString('hex');
}

test('hex hash uppercase input', () => {
  const magnet = 'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=Example%20File';
  const res = parseMagnet(magnet);
  assert.strictEqual(res.infoHash, 'abcdef0123456789abcdef0123456789abcdef01');
  assert.strictEqual(res.name, 'Example File');
});

test('base32 hash conversion', () => {
  const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const expectedHex = base32ToHex(base32);
  const magnet = `magnet:?xt=urn:btih:${base32}&dn=Test+File`;
  const res = parseMagnet(magnet);
  assert.strictEqual(res.infoHash, expectedHex);
  assert.strictEqual(res.name, 'Test File');
});

test('name with %20 and +', () => {
  const magnet = 'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01&dn=My%20File+Name';
  const res = parseMagnet(magnet);
  assert.strictEqual(res.name, 'My File Name');
});

test('missing name', () => {
  const magnet = 'magnet:?xt=urn:btih:ABCDEF0123456789ABCDEF0123456789ABCDEF01';
  const res = parseMagnet(magnet);
  assert.strictEqual(res.name, null);
});

test('urn:btmh only should throw', () => {
  const magnet = 'magnet:?xt=urn:btmh:ABCDEF0123456789ABCDEF0123456789ABCDEF01';
  assert.throws(() => parseMagnet(magnet), /Link magnet non valido/);
});

test('http URL in hash should throw', () => {
  const magnet = 'magnet:?xt=urn:btih:http://example.com';
  assert.throws(() => parseMagnet(magnet), /Link magnet non valido/);
});

test('too short hash should throw', () => {
  const magnet = 'magnet:?xt=urn:btih:ABCDEF';
  assert.throws(() => parseMagnet(magnet), /Link magnet non valido/);
});
