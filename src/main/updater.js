import updater from 'electron-updater';

export const RELEASES_URL = 'https://github.com/lorenzobusy-art/download-manager/releases/latest';
const EVERY_MS = 6 * 60 * 60 * 1000;

/** Scarica da GitHub le versioni nuove; si installano al riavvio dell'app. */
export function startUpdates({ enabled, onChange }) {
  const state = { status: enabled ? 'idle' : 'off', version: null };
  if (!enabled) return { state, check() {}, install() {} };
  const { autoUpdater } = updater;
  // Senza firma di Apple il Mac rifiuta gli aggiornamenti automatici: si avvisa soltanto.
  const manual = process.platform === 'darwin';
  if (manual) Object.assign(autoUpdater, { autoDownload: false, autoInstallOnAppQuit: false });
  const set = (status, version = state.version) => {
    // Una versione già scaricata resta pronta anche se un controllo successivo fallisce.
    if (['ready', 'available'].includes(state.status) && status !== state.status) return;
    Object.assign(state, { status, version });
    onChange(state);
  };
  autoUpdater.on('checking-for-update', () => set('checking'));
  autoUpdater.on('update-available', (info) => set(manual ? 'available' : 'downloading', info.version));
  autoUpdater.on('update-not-available', () => set('none'));
  autoUpdater.on('update-downloaded', (info) => set('ready', info.version));
  autoUpdater.on('error', (error) => {
    console.error(error);
    set('error');
  });
  const check = () => { autoUpdater.checkForUpdates().catch(() => {}); };
  check();
  setInterval(check, EVERY_MS).unref();
  return { state, check, install: () => autoUpdater.quitAndInstall(true, true) };
}
