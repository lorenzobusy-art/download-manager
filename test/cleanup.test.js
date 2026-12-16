import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { cleanupCandidates, cleanupDue, DAY_MS } from '../src/main/cleanup.js';
import { listExternal } from '../src/main/folder.js';
import { nameFromDisposition } from '../src/main/probe.js';
import { Settings } from '../src/main/settings.js';

let temp;
before(() => { temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-cleanup-')); });
after(() => { fs.rmSync(temp, { recursive: true, force: true }); });

test('propone download finiti e altri file, mai quelli in corso', () => {
  const folder = path.join(temp, 'download');
  fs.mkdirSync(folder);
  const make = (name) => {
    fs.writeFileSync(path.join(folder, name), '12345');
    return path.join(folder, name);
  };
  const records = [
    { id: 'a', name: 'finito', path: make('finito'), dir: folder, status: 'complete', finishedAt: Date.now() },
    { id: 'b', name: 'in-corso', path: make('in-corso'), dir: folder, status: 'active' },
    { id: 'c', name: 'altrove', path: path.join(temp, 'altrove'), dir: temp, status: 'complete' },
  ];
  fs.writeFileSync(path.join(temp, 'altrove'), 'x');
  make('mio-file');
  const external = listExternal(folder, records);
  assert.deepEqual(external.map((item) => item.name), ['mio-file']);

  const later = Date.now() + 8 * DAY_MS;
  assert.deepEqual(cleanupCandidates(folder, records, external, 7, later).map((item) => item.name), ['finito', 'mio-file']);
  assert.deepEqual(cleanupCandidates(folder, records, external, 7), []);
  assert.equal(cleanupCandidates(folder, records, external, 0).length, 2);
});

test('la pulizia scatta una volta a settimana', () => {
  assert.ok(!cleanupDue(Date.now() - 6 * DAY_MS));
  assert.ok(cleanupDue(Date.now() - 7 * DAY_MS));
});

test('i giorni di pulizia accettano solo numeri sensati', () => {
  const settings = new Settings(path.join(temp, 's.json'), {});
  assert.equal(settings.values.cleanupDays, 7);
  settings.update({ cleanupDays: 30 });
  for (const bad of [-1, 2.5, '7', 99999]) settings.update({ cleanupDays: bad });
  assert.equal(settings.values.cleanupDays, 30);
});

test('lo "0 = spenta" delle versioni precedenti non diventa "tutto"', () => {
  const file = path.join(temp, 'vecchie.json');
  fs.writeFileSync(file, '{"cleanupDays":0}');
  assert.equal(new Settings(file, {}).values.cleanupDays, 7);
  fs.writeFileSync(file, '{"cleanupDays":0,"lastCleanup":1}');
  assert.equal(new Settings(file, {}).values.cleanupDays, 0);
});

test('legge il nome del file dalla risposta del server', () => {
  assert.equal(nameFromDisposition('attachment; filename="rapporto 1.pdf"'), 'rapporto 1.pdf');
  assert.equal(nameFromDisposition("attachment; filename*=UTF-8''citt%C3%A0.pdf"), 'città.pdf');
  assert.equal(nameFromDisposition('inline'), null);
});
