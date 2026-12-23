import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, screen, shell, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aria2 } from './aria2.js';
import { startBridge } from './bridge.js';
import { cleanupCandidates, cleanupDue } from './cleanup.js';
import { DownloadManager, parseDownloadUrl } from './downloads.js';
import { createWatcher } from './events.js';
import { archivesOf, extract, findSevenZip, partsOf } from './extract.js';
import { listExternal, removeFile, transfer } from './folder.js';
import { probe } from './probe.js';
import { installScenery } from './scenery.js';
import { floatingAnchor, floatingBounds, floatingPosition, Settings } from './settings.js';
import { RELEASES_URL, startUpdates } from './updater.js';
import { formatBytes } from '../shared/format.js';
import { activities, FLOAT_ROWS } from '../shared/summary.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const POLL_MS = 500;
const SCAN_MS = 2000;
const CLEANUP_MS = 60 * 60 * 1000;
const FLOAT_SIZE = { width: 340, height: 96 }; // con una riga
const FLOAT_ROW = 46;
const SAMPLE_MS = 1000;
const SAMPLES = 60;
const isMac = process.platform === 'darwin';
// Avviata all'accensione resta nascosta. Su Mac lo si sa dal sistema, non dagli argomenti.
let startHidden = process.argv.includes('--hidden');
const loginItem = isMac ? {} : { path: process.execPath, args: app.isPackaged ? ['--hidden'] : [`"${root}"`, '--hidden'] };

let window = null;
let engine = null;
let manager = null;
let store = null;
let settings = null; // i valori dentro store
let floatWindow = null;
let floatDismissed = false;
let openAtLogin = false; // letto da Windows all'avvio e dopo ogni modifica
let watcher = null;
let cleanupTimer = null;
let cleaning = false;
// Estrazioni e spostamenti in corso, mostrati nel riquadro e nella finestra.
const jobs = new Map();
let jobCounter = 0;
let speedHistory = []; // un campione al secondo, per i grafici
let speeds = {}; // lo stesso, per ogni download in corso
// Messi in pausa adesso: il riquadro resta, così si possono far ripartire.
const pausedNow = new Set();
let sampledAt = 0;
let extensionSeen = false;
let updates = null;
let scan = { at: 0, items: [] };
const notifications = new Set();
let timer = null;
let quitting = false;
let tray = null;
let bridge = null;
let bridgeError = null;
// Link magnet e file .torrent ricevuti dal sistema prima che l'app sia pronta.
const waitingItems = [];

/** Estrae da una riga di comando i link magnet e i file .torrent. */
function itemsFromArgs(argv, cwd) {
  return argv.slice(1).flatMap((arg) => {
    if (/^magnet:/i.test(arg)) return [arg];
    if (!/\.torrent$/i.test(arg)) return [];
    const file = path.resolve(cwd, arg);
    return fs.existsSync(file) ? [file] : [];
  });
}

async function openItems(items) {
  for (const item of items) {
    try {
      if (/^magnet:/i.test(item)) await manager.add(item, settings.downloadDir);
      else await manager.addTorrentFile(item, settings.downloadDir);
    } catch (error) {
      messageBox({ message: error.message });
    }
  }
  publish();
}

