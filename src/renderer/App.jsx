import { useEffect, useRef, useState } from 'react';
import { formatBytes, formatDuration, formatSpeed, percent, remainingSeconds } from '../shared/format.js';
import SceneryFolders from './SceneryFolders.jsx';
import Sparkline from './Sparkline.jsx';
import Wizard from './Wizard.jsx';

const UPDATE_TEXT = {
  off: 'Disponibile nella versione installata.',
  idle: '',
  checking: 'Controllo in corso…',
  downloading: 'Scarico la versione nuova…',
  ready: 'Versione nuova pronta.',
  available: 'C’è una versione nuova da scaricare.',
  none: 'È la versione più recente.',
  error: 'Controllo non riuscito. Riprova più tardi.',
};

const LABELS = { active: 'In download', queued: 'In coda', paused: 'In pausa', complete: 'Completato', error: 'Errore' };

const FILTERS = [
  { key: 'all', label: 'Tutti', match: () => true },
  // 'done' comprende anche i file della cartella non passati dall'app.
  { key: 'running', label: 'In corso', match: (item) => item.status !== 'complete' },
  { key: 'done', label: 'Completati', match: (item) => item.status === 'complete' },
];

function Check({ item, selected, onSelect }) {
  return <input type="checkbox" className="check" aria-label={`Seleziona ${item.name}`} checked={selected} onChange={() => {}} onClick={(event) => onSelect(item.id, event.shiftKey)} />;
}

/** Un file della cartella che non è passato dall'app: niente dati di download. */
function ExternalItem({ item, run, onRemove, selected, onSelect }) {
  return (
    <li className={selected ? 'card external selected' : 'card external'}>
      <div className="card-head">
        <Check item={item} selected={selected} onSelect={onSelect} />
        <span className="name" title={item.path}>{item.name}</span>
        <span className="meta">{item.folder ? 'Cartella' : formatBytes(item.size)} · {new Date(item.modified).toLocaleDateString('it-IT')}</span>
      </div>
      <div className="actions">
        <button onClick={() => run(window.api.open(item.id))}>Apri</button>
        <button onClick={() => run(window.api.reveal(item.id))}>Mostra nella cartella</button>
        <button className="danger" onClick={() => onRemove(item)}>Elimina</button>
      </div>
    </li>
  );
}

