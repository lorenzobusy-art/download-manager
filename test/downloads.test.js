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
import { DownloadManager, parseDownloadUrl } from '../src/main/downloads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const binary = path.join(here, '..', 'resources', 'bin', `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'aria2c.exe' : 'aria2c');
const content = randomBytes(6 * 1024 * 1024);
const hash = (data) => createHash('sha256').update(data).digest('hex');

let server;
let base;
let temp;

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-test-'));
  server = http.createServer(async (request, response) => {
    if (request.url === '/manca') {
      response.writeHead(404).end();
      return;
    }
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Number(range[2]) : content.length - 1;
    response.writeHead(range ? 206 : 200, {
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      ...(range && { 'Content-Range': `bytes ${start}-${end}/${content.length}` }),
    });
    // Invio rallentato, per avere il tempo di mettere in pausa.
    for (let offset = start; offset <= end && !response.destroyed; offset += 32 * 1024) {
      response.write(content.subarray(offset, Math.min(offset + 32 * 1024, end + 1)));
      await sleep(request.url.startsWith('/lento') ? 40 : 0);
    }
    response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(temp, { recursive: true, force: true });
});

async function open(name) {
  const engine = new Aria2({ binary, workDir: path.join(temp, name, 'engine') });
  await engine.start();
  const trashed = [];
  const manager = new DownloadManager({
    engine,
    stateFile: path.join(temp, name, 'downloads.json'),
    trash: async (file) => { trashed.push(file); fs.rmSync(file); },
  });
  await manager.restore();
  return { engine, manager, trashed, dir: path.join(temp, name, 'files') };
}

async function until(manager, condition, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await manager.poll();
    const item = manager.list()[0];
    if (item && condition(item)) return item;
    await sleep(50);
  }
  throw new Error(`Condizione non raggiunta: ${JSON.stringify(manager.list()[0])}`);
}

test('rifiuta indirizzi non supportati', () => {
  for (const bad of ['', 'ciao', 'file:///C:/Windows/win.ini', 'javascript:alert(1)']) {
    assert.throws(() => parseDownloadUrl(bad), bad);
  }
});

test('scarica un file intero e identico, poi lo cestina', async () => {
  const { engine, manager, trashed, dir } = await open('completo');
  try {
    const id = await manager.add(`${base}/file.bin`, dir);
    const done = await until(manager, (item) => item.status === 'complete');
    assert.equal(done.name, 'file.bin');
    assert.equal(done.completed, content.length);
    assert.equal(hash(fs.readFileSync(done.path)), hash(content));
    await manager.remove(id, { deleteFile: true });
    assert.deepEqual(trashed, [done.path]);
    assert.equal(manager.list().length, 0);
  } finally {
    await engine.stop();
  }
});

test('pausa, riavvio dell’app e ripresa danno un file identico', async () => {
  const first = await open('ripresa');
  const id = await first.manager.add(`${base}/lento.bin`, first.dir);
  await until(first.manager, (item) => item.completed > 512 * 1024);
  await first.manager.pause(id);
  const paused = await until(first.manager, (item) => item.status === 'paused');
  assert.ok(paused.completed < content.length);
  first.manager.save();
  await first.engine.stop();

  const second = await open('ripresa');
  try {
    assert.equal(second.manager.list()[0].status, 'paused');
    await second.manager.resume(id);
    const done = await until(second.manager, (item) => item.status === 'complete', 40000);
    assert.equal(hash(fs.readFileSync(done.path)), hash(content));
    assert.deepEqual(fs.readdirSync(second.dir), ['lento.bin']);
  } finally {
    await second.engine.stop();
  }
});

test('un errore viene segnalato e si può rimuovere durante un download', async () => {
  const { engine, manager, dir } = await open('errori');
  try {
    const failed = await manager.add(`${base}/manca`, dir);
    const item = await until(manager, (entry) => entry.status === 'error');
    assert.ok(item.error);
    await manager.resume(failed);
    await until(manager, (entry) => entry.status === 'error');
    await manager.remove(failed);

    const running = await manager.add(`${base}/lento.bin`, dir);
    await until(manager, (entry) => entry.completed > 0);
    await manager.remove(running, { deleteFile: true });
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    await engine.stop();
  }
});

test('oltre il limite i download aspettano in coda e partono da soli', async () => {
  const { engine, manager, dir } = await open('coda');
  try {
    await engine.setLimit(1);
    const first = await manager.add(`${base}/lento-uno`, dir);
    const second = await manager.add(`${base}/due`, dir);
    const get = (id) => manager.list().find((item) => item.id === id);
    await until(manager, () => get(first).status === 'active' && get(second).status === 'queued');
    await until(manager, () => get(first).status === 'complete' && get(second).status === 'complete');
  } finally {
    await engine.stop();
  }
});
