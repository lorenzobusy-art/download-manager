import fs from 'node:fs';
import path from 'node:path';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

/** Dimensione totale e data più recente, anche di una cartella. */
function inspect(target) {
  const stats = fs.lstatSync(target);
  const own = Math.max(stats.mtimeMs, stats.birthtimeMs);
  if (!stats.isDirectory()) return { size: stats.size, newest: own };
  return fs.readdirSync(target).reduce((sum, name) => {
    const child = inspect(path.join(target, name));
    return { size: sum.size + child.size, newest: Math.max(sum.newest, child.newest) };
  }, { size: 0, newest: own });
}

/**
 * Cosa proporre di eliminare: download finiti e altri file della cartella
 * fermi da almeno `days` giorni (0 = tutto). I download in corso mai.
 */
export function cleanupCandidates(folder, records, external, days, now = Date.now()) {
  const inFolder = (file) => path.dirname(path.resolve(file)).toLowerCase() === path.resolve(folder).toLowerCase();
  const own = records.filter((record) => record.status === 'complete' && record.path && inFolder(record.path));
  return [...own, ...external].flatMap((item) => {
    try {
      const { size, newest } = inspect(item.path);
      // Per i download conta quando sono finiti, a meno che non siano stati modificati dopo.
      const since = item.external ? newest : Math.max(newest, item.finishedAt ?? 0);
      return now - since >= days * DAY_MS ? [{ id: item.id, name: item.name, size, external: !!item.external }] : [];
    } catch {
      return []; // non c'è più o non si legge
    }
  });
}

export const cleanupDue = (lastCleanup, now = Date.now()) => now - lastCleanup >= WEEK_MS;
