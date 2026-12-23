// Torrent veri, tutto in locale: un tracker minimo e un secondo aria2 che condivide i file.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Aria2 } from '../src/main/aria2.js';
import { DownloadManager } from '../src/main/downloads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const binary = path.join(here, '..', 'resources', 'bin', `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'aria2c.exe' : 'aria2c');
const OFFLINE = ['--enable-dht=false', '--enable-peer-exchange=false', '--bt-enable-lpd=false'];
const PIECE = 32 * 1024;
const sha1 = (data) => createHash('sha1').update(data).digest();

function bencode(value) {
  if (Buffer.isBuffer(value) || typeof value === 'string') {
    const data = Buffer.from(value);
    return Buffer.concat([Buffer.from(`${data.length}:`), data]);
  }
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(bencode), Buffer.from('e')]);
  const entries = Object.keys(value).sort().flatMap((key) => [bencode(key), bencode(value[key])]);
  return Buffer.concat([Buffer.from('d'), ...entries, Buffer.from('e')]);
}

const files = { 'uno.bin': randomBytes(700 * 1024), 'due.bin': randomBytes(300 * 1024) };
let temp, tracker, seeder, seedPort, torrentFile, magnet;

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-torrent-'));
  const seedDir = path.join(temp, 'seed');
  fs.mkdirSync(path.join(seedDir, 'Raccolta'), { recursive: true });
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(seedDir, 'Raccolta', name), data);

  tracker = http.createServer((request, response) => {
    if (request.url === '/raccolta.torrent') {
      response.end(fs.readFileSync(torrentFile));
      return;
    }
    const peer = Buffer.from([127, 0, 0, 1, seedPort >> 8, seedPort & 255]);
    response.end(bencode({ interval: 1, peers: peer }));
  });
  await new Promise((resolve) => tracker.listen(0, '127.0.0.1', resolve));
  const announce = `http://127.0.0.1:${tracker.address().port}/announce`;

  const all = Buffer.concat(Object.values(files));
  const pieces = [];
  for (let offset = 0; offset < all.length; offset += PIECE) pieces.push(sha1(all.subarray(offset, offset + PIECE)));
  const info = {
    name: 'Raccolta',
    'piece length': PIECE,
    pieces: Buffer.concat(pieces),
    files: Object.entries(files).map(([name, data]) => ({ length: data.length, path: [name] })),
  };
  torrentFile = path.join(temp, 'raccolta.torrent');
  fs.writeFileSync(torrentFile, bencode({ announce, info }));
  magnet = `magnet:?xt=urn:btih:${sha1(bencode(info)).toString('hex')}&dn=Raccolta&tr=${encodeURIComponent(announce)}`;

  seedPort = 20000 + Math.floor(Math.random() * 20000);
  seeder = new Aria2({ binary, workDir: path.join(temp, 'seeder'), extraArgs: [...OFFLINE, `--listen-port=${seedPort}`, '--seed-time=60', '--seed-ratio=0'] });
  await seeder.start();
  await seeder.call('addTorrent', fs.readFileSync(torrentFile).toString('base64'), [], { dir: seedDir, 'check-integrity': 'true', 'allow-overwrite': 'true' });
});

after(async () => {
  await seeder?.stop();
  tracker.closeAllConnections();
  tracker.close();
  fs.rmSync(temp, { recursive: true, force: true });
});

async function open(name) {
  const engine = new Aria2({ binary, workDir: path.join(temp, name, 'engine'), extraArgs: OFFLINE });
  await engine.start();
  const trashed = [];
  const manager = new DownloadManager({
    engine,
    stateFile: path.join(temp, name, 'downloads.json'),
    trash: async (file) => { trashed.push(file); fs.rmSync(file, { recursive: true }); },
  });
  await manager.restore();
  return { engine, manager, trashed, dir: path.join(temp, name, 'files') };
}

async function finished(manager) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    await manager.poll();
    const [item] = manager.list();
    if (item.status === 'complete' && !item.fetchingInfo) return item;
    assert.notEqual(item.status, 'error', item.error);
    await sleep(100);
  }
  throw new Error(`Non completato: ${JSON.stringify(manager.list()[0])}`);
}

function assertSameFiles(dir) {
  assert.deepEqual(fs.readdirSync(dir), ['Raccolta']);
  for (const [name, data] of Object.entries(files)) {
    assert.ok(fs.readFileSync(path.join(dir, 'Raccolta', name)).equals(data), name);
  }
}

test('file .torrent: scarica, rifiuta i doppioni, cestina la cartella', async () => {
  const { engine, manager, trashed, dir } = await open('file');
  try {
    const id = await manager.addTorrentFile(torrentFile, dir);
    await assert.rejects(manager.addTorrentFile(torrentFile, dir), /già in elenco/);
    const done = await finished(manager);
    assert.equal(done.name, 'Raccolta');
    assertSameFiles(dir);
    await assert.rejects(manager.add(magnet, dir), /già in elenco/);
    assert.equal(manager.list().length, 1);
    await manager.remove(id, { deleteFile: true });
    assert.deepEqual(trashed, [path.join(dir, 'Raccolta')]);
  } finally {
    await engine.stop();
  }
});

test('link magnet: recupera le informazioni e scarica', async () => {
  const { engine, manager, dir } = await open('magnet');
  try {
    await manager.add(magnet, dir);
    assert.equal(manager.list()[0].fetchingInfo, true);
    await finished(manager);
    assertSameFiles(dir);
  } finally {
    await engine.stop();
  }
});

test('non sovrascrive una cartella già presente', async () => {
  const { engine, manager, dir } = await open('esistente');
  try {
    fs.mkdirSync(path.join(dir, 'Raccolta'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Raccolta', 'uno.bin'), 'mio');
    await assert.rejects(manager.addTorrentFile(torrentFile, dir), /esiste già/);
    assert.equal(manager.list().length, 0);
    assert.equal(fs.readFileSync(path.join(dir, 'Raccolta', 'uno.bin'), 'utf8'), 'mio');
  } finally {
    await engine.stop();
  }
});

test('dopo un riavvio un torrent incompleto riprende e si completa', async () => {
  const first = await open('riavvio');
  const id = await first.manager.addTorrentFile(torrentFile, first.dir);
  await first.manager.pause(id);
  first.manager.save();
  await first.engine.stop();

  const second = await open('riavvio');
  try {
    if (second.manager.list()[0].status === 'paused') await second.manager.resume(id);
    await finished(second.manager);
    assertSameFiles(second.dir);
  } finally {
    await second.engine.stop();
  }
});

test('un .torrent scaricato dal web avvia il suo contenuto', async () => {
  const { engine, manager, dir } = await open('web');
  try {
    await manager.add(`http://127.0.0.1:${tracker.address().port}/raccolta.torrent`, dir);
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline && !(manager.list().length === 2 && manager.list().every((item) => item.status === 'complete'))) {
      await manager.poll();
      await sleep(100);
    }
    assert.deepEqual(manager.list().map((item) => [item.name, item.status]), [['Raccolta', 'complete'], ['raccolta.torrent', 'complete']]);
    assert.ok(fs.readFileSync(path.join(dir, 'Raccolta', 'uno.bin')).equals(files['uno.bin']));
  } finally {
    await engine.stop();
  }
});
