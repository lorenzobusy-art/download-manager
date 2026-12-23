import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { partsOf } from '../src/main/extract.js';
import { isProtected, listExternal, removeFile, transfer } from '../src/main/folder.js';

let temp;
before(() => { temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-folder-')); });
after(() => { fs.rmSync(temp, { recursive: true, force: true }); });

function folderWith(...names) {
  const folder = fs.mkdtempSync(path.join(temp, 'f-'));
  for (const name of names) fs.writeFileSync(path.join(folder, name), name);
  return folder;
}

test('non mostra file di servizio né download a metà', () => {
  const folder = folderWith('foto.jpg', 'desktop.ini', '.nascosto', 'x.crdownload', 'film.mkv', 'film.mkv.aria2', 'nuovo.zip');
  const records = [{ name: 'nuovo.zip', dir: folder, path: null, status: 'active' }];
  assert.deepEqual(listExternal(folder, records).map((item) => item.name), ['foto.jpg']);
});

test('non tratta come download le cartelle importanti', () => {
  const system = process.platform === 'win32' ? process.env.SystemRoot : '/System';
  for (const folder of [path.parse(os.homedir()).root, os.homedir(), system]) {
    assert.ok(isProtected(folder), folder);
    assert.deepEqual(listExternal(folder, []), []);
  }
  assert.ok(!isProtected(path.join(os.homedir(), 'Downloads')));
});

test('elimina nel Cestino o per sempre, ma solo dentro la cartella', async () => {
  const folder = folderWith('a', 'b');
  const trashed = [];
  const trash = async (file) => trashed.push(file);
  await removeFile(path.join(folder, 'a'), folder, { permanent: false, trash });
  assert.deepEqual(trashed, [path.join(folder, 'a')]);
  await removeFile(path.join(folder, 'b'), folder, { permanent: true, trash });
  assert.ok(!fs.existsSync(path.join(folder, 'b')));
  for (const target of [folder, temp, path.join(folder, '..', 'x')]) {
    await assert.rejects(removeFile(target, folder, { permanent: true, trash }), /fuori/);
  }
  assert.ok(fs.existsSync(folder));
});

test('copia e sposta senza sovrascrivere, anche le cartelle', async () => {
  const from = folderWith('a.txt');
  const to = folderWith('a.txt');
  const copy = await transfer(path.join(from, 'a.txt'), to, { move: false });
  assert.equal(path.basename(copy), 'a (2).txt');
  assert.ok(fs.existsSync(path.join(from, 'a.txt')));
  const moved = await transfer(path.join(from, 'a.txt'), to, { move: true });
  assert.equal(path.basename(moved), 'a (3).txt');
  assert.ok(!fs.existsSync(path.join(from, 'a.txt')));
  const folder = await transfer(to, from, { move: false });
  assert.equal(fs.readdirSync(folder).length, 3);
  await assert.rejects(transfer(from, folder, { move: true }), /dentro se stessa/);
  assert.equal(await transfer(copy, to, { move: true }), copy);
});

test('trova tutte le parti di un archivio diviso, e nient’altro', () => {
  const folder = folderWith('film (1).part1.rar', 'film (1).part2.rar', 'altro.part2.rar', 'b.zip', 'b.z01', 'b.txt');
  const names = (file) => partsOf(path.join(folder, file)).map((part) => path.basename(part)).sort();
  assert.deepEqual(names('film (1).part1.rar'), ['film (1).part1.rar', 'film (1).part2.rar']);
  assert.deepEqual(names('b.zip'), ['b.z01', 'b.zip']);
});

test('la copia riporta l’avanzamento fino al 100% e conserva il contenuto', async () => {
  const from = fs.mkdtempSync(path.join(temp, 'p-'));
  fs.mkdirSync(path.join(from, 'sotto'));
  fs.writeFileSync(path.join(from, 'sotto', 'grande'), Buffer.alloc(3 * 1024 * 1024, 7));
  fs.writeFileSync(path.join(from, 'piccolo'), 'ciao');
  const to = fs.mkdtempSync(path.join(temp, 'q-'));
  const steps = [];
  const copy = await transfer(from, to, { move: false, onProgress: (percent) => steps.push(percent) });
  assert.ok(steps.length > 3);
  assert.equal(steps.at(-1), 100);
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
  assert.ok(fs.readFileSync(path.join(copy, 'sotto', 'grande')).equals(fs.readFileSync(path.join(from, 'sotto', 'grande'))));
  assert.equal(fs.readFileSync(path.join(copy, 'piccolo'), 'utf8'), 'ciao');
});
