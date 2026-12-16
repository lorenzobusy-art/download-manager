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
    .filter((item) => !item.pending && ['active', 'queued', 'paused'].includes(item.status))
    .map((item) => ({
      id: item.id,
      controls: true, // pausa, ripresa e stop: solo i download
      status: item.status,
      name: item.name,
      percent: item.total > 0 ? percent(item.completed, item.total) : null,
      indeterminate: false,
      detail: item.status === 'paused' ? 'In pausa'
        : item.status === 'queued' ? 'In coda'
        : item.fetchingInfo ? 'Cerco il torrent'
          : `↓ ${formatSpeed(item.speed)} · rimanente ${formatDuration(remainingSeconds(item.completed, item.total, item.speed))}`,
    }));
  return [...working, ...running];
}
