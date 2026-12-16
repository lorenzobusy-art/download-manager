import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { findDuplicate } from './duplicates.js';
import { removeFile } from './folder.js';
import { readJson, writeJson } from './json-file.js';
import { parseMagnet } from './magnet.js';

const STATUS = { active: 'active', waiting: 'queued', paused: 'paused', complete: 'complete', error: 'error' };
const UNFINISHED = new Set(['active', 'queued', 'paused']);
const SAVE_EVERY_MS = 3000;
const MAX_TORRENT_BYTES = 20 * 1024 * 1024;
const NO_TRAFFIC = { speed: 0, upload: 0, peers: 0, seeders: 0 };

export function parseDownloadUrl(text) {
  const value = String(text ?? '').trim();
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Indirizzo non valido.');
  }
  if (!['http:', 'https:', 'ftp:'].includes(url.protocol)) {
    throw new Error('Sono supportati indirizzi http, https, ftp e link magnet.');
  }
  return url.href;
}

function nameFromUrl(url) {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop();
  if (!last) return new URL(url).hostname;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Rende innocuo un nome di file proposto dal browser. */
export function safeName(value) {
  if (typeof value !== 'string') return null;
  const name = value.split(/[\\/]/).pop()
    .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
    .slice(-200)
    .replace(/[. ]+$/, '');
  if (!name) return null;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
}

/**
 * Elenco dei download: è questa la fonte di verità, salvata su disco.
 * aria2 esegue soltanto; dopo un riavvio i download incompleti gli vengono ridati.
 */
export class DownloadManager {
  constructor({ engine, stateFile, trash }) {
    this.engine = engine;
    this.stateFile = stateFile;
    this.trash = trash;
    this.records = new Map(readJson(stateFile, []).map((record) => [record.id, record]));
    this.traffic = new Map();
    this.targets = new Map(); // dove aria2 intende scrivere
    this.torrentDir = path.join(path.dirname(stateFile), 'torrents');
    this.metadataDir = path.join(path.dirname(stateFile), 'metadata');
    this.lastTick = Date.now();
    this.lastSave = 0;
    this.polling = null;
  }

  /** Dal più recente al più vecchio. */
  list() {
    return [...this.records.values()]
      .map(({ headers, ...record }) => ({
        ...record,
        ...(this.traffic.get(record.id) ?? NO_TRAFFIC),
        fetchingInfo: record.kind === 'torrent' && !record.torrentFile,
      }))
      .reverse();
  }

  save() {
    writeJson(this.stateFile, [...this.records.values()]);
    this.lastSave = Date.now();
  }

  async restore() {
    for (const record of this.records.values()) {
      delete record.pending;
      if (!UNFINISHED.has(record.status)) continue;
      try {
        await this.#start(record, { paused: record.status === 'paused' });
      } catch (error) {
        record.status = 'error';
        record.error = error.message;
      }
    }
    this.save();
  }

  #newRecord(fields) {
    return {
      id: randomBytes(8).toString('hex'),
      kind: 'http',
      path: null,
      total: 0,
      completed: 0,
      status: 'queued',
      error: null,
      addedAt: Date.now(),
      finishedAt: null,
      activeMs: 0,
      ...fields,
    };
  }

  async #register(record) {
    await this.#start(record);
    this.records.set(record.id, record);
    this.save();
    return record.id;
  }

  /** Aggiunge un indirizzo web oppure un link magnet. */
  async add(text, dir) {
    if (/^\s*magnet:/i.test(String(text))) return this.#addMagnet(String(text).trim(), dir);
    const url = parseDownloadUrl(text);
    fs.mkdirSync(dir, { recursive: true });
    return this.#register(this.#newRecord({ url, dir, name: nameFromUrl(url) }));
  }

  /**
   * Download passato dal browser. Si conferma solo se parte davvero:
   * in caso contrario l'errore torna all'estensione e continua il browser.
   */
  async addFromBrowser({ url, filename, referrer, cookie, userAgent, size }, dir, { timeout = 8000 } = {}) {
    if (/^\s*magnet:/i.test(String(url))) return this.add(url, dir);
    const address = parseDownloadUrl(url);
    const clean = (value) => (typeof value === 'string' ? value.replace(/[\r\n]/g, '') : '');
    const headers = {};
    if (clean(cookie)) headers.header = [`Cookie: ${clean(cookie)}`];
    if (/^https?:/i.test(clean(referrer))) headers.referer = clean(referrer);
    if (clean(userAgent)) headers['user-agent'] = clean(userAgent);

    const suggestedName = safeName(filename);
    fs.mkdirSync(dir, { recursive: true });
    const existing = new Set(fs.readdirSync(dir).map((name) => path.join(dir, name).toLowerCase()));
    const id = await this.#register(this.#newRecord({
      url: address, dir, headers, suggestedName, name: suggestedName ?? nameFromUrl(address),
      pending: true, // niente notifiche finché non è confermato
    }));

    const record = this.#get(id);
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      await this.poll();
      if (record.status === 'error') return this.#discard(record, record.error, existing);
      if (size > 0 && record.total > 0 && record.total !== size) {
        return this.#discard(record, 'Il sito ha risposto con un file diverso.', existing);
      }
      if (record.status !== 'active' || record.total > 0 || record.completed > 0) break;
      await sleep(100);
    }
    delete record.pending;
    this.save();
    return id;
  }

  /** Annulla un download appena creato, cancellando solo ciò che prima non c'era. */
  async #discard(record, reason, existing) {
    await this.#forget(record.id);
    const target = record.path ?? this.targets.get(record.id);
    const others = [...this.records.values()].some((other) => other !== record && other.path === target);
    if (target && !others) {
      for (const file of [target, `${target}.aria2`]) {
        if (!existing.has(file.toLowerCase())) fs.rmSync(file, { force: true });
      }
    }
    this.records.delete(record.id);
    this.traffic.delete(record.id);
    this.save();
    throw new Error(reason);
  }

  async #addMagnet(url, dir) {
    const { infoHash, name } = parseMagnet(url);
    this.#refuseDuplicateTorrent(infoHash);
    fs.mkdirSync(dir, { recursive: true });
    return this.#register(this.#newRecord({
      kind: 'torrent', url, dir, infoHash, torrentFile: null, name: name ?? `Torrent ${infoHash.slice(0, 8)}`,
    }));
  }

  async addTorrentFile(file, dir) {
    if (!/\.torrent$/i.test(file)) throw new Error('Il file non è un .torrent.');
    if (fs.statSync(file).size > MAX_TORRENT_BYTES) throw new Error('Il file .torrent è troppo grande.');
    fs.mkdirSync(dir, { recursive: true });
    const record = this.#newRecord({ kind: 'torrent', url: null, dir, name: path.basename(file) });
    // Se ne conserva una copia: serve a riprendere anche se l'originale sparisce.
    record.torrentFile = this.#keepTorrent(record.id, file);
    try {
      return await this.#register(record);
    } catch (error) {
      fs.rmSync(record.torrentFile, { force: true });
      throw error;
    }
  }

  #keepTorrent(id, source) {
    fs.mkdirSync(this.torrentDir, { recursive: true });
    const copy = path.join(this.torrentDir, `${id}.torrent`);
    fs.copyFileSync(source, copy);
    return copy;
  }

  #refuseDuplicateTorrent(infoHash, ownId) {
    const twin = [...this.records.values()].find((other) => other.id !== ownId && other.infoHash === infoHash);
    if (twin) throw new Error(`Questo torrent è già in elenco: ${twin.name}`);
  }

  async #start(record, { paused = false } = {}) {
    if (record.kind !== 'torrent') return this.#startHttp(record, paused);
    if (record.torrentFile) return this.#startTorrent(record, paused);
    // Magnet: prima si recuperano le informazioni del torrent, in una cartella a parte.
    const dir = path.join(this.metadataDir, record.id);
    fs.mkdirSync(dir, { recursive: true });
    await this.engine.call('addUri', [record.url], {
      gid: record.id, dir, pause: String(paused), 'bt-metadata-only': 'true', 'bt-save-metadata': 'true',
    });
  }

  async #startTorrent(record, paused) {
    const options = { gid: record.id, dir: record.dir, pause: 'true' };
    if (record.path && fs.existsSync(record.path) && !fs.existsSync(`${record.path}.aria2`)) {
      // I torrent hanno le impronte di ogni pezzo: i dati presenti si possono verificare.
      options['check-integrity'] = 'true';
      options['allow-overwrite'] = 'true';
    }
    const data = fs.readFileSync(record.torrentFile).toString('base64');
    await this.engine.call('addTorrent', data, [], options);
    try {
      // Aggiunto in pausa: si controlla dove scriverebbe prima di farlo partire.
      const info = await this.engine.call('tellStatus', record.id, ['infoHash', 'files', 'totalLength']);
      if (!record.path) {
        const top = path.relative(record.dir, path.resolve(info.files[0].path)).split(path.sep)[0];
        if (!top || top === '..') throw new Error('Il torrent vuole scrivere fuori dalla cartella di download.');
        const target = path.join(record.dir, top);
        this.#refuseDuplicateTorrent(info.infoHash, record.id);
        const taken = [...this.records.values()].some((other) => other.id !== record.id && other.path === target);
        if (taken || fs.existsSync(target)) throw new Error(`Nella cartella esiste già «${top}»: non lo sovrascrivo.`);
        record.path = target;
        record.name = top;
      }
      record.infoHash = info.infoHash;
      record.total = Number(info.totalLength);
      if (!paused) await this.engine.call('unpause', record.id);
    } catch (error) {
      await this.#forget(record.id);
      throw error;
    }
  }

  /** Il magnet ha ricevuto le informazioni: ora parte il download vero. */
  async #promote(record) {
    const dir = path.join(this.metadataDir, record.id);
    try {
      const found = fs.readdirSync(dir).find((name) => name.endsWith('.torrent'));
      if (!found) throw new Error('Informazioni del torrent non ricevute.');
      await this.#forget(record.id);
      record.torrentFile = this.#keepTorrent(record.id, path.join(dir, found));
      record.status = 'queued';
      await this.#startTorrent(record, false);
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      record.status = 'error';
      record.error = error.message;
    }
  }

  async #startHttp(record, paused) {
    const options = { gid: record.id, dir: record.dir, pause: String(paused), ...record.headers };
    if (!record.path && record.suggestedName) options.out = record.suggestedName;
    if (record.path) {
      options.continue = 'true';
      options.out = path.relative(record.dir, record.path);
      const partial = fs.existsSync(record.path) && !fs.existsSync(`${record.path}.aria2`);
      if (partial) {
        if (record.total > 0 && record.completed === record.total && fs.statSync(record.path).size === record.total) {
          record.status = 'complete';
          record.finishedAt ??= Date.now();
          return;
        }
        // Senza il file di controllo la parte scaricata non è affidabile: si ricomincia.
        options.continue = 'false';
        options['allow-overwrite'] = 'true';
      }
    }
    await this.engine.call('addUri', [record.url], options);
  }

  /** Aggiorna lo stato leggendolo da aria2. */
  poll() {
    this.polling ??= this.#poll().finally(() => { this.polling = null; });
    return this.polling;
  }

  async #poll() {
    const now = Date.now();
    const elapsed = now - this.lastTick;
    this.lastTick = now;
    let changed = false;
    const infoReady = [];
    const torrentFiles = [];

    const pending = [...this.records.values()].filter((record) => UNFINISHED.has(record.status));
    await Promise.all(pending.map(async (record) => {
      let info;
      try {
        info = await this.engine.call('tellStatus', record.id, ['status', 'totalLength', 'completedLength', 'downloadSpeed', 'files', 'errorCode', 'errorMessage', 'uploadSpeed', 'connections', 'numSeeders']);
      } catch {
        return;
      }
      const status = STATUS[info.status];
      if (!status || this.records.get(record.id) !== record) return;

      if (record.status === 'active') record.activeMs += elapsed;
      if (status !== record.status) changed = true;
      record.status = status;
      this.traffic.set(record.id, status === 'active' ? {
        speed: Number(info.downloadSpeed),
        upload: Number(info.uploadSpeed),
        peers: Number(info.connections),
        seeders: Number(info.numSeeders ?? 0),
      } : NO_TRAFFIC);
      if (status === 'error') record.error = info.errorMessage || `Errore ${info.errorCode}`;

      if (record.kind === 'torrent' && !record.torrentFile) {
        if (status === 'complete') infoReady.push(record);
        return;
      }
      record.total = Number(info.totalLength) || record.total;
      record.completed = Number(info.completedLength) || (status === 'paused' ? record.completed : 0);
      const file = record.kind !== 'torrent' && info.files?.[0]?.path;
      if (file) this.targets.set(record.id, path.resolve(file));
      // Il file è "nostro" solo quando ci sono dati scritti: prima aria2 indica il nome
      // richiesto, che può appartenere a un file dell'utente (da non toccare mai).
      if (file && (Number(info.completedLength) > 0 || status === 'complete')) {
        if (!record.path) changed = true;
        record.path = path.resolve(file);
        record.name = path.basename(record.path);
      }
      if (status === 'complete') {
        record.finishedAt = now;
        delete record.headers; // i cookie non servono più
        if (record.kind !== 'torrent' && /\.torrent$/i.test(record.path ?? '')) torrentFiles.push(record);
      }
    }));

    for (const record of infoReady) await this.#promote(record);
    // Un .torrent appena scaricato dal web avvia subito il suo contenuto.
    for (const record of torrentFiles) {
      await this.addTorrentFile(record.path, record.dir).catch((error) => { record.error = error.message; changed = true; });
    }

    if (changed || (pending.length > 0 && now - this.lastSave >= SAVE_EVERY_MS)) this.save();
  }

  /** Cerca tra i download e nella cartella un doppione di ciò che si sta per scaricare. */
  duplicateOf(candidate, dir) {
    return findDuplicate({ ...candidate, name: safeName(candidate.name) }, this.list(), dir);
  }

  /** Il file di un download finito è stato spostato o estratto altrove. */
  relocate(id, target) {
    const record = this.#get(id);
    record.path = target;
    record.dir = path.dirname(target);
    record.name = path.basename(target);
    this.save();
  }

  #get(id) {
    const record = this.records.get(id);
    if (!record) throw new Error('Download non trovato.');
    return record;
  }

  async pause(id) {
    const record = this.#get(id);
    if (record.status !== 'active' && record.status !== 'queued') return;
    await this.engine.call('forcePause', id);
    await this.poll();
  }

  /** Riprende un download in pausa, oppure ritenta uno fallito. */
  async resume(id) {
    const record = this.#get(id);
    if (record.status === 'paused') {
      await this.engine.call('unpause', id);
    } else if (record.status === 'error') {
      await this.#forget(id);
      record.status = 'queued';
      record.error = null;
      try {
        await this.#start(record);
      } catch (error) {
        record.status = 'error';
        record.error = error.message;
      }
    }
    this.save();
    await this.poll();
  }

  /** Toglie il download da aria2 e aspetta che abbia rilasciato i file. */
  async #forget(id) {
    await this.engine.call('forceRemove', id).catch(() => {});
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        await this.engine.call('removeDownloadResult', id);
        return;
      } catch (error) {
        if (/not found|could not remove/i.test(error.message)) {
          const known = await this.engine.call('tellStatus', id, ['status']).then(() => true, () => false);
          if (!known) return;
        }
        await sleep(50);
      }
    }
    throw new Error('Il motore non ha rilasciato il file. Riprova.');
  }

  async remove(id, { deleteFile = false, permanent = false } = {}) {
    const record = this.#get(id);
    await this.polling;
    await this.#forget(id);
    if (deleteFile && record.path) {
      for (const file of [record.path, `${record.path}.aria2`]) {
        await removeFile(file, record.dir, { permanent, trash: this.trash });
      }
    }
    // Dati di servizio dell'app, non file dell'utente.
    if (record.torrentFile) fs.rmSync(record.torrentFile, { force: true });
    fs.rmSync(path.join(this.metadataDir, id), { recursive: true, force: true });
    this.records.delete(id);
    this.traffic.delete(id);
    this.save();
  }
}
