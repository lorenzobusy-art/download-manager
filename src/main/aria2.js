import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Avvia aria2c come processo separato e ci parla via JSON-RPC, solo in locale. */
export class Aria2 {
  constructor({ binary, workDir, extraArgs = [] }) {
    this.extraArgs = extraArgs;
    this.binary = binary;
    this.workDir = workDir;
    this.process = null;
    this.running = false;
  }

  async start() {
    this.port = await freePort();
    this.secret = randomBytes(24).toString('hex');
    fs.mkdirSync(this.workDir, { recursive: true });
    // Il segreto sta in un file, così non compare nell'elenco dei processi.
    const conf = path.join(this.workDir, 'aria2.conf');
    fs.writeFileSync(conf, `rpc-secret=${this.secret}\n`);

    this.process = spawn(this.binary, [
      `--conf-path=${conf}`,
      '--enable-rpc',
      '--rpc-listen-all=false',
      `--rpc-listen-port=${this.port}`,
      `--stop-with-process=${process.pid}`,
      '--max-concurrent-downloads=5',
      '--max-connection-per-server=8',
      '--split=8',
      '--min-split-size=1M',
      '--continue=false',
      '--auto-file-renaming=true',
      '--allow-overwrite=false',
      '--auto-save-interval=5',
      '--file-allocation=none',
      '--follow-torrent=false',
      '--content-disposition-default-utf8=true',
      '--quiet=true',
      // aria2 non ripiega su IPv4: dove IPv6 non funziona il download fallirebbe.
      '--disable-ipv6=true',
      // Torrent: ci si ferma a download finito, senza continuare a condividere.
      '--seed-time=0',
      '--rpc-save-upload-metadata=false',
      '--enable-peer-exchange=true',
      `--dht-file-path=${path.join(this.workDir, 'dht.dat')}`,
      `--dht-file-path6=${path.join(this.workDir, 'dht6.dat')}`,
      '--dht-entry-point=dht.transmissionbt.com:6881',
      ...this.extraArgs,
    ], { stdio: 'ignore', windowsHide: true });

    let spawnError = null;
    this.running = true;
    this.process.once('error', (error) => { spawnError = error; this.running = false; });
    this.process.once('exit', () => { this.running = false; });

    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (!this.running) break;
      try {
        await this.call('getVersion');
        return;
      } catch {
        await sleep(50);
      }
    }
    this.process.kill();
    throw new Error(`Il motore di download non si è avviato. ${spawnError?.message ?? ''}`.trim());
  }

  /** Quanti download insieme; gli altri aspettano in coda. Quelli già partiti continuano. */
  setLimit(count) {
    return this.call('changeGlobalOption', { 'max-concurrent-downloads': String(count) });
  }

  async call(method, ...params) {
    const response = await fetch(`http://127.0.0.1:${this.port}/jsonrpc`, {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: `aria2.${method}`, params: [`token:${this.secret}`, ...params] }),
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result;
  }

  async stop() {
    if (!this.running) return;
    const exited = new Promise((resolve) => this.process.once('exit', resolve));
    // La chiusura ordinata salva i dati necessari a riprendere i download.
    await this.call('shutdown').catch(() => this.process.kill());
    await Promise.race([exited, sleep(5000).then(() => this.process.kill())]);
  }
}
