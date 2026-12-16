import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { floatingPosition, Settings, floatingAnchor, floatingBounds } from '../src/main/settings.js';
import { activities } from '../src/shared/summary.js';

test('le impostazioni accettano solo valori previsti e restano salvate', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-settings-'));
  try {
    const file = path.join(temp, 'settings.json');
    const settings = new Settings(file, { downloadDir: 'D:\\scarichi' });
    settings.update({ theme: 'dark', sound: false, floating: 'mai', downloadDir: 'C:\\Windows', notifications: 'no' });
    const reloaded = new Settings(file, { downloadDir: 'altro' }).values;
    assert.equal(reloaded.theme, 'dark');
    assert.equal(reloaded.sound, false);
    assert.equal(reloaded.floating, 'downloads');
    assert.equal(reloaded.downloadDir, 'D:\\scarichi');
    assert.equal(reloaded.notifications, true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('la barra torna a schermo se il monitor salvato non c’è più', () => {
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  const size = { width: 340, height: 96 };
  assert.deepEqual(floatingPosition({ x: 100, y: 200 }, size, areas), { x: 100, y: 200 });
  assert.deepEqual(floatingPosition({ x: 2500, y: 200 }, size, areas), { x: 1564, y: 928 });
  assert.deepEqual(floatingPosition(null, size, areas), { x: 1564, y: 928 });
});

test('nella barra c’è una riga per ogni download e per ogni lavoro in corso', () => {
  const item = (status, completed, total, speed, name = 'x') => ({ id: name, name, status, completed, total, speed });
  const rows = activities(
    [item('complete', 1, 1, 0), item('active', 5, 10, 2, 'film'), item('queued', 0, 0, 0, 'iso'), item('paused', 1, 2, 0)],
    [{ id: 1, name: 'scenario.zip', label: 'Estrazione', percent: null }],
  );
  assert.deepEqual(rows.map((row) => row.name), ['scenario.zip', 'film', 'iso', 'x']);
  assert.equal(rows[3].detail, 'In pausa');
  assert.equal(rows[0].controls, undefined);
  assert.equal(rows[0].indeterminate, true);
  assert.equal(rows[0].detail, 'Estrazione…');
  assert.equal(rows[1].percent, 50);
  assert.equal(rows[2].percent, null);
  assert.equal(rows[2].detail, 'In coda');
});

test('la barra cresce verso l’alto se sta in basso, verso il basso se sta in alto', () => {
  const base = { width: 340, height: 96 };
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const low = floatingBounds({ x: 10, y: 900 }, base, 188, area);
  assert.deepEqual([low.y, low.height], [808, 188]);
  assert.deepEqual(floatingAnchor(low, base, area), { x: 10, y: 900 });
  const high = floatingBounds({ x: 10, y: 20 }, base, 188, area);
  assert.equal(high.y, 20);
  assert.deepEqual(floatingAnchor(high, base, area), { x: 10, y: 20 });
});


test('la vecchia cartella scenari diventa il primo elemento dell’elenco', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dm-set-')), 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ sceneryFolder: 'D:/Community', lastCleanup: 1 }));
  const store = new Settings(file, {});
  assert.deepEqual(store.values.sceneryFolders, ['D:/Community']);
  assert.equal('sceneryFolder' in store.values, false);
});
