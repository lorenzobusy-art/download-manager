import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// File di servizio e download a metà di altri programmi: non sono "contenuto".
const IGNORED = /^\.|^~\$|^(desktop\.ini|thumbs\.db)$|\.(aria2|crdownload|partial|part|tmp)$/i;

const key = (file) => path.resolve(file).toLowerCase();

/** Cartelle troppo importanti per mostrarne o ripulirne il contenuto come "download". */
export function isProtected(folder) {
  const target = key(folder);
  const risky = [os.homedir(), process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.APPDATA, process.env.LOCALAPPDATA];
  if (process.platform === 'darwin') {
    risky.push('/Applications', '/Library', '/System', '/Users', '/Volumes', path.join(os.homedir(), 'Library'));
  }
  return target === key(path.parse(path.resolve(folder)).root) || risky.some((item) => item && key(item) === target);
}

/** Ciò che sta nella cartella di download ma non è passato dall'app. */
export function listExternal(folder, records) {
  if (isProtected(folder)) return [];
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  const tracked = new Set();
  for (const record of records) {
    if (record.path) tracked.add(key(record.path));
    // Un download appena partito non ha ancora un percorso confermato.
    else if (record.status !== 'complete' && record.status !== 'error') tracked.add(key(path.join(record.dir, record.name)));
  }
  const names = new Set(entries.map((entry) => entry.name.toLowerCase()));

  return entries.flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (IGNORED.test(entry.name) || tracked.has(key(file)) || names.has(`${entry.name.toLowerCase()}.aria2`)) return [];
    try {
      const stats = fs.lstatSync(file);
      return [{
        id: `ext:${entry.name}`,
        external: true,
        name: entry.name,
        path: file,
        dir: folder,
        folder: stats.isDirectory(),
        size: stats.isDirectory() ? 0 : stats.size,
        // Un file copiato qui conserva la data vecchia: conta anche quando è arrivato.
        modified: Math.max(stats.mtimeMs, stats.birthtimeMs),
        status: 'complete',
      }];
    } catch {
      return [];
    }
  }).sort((a, b) => b.modified - a.modified);
}

function assertInside(target, base) {
  const inside = path.relative(base, target);
  if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
    throw new Error('Il file è fuori dalla cartella di download: non lo tocco.');
  }
}

/** Nel Cestino, oppure per sempre. Mai la cartella base né qualcosa fuori da essa. */
export async function removeFile(target, base, { permanent, trash }) {
  assertInside(target, base);
  if (!fs.existsSync(target)) return;
  if (permanent) await fs.promises.rm(target, { recursive: true, force: true });
  else await trash(target);
}

/** Un percorso libero: "nome (2).ext" se "nome.ext" esiste già. */
export function freePath(folder, name, isFolder = false) {
  const extension = isFolder ? '' : path.extname(name);
  const stem = name.slice(0, name.length - extension.length);
  let candidate = path.join(folder, name);
  for (let n = 2; fs.existsSync(candidate); n += 1) candidate = path.join(folder, `${stem} (${n})${extension}`);
  return candidate;
}

async function sizeOf(target) {
  const stats = await fs.promises.lstat(target);
  if (!stats.isDirectory()) return stats.size;
  let total = 0;
  for (const name of await fs.promises.readdir(target)) total += await sizeOf(path.join(target, name));
  return total;
}

/** Copia un file o una cartella contando i byte, per mostrare l'avanzamento. */
async function copyTree(source, target, advance) {
  const stats = await fs.promises.lstat(source);
  if (stats.isDirectory()) {
    await fs.promises.mkdir(target);
    for (const name of await fs.promises.readdir(source)) {
      await copyTree(path.join(source, name), path.join(target, name), advance);
    }
  } else if (stats.isSymbolicLink()) {
    await fs.promises.symlink(await fs.promises.readlink(source), target);
    return;
  } else {
    const counter = new Transform({ transform(chunk, _encoding, done) { advance(chunk.length); done(null, chunk); } });
    await pipeline(fs.createReadStream(source), counter, fs.createWriteStream(target, { flags: 'wx' }));
  }
  await fs.promises.utimes(target, stats.atime, stats.mtime);
}

/** Copia o sposta senza sovrascrivere. Restituisce il nuovo percorso. */
export async function transfer(source, folder, { move, as = path.basename(source), onProgress = () => {} }) {
  const stats = fs.statSync(source);
  const inside = path.relative(source, folder);
  if (stats.isDirectory() && (!inside || (!inside.startsWith('..') && !path.isAbsolute(inside)))) {
    throw new Error('Non si può copiare una cartella dentro se stessa.');
  }
  if (move && key(path.dirname(source)) === key(folder)) return source;
  const target = freePath(folder, as, stats.isDirectory());
  if (move) {
    try {
      await fs.promises.rename(source, target);
      return target;
    } catch (error) {
      if (error.code !== 'EXDEV') throw error; // altro disco: copia e poi rimuovi
    }
  }
  try {
    const total = await sizeOf(source);
    let done = 0;
    onProgress(0);
    await copyTree(source, target, (bytes) => {
      done += bytes;
      onProgress(total ? Math.min(100, Math.floor((done / total) * 100)) : null);
    });
  } catch (error) {
    await fs.promises.rm(target, { recursive: true, force: true });
    throw error;
  }
  if (move) await fs.promises.rm(source, { recursive: true });
  return target;
}