function Download({ item, run, onRemove, selected, onSelect }) {
  const done = item.status === 'complete';
  const value = done ? 100 : percent(item.completed, item.total);
  const remaining = remainingSeconds(item.completed, item.total, item.speed);

  return (
    <li className={`card ${item.status}${selected ? ' selected' : ''}`}>
      <div className="card-head">
        <Check item={item} selected={selected} onSelect={onSelect} />
        <span className="name" title={item.path ?? item.url ?? item.name}>{item.name}</span>
        <span className="badge">{item.fetchingInfo && item.status === 'active' ? 'Cerco il torrent' : LABELS[item.status]}</span>
      </div>

      <div className="progress-row">
        <div className="progress" role="progressbar" aria-label={item.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
          <div className="fill" style={{ width: `${value}%` }} />
        </div>
        <span className="percent">{item.total > 0 || done ? `${value}%` : '—'}</span>
      </div>

      <dl className="stats">
        <div>
          <dt>Dimensione</dt>
          <dd>{done ? formatBytes(item.total) : `${formatBytes(item.completed)} di ${item.total ? formatBytes(item.total) : '?'}`}</dd>
        </div>
        <div>
          <dt>Velocità</dt>
          <dd>{item.status === 'active' ? formatSpeed(item.speed) : '—'}</dd>
        </div>
        <div>
          <dt>Tempo</dt>
          <dd>{formatDuration(item.activeMs / 1000)}</dd>
        </div>
        <div>
          <dt>Rimanente</dt>
          <dd>{item.status === 'active' ? formatDuration(remaining) : '—'}</dd>
        </div>
        {item.kind === 'torrent' && (
          <div>
            <dt>Fonti</dt>
            <dd>{item.status === 'active' ? `${item.peers} (${item.seeders} complete)` : '—'}</dd>
          </div>
        )}
      </dl>

      {item.error && <p className="error-text">{item.error}</p>}

      <div className="actions">
        {(item.status === 'active' || item.status === 'queued') && <button onClick={() => run(window.api.pause(item.id))}>Pausa</button>}
        {item.status === 'paused' && <button onClick={() => run(window.api.resume(item.id))}>Riprendi</button>}
        {item.status === 'error' && <button onClick={() => run(window.api.resume(item.id))}>Riprova</button>}
        {done && <button onClick={() => run(window.api.open(item.id))}>Apri</button>}
        <button onClick={() => run(window.api.reveal(item.id))}>Mostra nella cartella</button>
        <button className="danger" onClick={() => onRemove(item)}>Elimina</button>
      </div>
    </li>
  );
}

function RemoveDialog({ items, all, onClose, onConfirm }) {
  const ref = useRef(null);
  const [sure, setSure] = useState(false);
  useEffect(() => ref.current.showModal(), []);

  const others = items.filter((item) => item.external).length;
  const running = items.filter((item) => item.status !== 'complete' && item.status !== 'error').length;
  const one = items.length === 1;

  return (
    <dialog ref={ref} onClose={onClose}>
      <h2>{one ? 'Eliminare questo elemento?' : `Eliminare ${all ? 'tutto: ' : ''}${items.length} elementi?`}</h2>
      <p className="name">{one ? items[0].name : items.slice(0, 3).map((item) => item.name).join(', ') + (items.length > 3 ? '…' : '')}</p>
      {others > 0 && <p className="warning">{one ? 'Non è stato scaricato dall’app.' : `${others} non sono stati scaricati dall’app.`}</p>}
      {running > 0 && <p className="warning">{running === 1 && one ? 'Il download verrà interrotto.' : `${running} download in corso verranno interrotti.`}</p>}
      {sure && <p className="warning" role="alert">L’eliminazione definitiva non si può annullare.</p>}
      <div className="actions">
        <button autoFocus onClick={onClose}>Annulla</button>
        {others === 0 && <button onClick={() => onConfirm('list')}>Togli solo dall’elenco</button>}
        <button onClick={() => onConfirm('trash')}>Sposta nel Cestino</button>
        <button className={sure ? 'danger solid' : 'danger'} onClick={() => (sure ? onConfirm('permanent') : setSure(true))}>
          {sure ? 'Conferma: elimina per sempre' : 'Elimina definitivamente'}
        </button>
      </div>
    </dialog>
  );
}

const SELECTS = [
  { key: 'theme', label: 'Tema', options: [['system', 'Come il sistema'], ['light', 'Chiaro'], ['dark', 'Scuro']] },
  { key: 'floating', label: 'Barra fluttuante', options: [['downloads', 'Solo durante i download'], ['always', 'Sempre'], ['never', 'Mai']] },
];

const SWITCHES = [
  ['floatingLocked', 'Blocca la barra dove l’ho messa'],
  ['notifications', 'Notifiche all’avvio e alla fine'],
  ['sound', 'Suono con le notifiche'],
  ['openFolder', 'Apri la cartella a download finito'],
  ['autoExtract', 'Chiedi di estrarre gli archivi (zip, rar, 7z…)'],
  ['openAtLogin', 'Avvia all’accensione del computer'],
  ['weeklyCleanup', 'Pulizia settimanale della cartella (chiede conferma)'],
];

function CleanupSetting({ days, run }) {
  const [text, setText] = useState(String(days));
  useEffect(() => setText(String(days)), [days]);

  // Si applica quando si esce dal campo o con Invio, non a ogni cifra digitata.
  const apply = async () => {
    const value = Number(text);
    if (!Number.isInteger(value) || value < 0 || value > 3650 || value === days) {
      setText(String(days));
      return;
    }
    await run(window.api.updateSettings({ cleanupDays: value }));
  };

  return (
    <>
      <label className="setting">
        <span>Proponi ciò che è più vecchio di (giorni)</span>
        <input type="number" min="0" max="3650" value={text} onChange={(event) => setText(event.target.value)} onBlur={apply} onKeyDown={(event) => event.key === 'Enter' && apply()} />
      </label>
      <p className="hint">0 = tutto. Vale anche per i file non scaricati dall’app; i download in corso restano.</p>
      <div className="setting">
        <span>Pulizia adesso</span>
        <button onClick={() => run(window.api.cleanNow())}>Pulisci ora</button>
      </div>
    </>
  );
}

function SettingsDialog({ state, run, onClose, onWizard }) {
  const ref = useRef(null);
  useEffect(() => ref.current.showModal(), []);
  const set = (key, value) => run(window.api.updateSettings({ [key]: value }));

  return (
    <dialog ref={ref} onClose={onClose}>
      <h2>Impostazioni</h2>
      <div className="setting">
        <span>Cartella di download</span>
        <button onClick={() => run(window.api.chooseFolder())}>Cambia</button>
      </div>
      <p className="hint">{state.downloadDir}</p>
      <SceneryFolders folders={state.settings.sceneryFolders} run={run} />
      {SELECTS.map((entry) => (
        <label className="setting" key={entry.key}>
          <span>{entry.label}</span>
          <select value={state.settings[entry.key]} onChange={(event) => set(entry.key, event.target.value)}>
            {entry.options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      ))}
      <label className="setting">
        <span>Download contemporanei</span>
        <select value={state.settings.maxDownloads} onChange={(event) => set('maxDownloads', Number(event.target.value))}>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
        </select>
      </label>
      <p className="hint">Gli altri restano in coda e partono da soli quando si libera un posto.</p>
      {SWITCHES.map(([key, text]) => (
        <label className="setting" key={key}>
          <span>{text}</span>
          <input type="checkbox" checked={state.settings[key]} disabled={key === 'sound' && !state.settings.notifications} onChange={(event) => set(key, event.target.checked)} />
        </label>
      ))}
      <CleanupSetting days={state.settings.cleanupDays} run={run} />
      <div className="setting">
        <span>Estensione per Chrome ed Edge</span>
        <button onClick={() => run(window.api.openExtensionFolder())}>Apri cartella</button>
      </div>
      <div className="setting">
        <span>Procedura guidata iniziale</span>
        <button onClick={onWizard}>Rivedi</button>
      </div>
      <div className="setting">
        <span>Versione {state.version}</span>
        {['ready', 'available'].includes(state.update.status)
          ? <button onClick={() => run(window.api.installUpdate())}>{state.update.status === 'ready' ? 'Riavvia e aggiorna' : 'Scarica'}</button>
          : <button disabled={state.update.status === 'off'} onClick={() => run(window.api.checkUpdates())}>Cerca aggiornamenti</button>}
      </div>
      <p className="hint" role="status">{UPDATE_TEXT[state.update.status]}</p>
      <div className="actions">
        <button autoFocus onClick={onClose}>Chiudi</button>
      </div>
    </dialog>
  );
}

export default function App() {
  const [state, setState] = useState(null);
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState(null);
  const [filter, setFilter] = useState('all');
  const [removing, setRemoving] = useState(null);
  const [adding, setAdding] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [replay, setReplay] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const anchor = useRef(null);

  useEffect(() => {
    const unsubscribe = window.api.onState(setState);
    window.api.getState().then(setState);
    return unsubscribe;
  }, []);

  if (!state) return null;

  const run = async (request) => {
    const { error } = await request;
    setMessage(error);
    return !error;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!url.trim() || adding) return;
    setAdding(true);
    if (await run(window.api.add(url))) setUrl('');
    setAdding(false);
  };

  const confirmRemove = (mode) => {
    run(window.api.remove(removing.items.map((item) => item.id), mode));
    setRemoving(null);
    setPicked(new Set());
  };

  const everything = [...state.downloads, ...state.external];
  const visible = everything.filter(FILTERS.find((entry) => entry.key === filter).match);
  // Si agisce solo su ciò che si vede.
  const selected = visible.filter((item) => picked.has(item.id));
  const ids = selected.map((item) => item.id);

  const select = (id, range) => {
    const next = new Set(picked);
    const on = !picked.has(id);
    const from = visible.findIndex((item) => item.id === anchor.current);
    const to = visible.findIndex((item) => item.id === id);
    const span = range && from >= 0 ? visible.slice(Math.min(from, to), Math.max(from, to) + 1) : [visible[to]];
    for (const item of span) {
      if (on) next.add(item.id);
      else next.delete(item.id);
    }
    anchor.current = id;
    setPicked(next);
  };

  const removeOne = (item) => setRemoving({ items: [item], all: false });
  const totalSpeed = state.downloads.reduce((sum, item) => sum + item.speed, 0);

  const drop = async (event) => {
    event.preventDefault();
    for (const file of event.dataTransfer.files) await run(window.api.addDroppedFile(file));
  };

  return (
    <div className="app" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
      <header>
        <div className="title-row">
          <h1>Download Manager</h1>
          <div className="title-side">
            <div className="speed-chart" title={`Ultimo minuto · picco ${formatSpeed(Math.max(0, ...state.speedHistory))}`}>
              <Sparkline values={state.speedHistory} />
              <span className="total-speed">↓ {formatSpeed(totalSpeed)}</span>
            </div>
            <button onClick={() => setShowSettings(true)}>Impostazioni</button>
          </div>
        </div>

        <form onSubmit={submit}>
          <input aria-label="Indirizzo da scaricare" placeholder="Incolla un indirizzo o un link magnet" value={url} onChange={(event) => setUrl(event.target.value)} autoFocus />
          <button className="primary" disabled={!url.trim() || adding}>Scarica</button>
          <button type="button" onClick={() => run(window.api.chooseTorrent())}>Apri .torrent</button>
        </form>

        <div className="folder">
          <span>Salva in</span>
          <span className="path" title={state.downloadDir}>{state.downloadDir}</span>
          <button onClick={() => run(window.api.openFolder())}>Apri</button>
          <button onClick={() => run(window.api.chooseFolder())}>Cambia</button>
        </div>

        <nav>
          {FILTERS.map((entry) => (
            <button key={entry.key} className={filter === entry.key ? 'tab selected' : 'tab'} onClick={() => setFilter(entry.key)}>
              {entry.label} <span>{everything.filter(entry.match).length}</span>
            </button>
          ))}
          <button className="danger delete-all" disabled={visible.length === 0} onClick={() => setRemoving({ items: visible, all: true })}>Elimina tutto</button>
        </nav>
      </header>

      {['ready', 'available'].includes(state.update.status) && (
        <div className="banner update" role="status">
          <span>{state.update.status === 'ready' ? 'È pronta' : 'È uscita'} la versione {state.update.version}.</span>
          <button onClick={() => run(window.api.installUpdate())}>{state.update.status === 'ready' ? 'Riavvia e aggiorna' : 'Scarica'}</button>
        </div>
      )}

      {(state.engineError || message) && (
        <div className="banner" role="alert">
          <span>{state.engineError ?? message}</span>
          {!state.engineError && <button onClick={() => setMessage(null)}>Chiudi</button>}
        </div>
      )}

      {visible.length > 0 && (
        <div className="selection">
          <label>
            <input type="checkbox" checked={selected.length === visible.length} onChange={() => setPicked(selected.length === visible.length ? new Set() : new Set(visible.map((item) => item.id)))} />
            {selected.length ? `${selected.length} selezionati` : 'Seleziona tutti'}
          </label>
          {selected.length > 0 && (
            <>
              <button onClick={() => run(window.api.transfer(ids, false))}>Copia in…</button>
              <button onClick={() => run(window.api.transfer(ids, true))}>Sposta in…</button>
              <button className="danger" onClick={() => setRemoving({ items: selected, all: false })}>Elimina</button>
            </>
          )}
        </div>
      )}

      {state.jobs.length > 0 && (
        <ul className="jobs" aria-live="polite">
          {state.jobs.map((job) => (
            <li key={job.id}>
              <span className="name">{job.done ? 'Fatto' : `${job.label}…`} {job.name}</span>
              <div className="progress-row">
                <div className={job.percent === null ? 'progress indeterminate' : 'progress'} role="progressbar" aria-label={job.name} aria-valuenow={job.percent ?? undefined}>
                  <div className="fill" style={{ width: job.percent === null ? undefined : `${job.percent}%` }} />
                </div>
                <span className="percent">{job.percent === null ? '—' : `${job.percent}%`}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <main>
        {visible.length === 0 ? (
          <p className="empty">Niente da mostrare.</p>
        ) : (
          <ul>
            {visible.map((item) => {
              const View = item.external ? ExternalItem : Download;
              return <View key={item.id} item={item} run={run} onRemove={removeOne} selected={picked.has(item.id)} onSelect={select} />;
            })}
          </ul>
        )}
      </main>

      {showSettings && <SettingsDialog state={state} run={run} onClose={() => setShowSettings(false)} onWizard={() => { setShowSettings(false); setReplay(true); }} />}
      {(replay || !state.settings.setupDone) && (
        <Wizard state={state} run={run} error={message} onClose={() => { setReplay(false); run(window.api.updateSettings({ setupDone: true })); }} />
      )}
      {removing && <RemoveDialog items={removing.items} all={removing.all} onClose={() => setRemoving(null)} onConfirm={confirmRemove} />}
    </div>
  );
}
