import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Aria2 } from '../src/main/aria2.js';
import { EXTENSION_ID, startBridge } from '../src/main/bridge.js';
import { DownloadManager, safeName } from '../src/main/downloads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const binary = path.join(here, '..', 'resources', 'bin', `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'aria2c.exe' : 'aria2c');
const secret = 'contenuto riservato '.repeat(1000);
let temp, site, base, engine, manager, dir;

before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-browser-'));
  dir = path.join(temp, 'files');
  site = http.createServer((request, response) => {
    if (request.headers.cookie !== 'sessione=ok' || !request.headers.referer) return response.writeHead(403).end();
    response.writeHead(200, { 'Content-Length': secret.length }).end(secret);
  });
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${site.address().port}`;
  engine = new Aria2({ binary, workDir: path.join(temp, 'engine'), extraArgs: ['--enable-dht=false'] });
  await engine.start();
  manager = new DownloadManager({ engine, stateFile: path.join(temp, 'downloads.json'), trash: async () => {} });
});

after(async () => {
  await engine.stop();
  site.closeAllConnections();
  site.close();
  fs.rmSync(temp, { recursive: true, force: true });
});

async function complete(id) {
  for (let i = 0; i < 200; i += 1) {
    await manager.poll();
    const item = manager.list().find((entry) => entry.id === id);
    if (item.status === 'complete') return item;
    await sleep(50);
  }
  throw new Error('Non completato');
}

const request = () => ({ url: `${base}/doc`, filename: 'documento.txt', referrer: `${base}/pagina`, cookie: 'sessione=ok', size: secret.length });

test('usa cookie, provenienza e nome del browser, senza sovrascrivere', async () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'documento.txt'), 'il mio file');
  const id = await manager.addFromBrowser(request(), dir);
  const done = await complete(id);
  assert.equal(done.headers, undefined);
  assert.equal(fs.readFileSync(path.join(dir, 'documento.txt'), 'utf8'), 'il mio file');
  assert.notEqual(done.name, 'documento.txt');
  assert.equal(fs.readFileSync(done.path, 'utf8'), secret);
  assert.ok(!fs.readFileSync(path.join(temp, 'downloads.json'), 'utf8').includes('sessione=ok'));
});

test('un indirizzo incollato non tocca un file esistente con lo stesso nome', async () => {
  const other = path.join(temp, 'incollato');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'a.txt'), 'x');
  const plain = http.createServer((_request, response) => response.end('nuovo contenuto'));
  await new Promise((resolve) => plain.listen(0, '127.0.0.1', resolve));
  try {
    const done = await complete(await manager.add(`http://127.0.0.1:${plain.address().port}/a.txt`, other));
    assert.equal(fs.readFileSync(path.join(other, 'a.txt'), 'utf8'), 'x');
    assert.equal(fs.readFileSync(done.path, 'utf8'), 'nuovo contenuto');
  } finally {
    plain.close();
  }
});

test('se il sito rifiuta, o il file è diverso, il download torna al browser', async () => {
  const count = manager.list().length;
  const files = fs.readdirSync(dir);
  await assert.rejects(manager.addFromBrowser({ ...request(), cookie: '' }, dir));
  await assert.rejects(manager.addFromBrowser({ ...request(), size: 5 }, dir), /diverso/);
  assert.equal(manager.list().length, count);
  assert.deepEqual(fs.readdirSync(dir), files);
});

test('un download fallito non può cestinare né sovrascrivere un file esistente', async () => {
  const folder = path.join(temp, 'fallito');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'doc'), 'prezioso');
  const trashed = [];
  manager.trash = async (file) => trashed.push(file);
  const id = await manager.add(`${base}/doc`, folder); // senza cookie: il sito risponde 403
  const failed = async () => {
    for (let i = 0; i < 100; i += 1) {
      await manager.poll();
      if (manager.list().find((item) => item.id === id).status === 'error') return;
      await sleep(50);
    }
    throw new Error('Doveva fallire');
  };
  await failed();
  await manager.resume(id);
  await failed();
  await manager.remove(id, { deleteFile: true });
  assert.deepEqual(trashed, []);
  assert.equal(fs.readFileSync(path.join(folder, 'doc'), 'utf8'), 'prezioso');
});

test('i nomi pericolosi vengono resi innocui', () => {
  assert.equal(safeName('C:\\Windows\\..\\evil.exe'), 'evil.exe');
  assert.equal(safeName('../../a?b.txt'), 'a_b.txt');
  assert.equal(safeName('CON.txt'), '_CON.txt');
  assert.equal(safeName('..'), null);
  assert.equal(safeName(undefined), null);
});

test('il collegamento accetta solo la nostra estensione', async () => {
  const received = [];
  const bridge = await startBridge({ port: 0, onDownload: async (body) => received.push(body) });
  const call = (headers, url = '/download') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: bridge.address().port, path: url, method: 'POST', headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end('{"url":"http://esempio.it/a"}');
  });
  try {
    const origin = `chrome-extension://${EXTENSION_ID}`;
    assert.equal(await call({}), 403);
    assert.equal(await call({ origin: 'https://sito-ostile.example' }), 403);
    assert.equal(await call({ origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }), 403);
    assert.equal(await call({ origin, host: 'rebinding.example' }), 403);
    assert.equal(received.length, 0);
    assert.equal(await call({ origin }), 200);
    assert.equal(received.length, 1);
  } finally {
    bridge.close();
  }
});

test('il ping dice quale versione dell’estensione l’app si aspetta', async () => {
  const bridge = await startBridge({ port: 0, extensionVersion: '9.9.9', onDownload: async () => {} });
  try {
    const response = await fetch(`http://127.0.0.1:${bridge.address().port}/ping`, {
      method: 'POST',
      headers: { Origin: `chrome-extension://${EXTENSION_ID}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal((await response.json()).extensionVersion, '9.9.9');
  } finally {
    bridge.close();
  }
});
