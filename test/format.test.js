import { strict as assert } from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatBytes, formatSpeed, formatDuration, percent, remainingSeconds } from '../src/shared/format.js';

describe('formatBytes', () => {
  it('returns 0 B for 0', () => assert.equal(formatBytes(0), '0 B'));
  it('returns 512 B', () => assert.equal(formatBytes(512), '512 B'));
  it('returns 1,5 KB for 1536', () => assert.equal(formatBytes(1536), '1,5 KB'));
  it('returns 12,3 MB for 12,3 * 1024^2', () => assert.equal(formatBytes(12.3 * 1024 * 1024), '12,3 MB'));
  it('returns 1,2 GB for 1,2 * 1024^3', () => assert.equal(formatBytes(1.2 * 1024 * 1024 * 1024), '1,2 GB'));
  it('returns 2 TB for 2 * 1024^4', () => assert.equal(formatBytes(2 * 1024 * 1024 * 1024 * 1024), '2 TB'));
  it('handles negative', () => assert.equal(formatBytes(-100), '0 B'));
  it('handles NaN', () => assert.equal(formatBytes(NaN), '0 B'));
});

describe('formatSpeed', () => {
  it('appends /s', () => assert.equal(formatSpeed(1024), '1 KB/s'));
});

describe('formatDuration', () => {
  it('under 60', () => assert.equal(formatDuration(45), '45 s'));
  it('minutes with leading zero seconds', () => assert.equal(formatDuration(185), '3 min 05 s'));
  it('hours and minutes', () => assert.equal(formatDuration(7325), '2 h 02 min'));
  it('handles negative', () => assert.equal(formatDuration(-10), '—'));
  it('handles NaN', () => assert.equal(formatDuration(NaN), '—'));
});

describe('percent', () => {
  it('normal', () => assert.equal(percent(30, 100), 30));
  it('flooring', () => assert.equal(percent(33, 100), 33));
  it('capped at 100', () => assert.equal(percent(150, 100), 100));
  it('zero total', () => assert.equal(percent(10, 0), 0));
});

describe('remainingSeconds', () => {
  it('normal', () => assert.equal(remainingSeconds(10, 100, 5), 18));
  it('null when speed <= 0', () => assert.equal(remainingSeconds(10, 100, 0), null));
  it('null when total <= 0', () => assert.equal(remainingSeconds(10, 0, 5), null));
});
