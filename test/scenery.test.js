import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { installScenery } from '../src/main/scenery.js';

const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
let temp;
before(() => { temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-scenery-')); });
after(() => { fs.rmSync(temp, { recursive: true, force: true }); });

/** Crea cartella di download, cartella scenari e un archivio con i file indicati. */
function setup(name, files) {
  const root = fs.mkdtempSync(path.join(temp, 's-'));
  const [downloads, sceneries, source] = ['download', 'scenari', 'src'].map((dir) => path.join(root, dir));
  for (const dir of [downloads, sceneries, source]) fs.mkdirSync(dir);
  for (const file of files) {
    fs.mkdirSync(path.join(source, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), file);
  }
  const archive = path.join(downloads, name);
  execFileSync(tar, ['-cf', archive, '-C', source, '.']);
  const trashed = [];
  const trash = async (target) => { trashed.push(path.basename(target)); fs.rmSync(target, { recursive: true }); };
  const run = (confirm = false) => installScenery(archive, sceneries, { downloadDir: downloads, trash, confirmReplace: async () => confirm });
  return { downloads, sceneries, archive, trashed, run };
}

test('sposta il pacchetto MSFS anche se annidato, e pulisce i download', async () => {
  const s = setup('aeroporto-v2.tar', ['wrapper/aeroporto-lirf/manifest.json', 'wrapper/aeroporto-lirf/layout.json', 'wrapper/leggimi.txt']);
  const installed = await s.run();
  assert.deepEqual(installed, [path.join(s.sceneries, 'aeroporto-lirf')]);
  assert.ok(fs.existsSync(path.join(s.sceneries, 'aeroporto-lirf', 'manifest.json')));
  assert.deepEqual(fs.readdirSync(s.downloads), []);
  assert.deepEqual(s.trashed, []); // archivio e avanzi non passano dal Cestino
});

test('senza manifest: la sola cartella presente, altrimenti tutto', async () => {
  const single = setup('a.tar', ['Scenario X/Earth nav data/a.dsf', 'readme.pdf']);
  assert.deepEqual(await single.run(), [path.join(single.sceneries, 'Scenario X')]);
  const loose = setup('mio scenario.tar', ['Earth nav data/a.dsf', 'textures/b.dds']);
  assert.deepEqual(await loose.run(), [path.join(loose.sceneries, 'mio scenario')]);
  assert.deepEqual(fs.readdirSync(path.join(loose.sceneries, 'mio scenario')).sort(), ['Earth nav data', 'textures']);
  assert.deepEqual(fs.readdirSync(loose.downloads), []);
});

test('uno scenario già presente si sostituisce solo con il consenso', async () => {
  const s = setup('b.tar', ['pacco/manifest.json', 'pacco/layout.json']);
  fs.mkdirSync(path.join(s.sceneries, 'pacco'));
  fs.writeFileSync(path.join(s.sceneries, 'pacco', 'vecchio'), 'x');
  assert.equal(await s.run(false), null);
  assert.deepEqual(fs.readdirSync(s.downloads), ['b.tar']);
  assert.deepEqual(fs.readdirSync(path.join(s.sceneries, 'pacco')), ['vecchio']);
  assert.ok(await s.run(true));
  assert.deepEqual(s.trashed, ['pacco']); // lo scenario sostituito invece sì
  assert.deepEqual(fs.readdirSync(s.downloads), []);
  assert.deepEqual(fs.readdirSync(path.join(s.sceneries, 'pacco')).sort(), ['layout.json', 'manifest.json']);
});

test('archivio rotto o cartella sbagliata: non si perde nulla', async () => {
  const s = setup('c.tar', ['p/file']);
  const options = { downloadDir: s.downloads, trash: async () => assert.fail('non doveva eliminare'), confirmReplace: async () => true };
  await assert.rejects(installScenery(s.archive, path.join(temp, 'inesistente'), options), /non esiste/);
  await assert.rejects(installScenery(s.archive, s.downloads, options), /dentro la cartella di download/);
  const broken = path.join(s.downloads, 'rotto.zip');
  fs.writeFileSync(broken, 'no');
  await assert.rejects(installScenery(broken, s.sceneries, options), /Non riesco/);
  assert.deepEqual(fs.readdirSync(s.downloads).sort(), ['c.tar', 'rotto.zip']);
});
