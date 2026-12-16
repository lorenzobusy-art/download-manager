import { readJson, writeJson } from './json-file.js';

const CHOICES = {
  theme: ['system', 'light', 'dark'],
  floating: ['downloads', 'always', 'never'],
};
const FLAGS = ['notifications', 'sound', 'floatingLocked', 'openFolder', 'autoExtract', 'weeklyCleanup', 'setupDone'];

export const DEFAULTS = {
  theme: 'system',
  floating: 'downloads',
  floatingLocked: false,
  floatingPosition: null,
  maxDownloads: 5, // quanti insieme; gli altri restano in coda
  setupDone: false, // la procedura guidata è già stata vista
  notifications: true,
  sound: true,
  sceneryFolders: [], // si scelgono solo con la finestra di selezione
  openFolder: true, // apre la cartella a download finito
  autoExtract: false, // propone di estrarre gli archivi
  weeklyCleanup: true, // una volta a settimana, sempre chiedendo conferma
  cleanupDays: 7, // si propone ciò che è più vecchio di questi giorni (0 = tutto)
  lastCleanup: 0,
};

export class Settings {
  constructor(file, defaults) {
    this.file = file;
    const saved = readJson(file, {});
    // Prima della 0.3.0 "0 giorni" voleva dire pulizia spenta, ora vorrebbe dire "tutto".
    if (!('lastCleanup' in saved) && saved.cleanupDays === 0) delete saved.cleanupDays;
    this.values = { ...DEFAULTS, ...defaults, ...saved };
    // Fino alla 0.7.0 la cartella scenari era una sola.
    if (saved.sceneryFolder && !saved.sceneryFolders) this.values.sceneryFolders = [saved.sceneryFolder];
    delete this.values.sceneryFolder;
  }

  /** Modifiche chieste dall'interfaccia: passano solo valori previsti. */
  update(patch) {
    for (const [key, value] of Object.entries(patch ?? {})) {
      const valid = CHOICES[key]?.includes(value) || (FLAGS.includes(key) && typeof value === 'boolean')
        || (key === 'maxDownloads' && Number.isInteger(value) && value >= 1 && value <= 10)
        || (key === 'cleanupDays' && Number.isInteger(value) && value >= 0 && value <= 3650);
      if (valid) this.values[key] = value;
    }
    this.save();
  }

  set(key, value) {
    this.values[key] = value;
    this.save();
  }

  save() {
    writeJson(this.file, this.values);
  }
}

/** Riporta la barra dentro uno schermo se la posizione salvata non è più visibile. */
export function floatingPosition(saved, size, workAreas) {
  const visible = saved && workAreas.some((area) => saved.x >= area.x && saved.y >= area.y
    && saved.x + size.width <= area.x + area.width && saved.y + size.height <= area.y + area.height);
  if (visible) return saved;
  const [main] = workAreas;
  return { x: main.x + main.width - size.width - 16, y: main.y + main.height - size.height - 16 };
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
const inLowerHalf = (y, height, area) => y + height / 2 > area.y + area.height / 2;

/**
 * La barra cresce con le righe: nella metà bassa dello schermo resta fermo il
 * bordo inferiore, in quella alta il superiore. `saved` è la posizione a una riga.
 */
export function floatingBounds(saved, base, height, area) {
  const y = inLowerHalf(saved.y, base.height, area) ? saved.y + base.height - height : saved.y;
  return { x: saved.x, y: clamp(y, area.y, area.y + area.height - height), width: base.width, height };
}

/** L'inverso, dopo che l'utente ha trascinato la barra. */
export function floatingAnchor(bounds, base, area) {
  const y = inLowerHalf(bounds.y, bounds.height, area) ? bounds.y + bounds.height - base.height : bounds.y;
  return { x: bounds.x, y };
}
