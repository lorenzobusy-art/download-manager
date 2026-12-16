import { formatDuration, formatSpeed, percent, remainingSeconds } from './format.js';

export const FLOAT_ROWS = 6;

/** Una riga per ogni cosa in corso: estrazioni, spostamenti e download. */
export function activities(downloads, jobs = []) {
  const working = jobs.map((job) => ({
    id: `job-${job.id}`,
    name: job.name,
    percent: job.percent,
    indeterminate: job.percent === null,
    detail: job.done ? 'Fatto' : `${job.label}…`,
  }));
  const running = downloads
    .filter((item) => !item.pending && (item.status === 'active' || item.status === 'queued'))
    .map((item) => ({
      id: item.id,
      name: item.name,
      percent: item.total > 0 ? percent(item.completed, item.total) : null,
      indeterminate: false,
      detail: item.status === 'queued' ? 'In coda'
        : item.fetchingInfo ? 'Cerco il torrent'
          : `↓ ${formatSpeed(item.speed)} · rimanente ${formatDuration(remainingSeconds(item.completed, item.total, item.speed))}`,
    }));
  return [...working, ...running];
}