function aria2Binary() {
  const base = app.isPackaged ? process.resourcesPath : path.join(root, 'resources');
  return path.join(base, 'bin', `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'aria2c.exe' : 'aria2c');
}

const trash = (file) => shell.trashItem(file);

const shippedExtension = () => (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(root, 'extension'));

/**
 * Chrome carica l'estensione da una cartella: se è quella dell'installazione, ogni
 * aggiornamento dell'app la cancella e la ricrea mentre Chrome è aperto. Ne teniamo
 * una copia stabile nei dati dell'app, aggiornata file per file senza mai cancellarla.
 */
function syncExtension() {
  const from = shippedExtension();
  const to = path.join(app.getPath('userData'), 'extension');
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const source = path.join(from, name);
    const target = path.join(to, name);
    if (!fs.existsSync(target) || !fs.readFileSync(source).equals(fs.readFileSync(target))) fs.copyFileSync(source, target);
  }
  for (const name of fs.readdirSync(to)) if (!fs.existsSync(path.join(from, name))) fs.rmSync(path.join(to, name), { force: true });
  return to;
}

/** I file della cartella non passati dall'app, riletti ogni tanto. */
function external() {
  if (Date.now() - scan.at >= SCAN_MS) scan = { at: Date.now(), items: listExternal(settings.downloadDir, manager.list()) };
  return scan.items;
}

const rescan = () => { scan.at = 0; };

function snapshot() {
  const downloads = manager.list();
  const tracked = new Set(downloads.map((item) => item.path?.toLowerCase()));
  return {
    platform: process.platform,
    downloads,
    jobs: [...jobs.values()],
    speedHistory,
    speeds,
    extensionSeen,
    sevenZip: !!findSevenZip(),
    version: app.getVersion(),
    update: { ...updates?.state },
    external: external().filter((item) => !tracked.has(item.path.toLowerCase())),
    downloadDir: settings.downloadDir,
    settings: {
      theme: settings.theme,
      setupDone: settings.setupDone,
      floating: settings.floating,
      maxDownloads: settings.maxDownloads,
      floatingLocked: settings.floatingLocked,
      notifications: settings.notifications,
      sound: settings.sound,
      openFolder: settings.openFolder,
      sceneryFolders: settings.sceneryFolders,
      autoExtract: settings.autoExtract,
      weeklyCleanup: settings.weeklyCleanup,
      cleanupDays: settings.cleanupDays,
      openAtLogin,
    },
    engineError: engine.running ? bridgeError : 'Il motore di download si è fermato. Riavvia l’app.',
  };
}

function publish() {
  if (quitting) return;
  const state = snapshot();
  for (const event of watcher(state.downloads)) announce(event);
  syncFloating(state.downloads);
  for (const target of [window, floatWindow]) {
    if (target && !target.isDestroyed()) target.webContents.send('state', state);
  }
}

/** Notifica di sistema; il suono è quello di sistema delle notifiche. */
function announce({ type, item }) {
  if (type === 'started') floatDismissed = false;
  if (type === 'finished') queueAfterDownload(item);
  if (!settings.notifications || !Notification.isSupported()) return;
  const title = { started: 'Download avviato', finished: 'Download completato', failed: 'Download non riuscito' }[type];
  const body = type === 'failed' && item.error ? `${item.name}\n${item.error}` : item.name;
  const notification = new Notification({ title, body, silent: !settings.sound, icon: path.join(root, 'resources', 'icon.png') });
  notifications.add(notification); // senza riferimento il clic andrebbe perso
  const forget = () => notifications.delete(notification);
  notification.on('close', forget);
  notification.on('click', () => {
    forget();
    if (type === 'finished' && item.path && fs.existsSync(item.path)) shell.showItemInFolder(item.path);
    else showWindow();
  });
  notification.show();
}

function createFloating() {
  const areas = [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((display) => display.workArea);
  floatWindow = new BrowserWindow({
    ...FLOAT_SIZE,
    ...floatingPosition(settings.floatingPosition, FLOAT_SIZE, areas),
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Download in corso',
    webPreferences: webPreferences(),
  });
  floatWindow.setAlwaysOnTop(true, 'floating');
  // Su Mac la barra resta visibile cambiando scrivania e sopra le app a tutto schermo.
  if (isMac) floatWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  floatWindow.on('moved', () => {
    const bounds = floatWindow.getBounds();
    store.set('floatingPosition', floatingAnchor(bounds, FLOAT_SIZE, screen.getDisplayMatching(bounds).workArea));
  });
  floatWindow.on('closed', () => { floatWindow = null; });
  harden(floatWindow);
  floatWindow.loadFile(path.join(root, 'dist', 'renderer', 'index.html'), { hash: 'float' });
  floatWindow.once('ready-to-show', () => publish());
}

/** Una riga per attività: la finestra si allunga e si accorcia di conseguenza. */
function resizeFloating(downloads) {
  if (!floatWindow || floatWindow.isDestroyed()) return;
  const count = activities(downloads, [...jobs.values()]).length;
  const height = FLOAT_SIZE.height + (Math.min(Math.max(count, 1), FLOAT_ROWS) - 1) * FLOAT_ROW + (count > FLOAT_ROWS ? 18 : 0);
  const bounds = floatWindow.getBounds();
  if (bounds.height === height) return;
  const saved = floatingAnchor(bounds, FLOAT_SIZE, screen.getDisplayMatching(bounds).workArea);
  floatWindow.setResizable(true);
  floatWindow.setBounds(floatingBounds(saved, FLOAT_SIZE, height, screen.getDisplayMatching(bounds).workArea));
  floatWindow.setResizable(false);
}

function syncFloating(downloads) {
  const busy = downloads.some((item) => !item.pending && (item.status === 'active' || item.status === 'queued'
    || (item.status === 'paused' && pausedNow.has(item.id))));
  // Durante estrazioni e spostamenti compare sempre, per far vedere che sta lavorando.
  const wanted = !floatDismissed && (jobs.size > 0 || settings.floating === 'always' || (settings.floating === 'downloads' && busy));
  if (wanted && !floatWindow) createFloating();
  else if (floatWindow && !floatWindow.isDestroyed()) {
    if (wanted && !floatWindow.isVisible()) floatWindow.showInactive();
    if (!wanted && floatWindow.isVisible()) floatWindow.hide();
    if (wanted) resizeFloating(downloads);
  }
}

const REASONS = {
  running: 'È già tra i download in corso.',
  url: 'Hai già scaricato questo indirizzo.',
  file: 'Nella cartella c’è già un file con questo nome.',
  downloaded: 'Hai già scaricato un file con questo nome e questa dimensione.',
};

/** Messaggio in primo piano, senza aprire la finestra dell'app se è nascosta. */
async function messageBox(options) {
  const full = { type: 'warning', title: 'Download Manager', noLink: true, ...options };
  if (window.isVisible() && !window.isMinimized()) return dialog.showMessageBox(window, full);
  // Su Mac un messaggio legato a una finestra nascosta non si vedrebbe.
  if (isMac) {
    app.focus({ steal: true });
    return dialog.showMessageBox(full);
  }
  const owner = new BrowserWindow({ width: 1, height: 1, show: false, frame: false, skipTaskbar: true, alwaysOnTop: true });
  try {
    return await dialog.showMessageBox(owner, full);
  } finally {
    owner.destroy();
  }
}

async function ask(options) {
  const { response } = await messageBox({ cancelId: 1, defaultId: 1, ...options });
  return response === 0;
}

/**
 * Esegue un lavoro lungo mostrandone l'avanzamento. `work` riceve step(fase, percentuale);
 * se restituisce null il lavoro è stato annullato.
 */
async function withJob(name, label, work) {
  const job = { id: ++jobCounter, name, label, percent: null, done: false };
  const remove = () => {
    jobs.delete(job.id);
    publish();
  };
  jobs.set(job.id, job);
  floatDismissed = false;
  publish();
  try {
    const result = await work((phase, percent) => Object.assign(job, { label: phase, percent }));
    if (result === null) {
      remove();
      return result;
    }
    // Resta qualche secondo, così si vede anche un lavoro rapido.
    Object.assign(job, { label: 'Fatto', percent: 100, done: true });
    publish();
    setTimeout(remove, 4000);
    return result;
  } catch (error) {
    remove();
    throw error;
  }
}

/** Aggiunge una cartella scenari; restituisce quella scelta, o null se si annulla. */
async function addSceneryFolder() {
  const result = await dialog.showOpenDialog({
    title: 'Cartella degli scenari',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled) return null;
  const [folder] = result.filePaths;
  if (!settings.sceneryFolders.includes(folder)) store.set('sceneryFolders', [...settings.sceneryFolders, folder]);
  return folder;
}

/** In quale cartella installare: si chiede solo se ce n'è più di una. */
async function pickSceneryFolder(name) {
  const folders = settings.sceneryFolders;
  if (folders.length > 1) {
    const { response } = await messageBox({
      type: 'question',
      noLink: false, // pulsanti larghi, uno sotto l'altro: i percorsi si leggono
      message: `In quale cartella installare «${name}»?`,
      buttons: [...folders.map((folder) => folder.replaceAll('&', '&&')), 'Annulla'],
      cancelId: folders.length,
    });
    return folders[response] ?? null;
  }
  return fs.existsSync(folders[0] ?? '') ? folders[0] : addSceneryFolder();
}

/** Estrae gli archivi nella cartella scenari e li toglie dai download. */
async function installSceneries(item, archives) {
  const sceneryFolder = await pickSceneryFolder(item.name);
  if (!sceneryFolder) return;
  const installed = [];
  for (const archive of archives) {
    try {
      const targets = await withJob(path.basename(archive), 'Estrazione', (onStep) => installScenery(archive, sceneryFolder, {
        onStep,
        downloadDir: settings.downloadDir,
        trash,
        confirmReplace: (names) => ask({
          message: `Nella cartella scenari c’è già: ${names.join(', ')}`,
          detail: 'La versione attuale andrebbe nel Cestino.',
          buttons: ['Sostituisci', 'Annulla'],
        }),
      }));
      if (!targets) continue;
      installed.push(...targets);
      // Se l'archivio era il download, la voce esce dall'elenco (lo scenario non è più "un download").
      if (archive === item.path) await manager.remove(item.id);
    } catch (error) {
      await messageBox({ message: path.basename(archive), detail: error.message });
    }
  }
  rescan();
  publish();
  if (installed.length === 0) return;
  if (settings.notifications && Notification.isSupported()) {
    new Notification({ title: 'Scenario installato', body: installed.map((target) => path.basename(target)).join(', '), silent: !settings.sound }).show();
  }
  if (settings.openFolder) shell.showItemInFolder(installed[0]);
}

/** A download finito: propone di estrarre (se attivo) e apre la cartella. */
async function afterDownload(item) {
  // Un .torrent scaricato dal web serve solo ad avviare il suo contenuto.
  if (!item.path || (item.kind !== 'torrent' && /\.torrent$/i.test(item.path))) return;
  let extracted = null;
  const archives = settings.autoExtract ? archivesOf(item.path) : [];
  if (archives.length > 0) {
    const { response } = await messageBox({
      type: 'question',
      defaultId: 0,
      cancelId: 3,
      message: archives.length === 1 ? `Estrarre «${path.basename(archives[0])}»?` : `Estrarre i ${archives.length} archivi di «${item.name}»?`,
      detail: 'Il contenuto va in una cartella nuova. Ciò che viene eliminato è eliminato definitivamente, e solo se tutto riesce.\n\nScenario: viene spostato nella cartella scenari e tolto dai download.',
      buttons: ['Estrai', 'Estrai ed elimina l’archivio', 'È uno scenario: estrai e sposta', 'No'],
    });
    if (response === 2) return installSceneries(item, archives);
    if (response !== 3) {
      for (const archive of archives) {
        try {
          const parts = partsOf(archive);
          extracted = await withJob(path.basename(archive), 'Estrazione', async (step) => {
            const folder = await extract(archive, (percent) => step('Estrazione', percent));
            if (response === 1) {
              step('Pulizia dei download', null);
              for (const part of parts) await fs.promises.rm(part);
            }
            return folder;
          });
          if (response !== 1) continue;
          // Se l'archivio era il download, la voce ora indica la cartella estratta.
          if (archive === item.path) manager.relocate(item.id, extracted);
        } catch (error) {
          await messageBox({ message: path.basename(archive), detail: error.message });
        }
      }
      rescan();
    }
  }
  if (!settings.openFolder) return;
  if (extracted) await shell.openPath(extracted);
  else if (fs.existsSync(item.path)) shell.showItemInFolder(item.path);
}

/** Le domande di più download finiti insieme compaiono una alla volta. */
let finishedQueue = Promise.resolve();
function queueAfterDownload(item) {
  finishedQueue = finishedQueue.then(() => afterDownload(item)).catch((error) => console.error(error));
}

function confirmDuplicate(name, duplicate) {
  return ask({
    message: `Duplicato: ${name}`,
    detail: `${REASONS[duplicate.reason]}${duplicate.path ? `\n${duplicate.path}` : ''}\n\nUn file esistente non viene mai sovrascritto.`,
    buttons: ['Scarica comunque', 'Annulla'],
  });
}

/** Aggiunta da indirizzo incollato, con avviso se è un doppione. */
async function addAddress(text) {
  if (!/^\s*magnet:/i.test(String(text))) {
    const url = parseDownloadUrl(text);
    const candidate = await probe(url);
    const duplicate = manager.duplicateOf(candidate, settings.downloadDir);
    if (duplicate && !(await confirmDuplicate(candidate.name ?? url, duplicate))) return;
  }
  await manager.add(text, settings.downloadDir);
}

/** Propone cosa eliminare; senza un sì esplicito non tocca nulla. */
async function runCleanup({ manual = false } = {}) {
  if (cleaning || (!manual && (!settings.weeklyCleanup || !cleanupDue(settings.lastCleanup)))) return;
  cleaning = true;
  try {
    rescan();
    const found = cleanupCandidates(settings.downloadDir, manager.list(), external(), settings.cleanupDays);
    if (found.length === 0) {
      store.set('lastCleanup', Date.now());
      if (manual) await messageBox({ type: 'info', message: 'Non c’è niente da pulire.' });
      return;
    }
    const others = found.filter((item) => item.external).length;
    const listed = found.slice(0, 10).map((item) => item.name).join('\n');
    const size = formatBytes(found.reduce((sum, item) => sum + item.size, 0));
    const { response } = await messageBox({
      type: 'question',
      message: `Pulizia della cartella Download: ${found.length} elementi, ${size}`,
      detail: `${others ? `${others} non sono stati scaricati dall’app.\n\n` : ''}${listed}${found.length > 10 ? `\n… e altri ${found.length - 10}` : ''}`,
      buttons: ['Sposta nel Cestino', 'Elimina definitivamente', 'Non ora'],
      cancelId: 2,
      defaultId: 2,
    });
    let mode = ['trash', 'permanent', null][response];
    if (mode === 'permanent' && !(await ask({
      message: `Eliminare per sempre ${found.length} elementi?`,
      detail: 'Non si potranno recuperare.',
      buttons: ['Elimina per sempre', 'Annulla'],
    }))) mode = null;
    store.set('lastCleanup', Date.now());
    if (mode) await removeItems(found.map((item) => item.id), mode);
  } catch (error) {
    await messageBox({ message: error.message });
  } finally {
    cleaning = false;
    publish();
  }
}

const findItem = (id) => manager.list().find((item) => item.id === id) ?? external().find((item) => item.id === id);

/** mode: 'list' toglie solo dall'elenco, 'trash' nel Cestino, 'permanent' per sempre. */
async function removeItems(ids, mode) {
  if (!['list', 'trash', 'permanent'].includes(mode)) throw new Error('Operazione sconosciuta.');
  const failed = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const item = findItem(id);
    if (!item) continue;
    try {
      if (!item.external) await manager.remove(id, { deleteFile: mode !== 'list', permanent: mode === 'permanent' });
      else if (mode !== 'list') await removeFile(item.path, item.dir, { permanent: mode === 'permanent', trash });
    } catch (error) {
      failed.push(`${item.name}: ${error.message}`);
    }
  }
  rescan();
  if (failed.length > 0) throw new Error(`Non eliminati (${failed.length}). ${failed[0]}`);
}

/** Stop dal riquadro: il download si annulla e ciò che era stato scaricato si elimina. */
async function stopDownload(id) {
  const item = manager.list().find((entry) => entry.id === id);
  if (!item || item.status === 'complete') return;
  const yes = await ask({
    type: 'question',
    message: `Fermare «${item.name}»?`,
    detail: 'Il download viene annullato e la parte già scaricata eliminata.',
    buttons: ['Ferma ed elimina', 'Continua'],
  });
  // Mentre la domanda era aperta può essere finito: un file completo non si tocca.
  const now = manager.list().find((entry) => entry.id === id);
  if (!yes || !now || now.status === 'complete') return;
  pausedNow.delete(id);
  await manager.remove(id, { deleteFile: true, permanent: true });
  rescan();
}

async function transferItems(ids, move) {
  const items = (Array.isArray(ids) ? ids : []).map(findItem).filter(Boolean);
  const ready = items.filter((item) => item.status === 'complete' && item.path && fs.existsSync(item.path));
  if (ready.length === 0) throw new Error('Si possono copiare o spostare solo file già presenti e completi.');
  const result = await dialog.showOpenDialog(window, {
    title: move ? 'Sposta in…' : 'Copia in…',
    defaultPath: settings.downloadDir,
    buttonLabel: move ? 'Sposta qui' : 'Copia qui',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled) return;
  const failed = [];
  for (const item of ready) {
    try {
      const label = move ? 'Spostamento' : 'Copia';
      const target = await withJob(item.name, label, (step) => transfer(item.path, result.filePaths[0], { move, onProgress: (percent) => step(label, percent) }));
      if (move && !item.external) manager.relocate(item.id, target);
    } catch (error) {
      failed.push(`${item.name}: ${error.message}`);
    }
  }
  rescan();
  if (failed.length > 0) throw new Error(`Non riusciti (${failed.length}). ${failed[0]}`);
  if (ready.length < items.length) throw new Error('I download non completati sono stati saltati.');
}

/** Gli errori tornano all'interfaccia come testo leggibile. */
function handle(channel, action) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      await action(...args);
      publish();
      return { error: null };
    } catch (error) {
      return { error: error.message };
    }
  });
}

function registerHandlers() {
  ipcMain.handle('state:get', () => snapshot());
  handle('download:add', (url) => addAddress(url));
  handle('torrent:add', (file) => manager.addTorrentFile(String(file), settings.downloadDir));
  handle('torrent:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Apri un file torrent',
      filters: [{ name: 'Torrent', extensions: ['torrent'] }],
      properties: ['openFile', 'multiSelections'],
    });
    for (const file of result.filePaths) await manager.addTorrentFile(file, settings.downloadDir);
  });
  handle('download:pause', (id) => {
    pausedNow.add(id);
    return manager.pause(id);
  });
  handle('download:resume', (id) => {
    pausedNow.delete(id);
    return manager.resume(id);
  });
  handle('download:stop', (id) => stopDownload(id));
  handle('items:remove', (ids, mode) => removeItems(ids, mode));
  handle('items:transfer', (ids, move) => transferItems(ids, move === true));
  // Non si aspetta la risposta alla domanda: l'interfaccia resta libera.
  handle('cleanup:now', () => { runCleanup({ manual: true }); });
  handle('download:open', async (id) => {
    const file = findItem(id)?.path;
    if (!file || !fs.existsSync(file)) throw new Error('Il file non c’è più.');
    const problem = await shell.openPath(file);
    if (problem) throw new Error(problem);
  });
  handle('download:reveal', async (id) => {
    const item = findItem(id);
    if (item?.path && fs.existsSync(item.path)) shell.showItemInFolder(item.path);
    else if (item) await shell.openPath(item.dir);
  });

  handle('folder:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Cartella di download predefinita',
      defaultPath: settings.downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled) return;
    settings.downloadDir = result.filePaths[0];
    rescan();
    store.save();
  });
  handle('scenery:add', async () => { await addSceneryFolder(); });
  handle('scenery:remove', (folder) => {
    store.set('sceneryFolders', settings.sceneryFolders.filter((entry) => entry !== folder));
  });
  handle('settings:update', async (patch) => {
    store.update(patch);
    if (patch?.maxDownloads !== undefined) await engine.setLimit(settings.maxDownloads);
    nativeTheme.themeSource = settings.theme;
    if (typeof patch?.openAtLogin === 'boolean') {
      app.setLoginItemSettings({ ...loginItem, openAtLogin: patch.openAtLogin });
      openAtLogin = app.getLoginItemSettings(loginItem).openAtLogin;
    }
    if (patch?.floating) floatDismissed = false;
  });
  handle('link:sevenzip', () => shell.openExternal('https://www.7-zip.org/'));
  handle('update:check', () => { updates.check(); });
  handle('update:install', async () => {
    // Su Mac l'app non è firmata da Apple e non può aggiornarsi da sola: si apre la pagina.
    if (updates.state.status === 'available') return shell.openExternal(RELEASES_URL);
    if (updates.state.status !== 'ready') return;
    await shutDown();
    updates.install();
  });
  handle('float:dismiss', () => { floatDismissed = true; });
  handle('window:show', () => showWindow());
  handle('extension:reveal', async () => {
    const problem = await shell.openPath(syncExtension());
    if (problem) throw new Error(problem);
  });
  handle('folder:open', async () => {
    const problem = await shell.openPath(settings.downloadDir);
    if (problem) throw new Error(problem);
  });
}

/** Su Mac l'icona nel Dock c'è solo mentre la finestra è aperta. */
function showInDock(visible) {
  if (!isMac) return;
  if (visible) app.dock.show();
  else app.dock.hide();
}

function showWindow() {
  if (!window) return;
  showInDock(true);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  if (isMac) app.focus({ steal: true });
}

/** Su Mac senza menu non funzionerebbero Cmd+C, Cmd+V e Cmd+Q. */
const appMenu = () => (isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);

/** L'app resta vicino all'orologio (su Mac nella barra dei menu), così i browser la trovano sempre. */
function createTray() {
  // Su Mac un'icona "Template" prende il colore della barra dei menu, come le altre.
  tray = new Tray(path.join(root, 'resources', isMac ? 'trayTemplate.png' : 'icon.png'));
  tray.setToolTip('Download Manager');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Apri Download Manager', click: showWindow },
    { type: 'separator' },
    { label: 'Esci', click: () => app.quit() },
  ]));
  // Su Mac il clic apre già il menu.
  if (!isMac) tray.on('click', showWindow);
}

async function receiveFromBrowser(request) {
  const magnet = /^magnet:/i.test(String(request?.url));
  if (!magnet) {
    const url = parseDownloadUrl(request?.url);
    const name = request.filename || (await probe(url)).name;
    const duplicate = manager.duplicateOf({ url, name, size: request.size }, settings.downloadDir);
    if (duplicate) {
      // Si risponde subito, così il browser non scarica mentre aspettiamo la scelta.
      confirmDuplicate(name ?? url, duplicate)
        .then((yes) => yes && manager.addFromBrowser(request, settings.downloadDir).then(publish))
        // Il browser ha già annullato il suo download: va detto che il file non c'è.
        .catch((error) => messageBox({ message: 'Il download non è partito. Riprova dal sito.', detail: error.message }));
      return;
    }
  }
  try {
    await manager.addFromBrowser(request, settings.downloadDir);
  } catch (error) {
    // Un magnet il browser non saprebbe gestirlo: si avvisa qui.
    if (!magnet) throw error;
    messageBox({ message: error.message });
  }
  publish();
}

function webPreferences() {
  return {
    preload: path.join(root, 'src', 'preload', 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  };
}

function harden(target) {
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  target.webContents.on('will-navigate', (event) => event.preventDefault());
}

function createWindow() {
  window = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 640,
    minHeight: 420,
    title: 'Download Manager',
    show: !startHidden && waitingItems.length === 0,
    icon: path.join(root, 'resources', 'icon.png'),
    webPreferences: webPreferences(),
  });
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
    showInDock(false);
  });
  if (startHidden && waitingItems.length === 0) showInDock(false);
  harden(window);
  window.loadFile(path.join(root, 'dist', 'renderer', 'index.html'));
}

async function startUp() {
  const dataDir = app.getPath('userData');
  store = new Settings(path.join(dataDir, 'settings.json'), { downloadDir: app.getPath('downloads') });
  settings = store.values;
  nativeTheme.themeSource = settings.theme;
  const login = app.getLoginItemSettings(loginItem);
  openAtLogin = login.openAtLogin;
  if (isMac) startHidden = login.wasOpenedAtLogin;
  // Necessario perché Windows mostri le notifiche.
  app.setAppUserModelId(app.isPackaged ? 'it.buson.downloadmanager' : process.execPath);

  engine = new Aria2({ binary: aria2Binary(), workDir: path.join(dataDir, 'engine') });
  await engine.start();
  await engine.setLimit(settings.maxDownloads); // prima di ridargli i download in sospeso
  manager = new DownloadManager({
    engine,
    stateFile: path.join(dataDir, 'downloads.json'),
    trash,
  });
  await manager.restore();
  // Versione installata: i link magnet aprono l'app (non con un profilo di prova).
  if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setAsDefaultProtocolClient('magnet');
  // Ciò che c'era già non genera notifiche.
  watcher = createWatcher(manager.list());

  Menu.setApplicationMenu(appMenu());
  registerHandlers();
  syncExtension();
  createWindow();
  createTray();
  try {
    bridge = await startBridge({ extensionVersion: JSON.parse(fs.readFileSync(path.join(shippedExtension(), 'manifest.json'), 'utf8')).version, onDownload: receiveFromBrowser, onContact: () => { extensionSeen = true; } });
  } catch (error) {
    bridgeError = `Il collegamento con i browser non è attivo (${error.code ?? error.message}).`;
  }
  updates = startUpdates({
    enabled: app.isPackaged && !app.commandLine.hasSwitch('user-data-dir'),
    onChange: () => publish(),
  });
  timer = setInterval(async () => {
    if (engine.running) await manager.poll();
    if (Date.now() - sampledAt >= SAMPLE_MS) {
      sampledAt = Date.now();
      const speed = manager.list().reduce((sum, item) => sum + item.speed, 0);
      speedHistory = [...speedHistory, speed].slice(-SAMPLES);
      speeds = Object.fromEntries(manager.list()
        .filter((item) => item.status === 'active')
        .map((item) => [item.id, [...(speeds[item.id] ?? []), item.speed].slice(-SAMPLES)]));
    }
    publish();
  }, POLL_MS);
  // La prima pulizia viene proposta dopo una settimana, non appena installata.
  if (!settings.lastCleanup) store.set('lastCleanup', Date.now());
  await openItems(waitingItems.splice(0));
  runCleanup();
  cleanupTimer = setInterval(() => runCleanup(), CLEANUP_MS);
}

/** Ferma tutto salvando lo stato: prima di uscire o di installare un aggiornamento. */
async function shutDown() {
  quitting = true;
  clearInterval(timer);
  clearInterval(cleanupTimer);
  bridge?.close();
  if (engine.running) await manager.poll();
  manager.save();
  await engine.stop();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  waitingItems.push(...itemsFromArgs(process.argv, process.cwd()));

  app.on('second-instance', (_event, argv, cwd) => {
    const items = itemsFromArgs(argv, cwd);
    if (!window) {
      waitingItems.push(...items);
      return;
    }
    if (items.length === 0) showWindow();
    else openItems(items);
  });

  // Su Mac link magnet e file .torrent arrivano come eventi, non sulla riga di comando.
  const receive = (event, item) => {
    event.preventDefault();
    if (window) openItems([item]);
    else waitingItems.push(item);
  };
  app.on('open-url', (event, url) => { if (/^magnet:/i.test(url)) receive(event, url); });
  app.on('open-file', (event, file) => { if (/\.torrent$/i.test(file)) receive(event, file); });

  app.whenReady().then(startUp).catch((error) => {
    dialog.showErrorBox('Download Manager', error.message);
    app.exit(1);
  });

  app.on('activate', showWindow);

  app.on('before-quit', (event) => {
    if (quitting || !manager) return;
    event.preventDefault();
    shutDown().finally(() => app.exit(0));
  });
}
