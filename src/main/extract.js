import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { freePath } from './folder.js';

const ARCHIVE = /\.(zip|rar|7z|tar|tgz|tar\.gz|tar\.bz2|tar\.xz)$/i;
const TARBALL = /\.(tar|tgz|tar\.gz|tar\.bz2|tar\.xz)$/i;
// Dei RAR divisi in parti conta solo la prima.
const LATER_PART = /\.part(?!0*1\.rar$)\d+\.rar$/i;

export const isArchive = (file) => ARCHIVE.test(file) && !LATER_PART.test(file);

/** Gli archivi di un download: il file stesso, o quelli in cima alla cartella di un torrent. */
export function archivesOf(target) {
  const stats = fs.statSync(target, { throwIfNoEntry: false });
  if (!stats) return [];
  if (stats.isFile()) return isArchive(target) ? [target] : [];
  return fs.readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isArchive(entry.name))
    .map((entry) => path.join(target, entry.name));
}

export function findSevenZip() {
  return [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
    .filter(Boolean)
    .map((folder) => path.join(folder, '7-Zip', '7z.exe'))
    .find((file) => fs.existsSync(file));
}

/** 7-Zip se c'è (apre tutto), altrimenti il tar incluso in Windows e macOS. */
function commandFor(archive, into) {
  const sevenZip = findSevenZip();
  // -p vuota: con un archivio protetto fallisce invece di restare in attesa.
  if (sevenZip && !TARBALL.test(archive)) return [sevenZip, ['x', '-y', '-p', '-bso0', '-bsp1', `-o${into}`, '--', archive]];
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  return [tar, ['-xf', archive, '-C', into]];
}

/** L'archivio e le sue eventuali altre parti (RAR e ZIP divisi). */
export function partsOf(archive) {
  const folder = path.dirname(archive);
  const name = path.basename(archive);
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let others = null;
  const split = /^(.*)\.part0*1\.rar$/i.exec(name);
  if (split) others = new RegExp(`^${escape(split[1])}\\.part\\d+\\.rar$`, 'i');
  else if (/\.rar$/i.test(name)) others = new RegExp(`^${escape(name.slice(0, -4))}\\.r\\d\\d$`, 'i');
  else if (/\.zip$/i.test(name)) others = new RegExp(`^${escape(name.slice(0, -4))}\\.z\\d\\d$`, 'i');
  const siblings = others ? fs.readdirSync(folder).filter((file) => others.test(file) && file !== name) : [];
  return [archive, ...siblings.map((file) => path.join(folder, file))];
}

/**
 * Estrae in una cartella nuova accanto all'archivio, senza sovrascrivere nulla.
 * Restituisce la cartella creata; se qualcosa va storto non lascia nulla.
 */
export async function extract(archive, onProgress = () => {}) {
  const folder = path.dirname(archive);
  const name = path.basename(archive).replace(ARCHIVE, '').replace(/\.part0*1$/i, '').replace(/[. ]+$/, '') || 'archivio';
  const temp = fs.mkdtempSync(path.join(folder, '.estrazione-'));
  try {
    const [tool, args] = commandFor(archive, temp);
    onProgress(null); // con tar la percentuale non si conosce
    await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('Non riesco a estrarre l’archivio: è danneggiato, protetto da password o incompleto.'));
      const child = spawn(tool, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      // 7-Zip scrive l'avanzamento come "42%", riscrivendo la stessa riga.
      child.stdout.on('data', (data) => {
        const found = String(data).match(/\d+(?=%)/g);
        if (found) onProgress(Math.min(100, Number(found.at(-1))));
      });
      child.once('error', fail);
      child.once('close', (code) => (code === 0 ? resolve() : fail()));
    });
    const target = freePath(folder, name, true);
    fs.renameSync(temp, target);
    return target;
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}
