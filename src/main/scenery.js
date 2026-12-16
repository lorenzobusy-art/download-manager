import fs from 'node:fs';
import path from 'node:path';
import { extract, partsOf } from './extract.js';
import { transfer } from './folder.js';

const DOCUMENT = /\.(txt|pdf|url|md|nfo|html?|rtf|docx?|jpe?g|png)$/i;
const MAX_DEPTH = 3;

/** Le cartelle da installare dentro ciò che è stato estratto. */
export function findPackages(folder) {
  // Scenari di Flight Simulator: una cartella con manifest.json e layout.json.
  const packages = [];
  const search = (current, depth) => {
    if (['manifest.json', 'layout.json'].every((name) => fs.existsSync(path.join(current, name)))) {
      packages.push(current);
      return;
    }
    if (depth === MAX_DEPTH) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) search(path.join(current, entry.name), depth + 1);
    }
  };
  search(folder, 0);
  if (packages.length > 0) return packages;

  // Altrimenti: l'unica cartella presente (documenti a parte), oppure tutto quanto.
  const entries = fs.readdirSync(folder, { withFileTypes: true }).filter((entry) => !(entry.isFile() && DOCUMENT.test(entry.name)));
  if (entries.length === 1 && entries[0].isDirectory()) return [path.join(folder, entries[0].name)];
  return [folder];
}

const isInside = (child, parent) => {
  const relative = path.relative(parent, child);
  return !relative || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

/**
 * Estrae un archivio, sposta lo scenario nella sua cartella, poi elimina per
 * sempre archivio e avanzi. Se qualcosa non va, l'archivio resta dov'è.
 * Solo lo scenario sostituito va nel Cestino (`trash`): non è un download.
 * Restituisce i percorsi installati, o null se l'utente non vuole sostituire.
 */
export async function installScenery(archive, sceneryFolder, { downloadDir, trash, confirmReplace, onStep = () => {} }) {
  if (!fs.existsSync(sceneryFolder)) throw new Error('La cartella scenari non esiste. Sceglila nelle impostazioni.');
  if (isInside(sceneryFolder, downloadDir)) throw new Error('La cartella scenari non può stare dentro la cartella di download.');
  const parts = partsOf(archive);
  const extracted = await extract(archive, (percent) => onStep('Estrazione', percent));
  let keepExtracted = false;
  try {
    const packages = findPackages(extracted);
    if (fs.readdirSync(extracted).length === 0) throw new Error('L’archivio è vuoto.');
    // La cartella intera prende il nome dell'archivio, senza il "(2)" aggiunto qui.
    const nameOf = (source) => (source === extracted ? path.basename(extracted).replace(/ \(\d+\)$/, '') : path.basename(source));
    const targets = packages.map((source) => path.join(sceneryFolder, nameOf(source)));
    if (new Set(targets.map((target) => target.toLowerCase())).size !== targets.length) {
      throw new Error('L’archivio contiene più scenari con lo stesso nome.');
    }
    const existing = targets.filter((target) => fs.existsSync(target));
    if (existing.length > 0) {
      if (!(await confirmReplace(existing.map((target) => path.basename(target))))) return null;
      for (const target of existing) await trash(target);
    }
    try {
      for (const [index, source] of packages.entries()) {
        // Sullo stesso disco lo spostamento è immediato; su un altro si copia, con percentuale.
        const onProgress = (percent) => onStep('Spostamento', percent === null ? null : Math.floor((index * 100 + percent) / packages.length));
        onProgress(null);
        await transfer(source, sceneryFolder, { move: true, as: nameOf(source), onProgress });
      }
    } catch (error) {
      keepExtracted = true; // potrebbe essere rimasto qui parte dello scenario
      throw error;
    }
    onStep('Pulizia dei download', null);
    for (const part of parts) await fs.promises.rm(part);
    return targets;
  } finally {
    if (!keepExtracted) await fs.promises.rm(extracted, { recursive: true, force: true });
  }
}
