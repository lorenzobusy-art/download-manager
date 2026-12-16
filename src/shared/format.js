// format.js
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B','KB','MB','GB','TB'];
  let i = 0;
  let val = n;
  while (val >= 1024 && i < units.length-1) {
    val /= 1024;
    i++;
  }
  const rounded = Math.round(val * 10) / 10;
  const formatted = Number.isInteger(rounded) ? String(Math.round(rounded)) : rounded.toFixed(1);
  return `${formatted.replace('.', ',')} ${units[i]}`;
}

export function formatSpeed(bytesPerSecond) {
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatDuration(seconds) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const sec = Math.floor(seconds);
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) {
    const minutes = Math.floor(sec / 60);
    const remaining = sec % 60;
    return `${minutes} min ${String(remaining).padStart(2,'0')} s`;
  }
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  return `${hours} h ${String(minutes).padStart(2,'0')} min`;
}

export function percent(completed, total) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const p = Math.floor((completed / total) * 100);
  if (!Number.isFinite(p) || p < 0) return 0;
  return p > 100 ? 100 : p;
}

export function remainingSeconds(completed, total, speed) {
  if (speed <= 0 || total <= 0) return null;
  return (total - completed) / speed;
}
