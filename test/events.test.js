import { createWatcher } from '../src/main/events.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

describe('Watcher events', () => {
  it('detects started for new item', () => {
    const watcher = createWatcher([]);
    const events = watcher([
      { id: '1', status: 'active', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events, [{ type: 'started', item: { id: '1', status: 'active', fetchingInfo: false, pending: false } }]);
  });

  it('started and finished for new complete item', () => {
    const watcher = createWatcher([]);
    const events = watcher([
      { id: '2', status: 'complete', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events, [
      { type: 'started', item: { id: '2', status: 'complete', fetchingInfo: false, pending: false } },
      { type: 'finished', item: { id: '2', status: 'complete', fetchingInfo: false, pending: false } },
    ]);
  });

  it('started and failed for new error item', () => {
    const watcher = createWatcher([]);
    const events = watcher([
      { id: '3', status: 'error', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events, [
      { type: 'started', item: { id: '3', status: 'error', fetchingInfo: false, pending: false } },
      { type: 'failed', item: { id: '3', status: 'error', fetchingInfo: false, pending: false } },
    ]);
  });

  it('detects finish on status change', () => {
    const watcher = createWatcher([
      { id: '4', status: 'active', fetchingInfo: false, pending: false },
    ]);
    const events = watcher([
      { id: '4', status: 'complete', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events, [{ type: 'finished', item: { id: '4', status: 'complete', fetchingInfo: false, pending: false } }]);
  });

  it('detects failure on status change', () => {
    const watcher = createWatcher([
      { id: '5', status: 'active', fetchingInfo: false, pending: false },
    ]);
    const events = watcher([
      { id: '5', status: 'error', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events, [{ type: 'failed', item: { id: '5', status: 'error', fetchingInfo: false, pending: false } }]);
  });

  it('ignores pending items', () => {
    const watcher = createWatcher([]);
    const events = watcher([
      { id: '6', status: 'queued', fetchingInfo: false, pending: true },
    ]);
    assert.deepEqual(events, []);
  });

  it('fetchingInfo true with complete treated as active', () => {
    const watcher = createWatcher([]);
    const events1 = watcher([
      { id: '7', status: 'complete', fetchingInfo: true, pending: false },
    ]);
    assert.deepEqual(events1, [{ type: 'started', item: { id: '7', status: 'complete', fetchingInfo: true, pending: false } }]);
    const events2 = watcher([
      { id: '7', status: 'complete', fetchingInfo: false, pending: false },
    ]);
    assert.deepEqual(events2, [{ type: 'finished', item: { id: '7', status: 'complete', fetchingInfo: false, pending: false } }]);
  });
});

it('un download in coda si annuncia solo quando parte', () => {
  const check = createWatcher([]);
  const item = (status) => [{ id: 'a', name: 'a', status }];
  assert.deepEqual(check(item('queued')), []);
  assert.deepEqual(check(item('active')).map((event) => event.type), ['started']);
  assert.deepEqual(check(item('complete')).map((event) => event.type), ['finished']);
});
