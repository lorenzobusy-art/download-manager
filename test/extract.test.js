import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { after, before, test } from 'node:test';
import { archivesOf, extract, isArchive } from '../src/main/extract.js';

const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
let temp;
before(() => { temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-extract-')); });
after(() => { fs.rmSync(temp, { recursive: true, force: true }); });

/** Zip standard (nomi in UTF-8) con un solo file, senza compressione. */
function makeZip(file, entry, content = 'ciao') {
  const name = Buffer.from(entry);
  const data = Buffer.from(content);
  const fields = (header, offset) => {
    header.writeUInt16LE(20, offset);
    header.writeUInt16LE(0x0800, offset + 2);
    header.writeUInt32LE(crc32(data), offset + 10);
    header.writeUInt32LE(data.length, offset + 14);
    header.writeUInt32LE(data.length, offset + 18);
    header.writeUInt16LE(name.length, offset + 22);
  };
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  fields(local, 4);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  fields(central, 6);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  fs.writeFileSync(file, Buffer.concat([local, name, data, central, name, end]));
}

function makeArchive(file, option = '-cf') {
  const source = fs.mkdtempSync(path.join(temp, 'src-'));
  fs.writeFileSync(path.join(source, 'città.txt'), 'ciao');
  execFileSync(tar, [option, file, '-C', source, '.']);
  fs.rmSync(source, { recursive: true });
}

test('riconosce gli archivi, e dei RAR a parti solo la prima', () => {
  for (const yes of ['a.zip', 'a.RAR', 'a.7z', 'a.tar.gz', 'a.part1.rar', 'a.part01.rar']) assert.ok(isArchive(yes), yes);
  for (const no of ['a.exe', 'a.pdf', 'a.gz', 'a.part2.rar', 'a.part10.rar']) assert.ok(!isArchive(no), no);
});

test('estrae in una cartella nuova senza toccare ciò che c’è', async () => {
  const folder = fs.mkdtempSync(path.join(temp, 'ok-'));
  const archive = path.join(folder, 'mie foto è.zip');
  makeZip(archive, 'città.txt');
  fs.mkdirSync(path.join(folder, 'mie foto è'));
  fs.writeFileSync(path.join(folder, 'mie foto è', 'originale'), 'x');
  const target = await extract(archive);
  assert.equal(path.basename(target), 'mie foto è (2)');
  assert.equal(fs.readFileSync(path.join(target, 'città.txt'), 'utf8'), 'ciao');
  assert.deepEqual(fs.readdirSync(path.join(folder, 'mie foto è')), ['originale']);
  assert.ok(fs.existsSync(archive));
  assert.deepEqual(archivesOf(folder), [archive]);
});

test('apre anche un tar.gz', async () => {
  const archive = path.join(temp, 'pacco.tar.gz');
  makeArchive(archive, '-czf');
  const target = await extract(archive);
  assert.equal(fs.readFileSync(path.join(target, 'città.txt'), 'utf8'), 'ciao');
});

test('un archivio rotto dà errore e non lascia avanzi', async () => {
  const folder = fs.mkdtempSync(path.join(temp, 'rotto-'));
  fs.writeFileSync(path.join(folder, 'rotto.zip'), 'non sono uno zip');
  await assert.rejects(extract(path.join(folder, 'rotto.zip')), /Non riesco/);
  assert.deepEqual(fs.readdirSync(folder), ['rotto.zip']);
});

test('un archivio malevolo non scrive fuori dalla sua cartella', async () => {
  const folder = fs.mkdtempSync(path.join(temp, 'male-'));
  const archive = path.join(folder, 'male.zip');
  makeZip(archive, '../fuori.txt');
  await extract(archive).catch(() => {});
  assert.ok(!fs.existsSync(path.join(folder, 'fuori.txt')));
});
