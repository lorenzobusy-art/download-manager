import fs from 'node:fs';
import path from 'node:path';

const RUNNING = new Set(['active', 'queued', 'paused']);

/** Primo doppione trovato, dal più certo al meno certo, oppure null. */
export function findDuplicate({ url, name, size }, records, dir) {
  const wanted = name ? path.basename(name) : '';
  const present = (record) => record.status === 'complete' && record.path && fs.existsSync(record.path);

  const running = records.find((record) => record.url === url && RUNNING.has(record.status));
  if (running) return { reason: 'running', path: running.path };

  const sameAddress = records.find((record) => record.url === url && present(record));
  if (sameAddress) return { reason: 'url', path: sameAddress.path };
  if (!wanted) return null;

  const target = path.join(dir, wanted);
  const stats = fs.statSync(target, { throwIfNoEntry: false });
  if (stats?.isFile() && (!size || stats.size === size)) return { reason: 'file', path: target };

  if (!(size > 0)) return null;
  const twin = records.find((record) => record.name?.toLowerCase() === wanted.toLowerCase() && record.total === size && present(record));
  return twin ? { reason: 'downloaded', path: twin.path } : null;
}
