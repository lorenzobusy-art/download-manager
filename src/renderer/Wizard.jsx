import { useEffect, useRef, useState } from 'react';
import SceneryFolders from './SceneryFolders.jsx';

function Option({ state, run, name, children }) {
  return (
    <label className="setting">
      <span>{children}</span>
      <input type="checkbox" checked={state.settings[name]} onChange={(event) => run(window.api.updateSettings({ [name]: event.target.checked }))} />
    </label>
  );
}

function Folder({ label, path, action }) {
  return (
    <>
      <div className="setting">
        <span>{label}</span>
        <button onClick={action}>{path ? 'Cambia' : 'Scegli'}</button>
      </div>
      <p className="hint">{path || 'Non ancora scelta.'}</p>
    </>
  );
}

const STEPS = [
  {
    title: 'Benvenuto',
    body: () => (
      <>
        <p>Download Manager raccoglie i tuoi download, mostra velocità e tempi e sistema i file quando hanno finito.</p>
        <p>In pochi passi scegli le cartelle e colleghi il browser. Tutto si può cambiare dopo in <b>Impostazioni</b>.</p>
      </>
    ),
  },
  {
    title: 'Dove salvare i download',
    body: ({ state, run }) => (
      <>
        <p>I file scaricati finiscono in questa cartella.</p>
        <Folder label="Cartella di download" path={state.downloadDir} action={() => run(window.api.chooseFolder())} />
      </>
    ),
  },
  {
    title: 'Scenari di Flight Simulator',
    body: ({ state, run }) => (
      <>
        <p>Solo se scarichi scenari: a download finito il pulsante <b>È uno scenario: estrai e sposta</b> li porta qui. {state.platform === 'darwin' ? <>Per X-Plane è la cartella <b>Custom Scenery</b>.</> : <>Per Flight Simulator è la cartella <b>Community</b>.</>}</p>
        <SceneryFolders folders={state.settings.sceneryFolders} run={run} />
        <p className="hint">Puoi aggiungerne più di una (per esempio MSFS 2020 e 2024). Se non ti serve, vai avanti.</p>
      </>
    ),
  },
  {
    title: 'Collegare il browser',
    body: ({ state, run }) => (
      <>
        <p>Con l’estensione, i download di Chrome o Edge passano da soli da qui.</p>
        <ol>
          <li>Nel browser apri <code>chrome://extensions</code> (oppure <code>edge://extensions</code>).</li>
          <li>Attiva la <b>Modalità sviluppatore</b>.</li>
          <li>Premi <b>Carica estensione non pacchettizzata</b> e scegli la cartella che si apre con il pulsante qui sotto.</li>
          <li>Clicca l’icona dell’estensione: deve dire <b>App collegata</b>.</li>
        </ol>
        {state.platform === 'darwin' && <p className="hint">Nella finestra di scelta del browser premi <b>Cmd+Maiusc+G</b> e incolla il percorso della cartella (in Finder: <b>Opzione+Cmd+C</b> per copiarlo).</p>}
        <div className="setting">
          <span className={state.extensionSeen ? 'ok' : 'hint-text'} role="status">{state.extensionSeen ? '✓ Estensione collegata' : 'In attesa dell’estensione…'}</span>
          <button onClick={() => run(window.api.openExtensionFolder())}>Apri cartella</button>
        </div>
      </>
    ),
  },
  {
    title: 'Archivi compressi',
    body: ({ state, run }) => (
      <>
        <p>A download finito l’app può chiederti se estrarre zip, rar e 7z.</p>
        <Option state={state} run={run} name="autoExtract">Chiedi di estrarre gli archivi</Option>
        {state.sevenZip ? <p className="ok">✓ 7-Zip è installato.</p> : (
          <div className="setting">
            <span>7-Zip non c’è: è consigliato (apre tutti i formati e mostra la percentuale).</span>
            <button onClick={() => run(window.api.openSevenZipSite())}>Scarica 7-Zip</button>
          </div>
        )}
      </>
    ),
  },
  {
    title: 'Come preferisci',
    body: ({ state, run }) => (
      <>
        <Option state={state} run={run} name="openAtLogin">Avvia all’accensione del computer (consigliato)</Option>
        <Option state={state} run={run} name="notifications">Notifiche</Option>
        <Option state={state} run={run} name="openFolder">Apri la cartella a download finito</Option>
        <Option state={state} run={run} name="weeklyCleanup">Pulizia settimanale (chiede sempre conferma)</Option>
      </>
    ),
  },
  {
    title: 'Tutto pronto',
    body: ({ state }) => (
      <>
        <p>Scarica dal browser, oppure incolla un indirizzo o un link magnet e premi <b>Scarica</b>. I file .torrent si possono trascinare nella finestra.</p>
        <p>Chiudendo la finestra l’app resta {state.platform === 'darwin' ? 'nella barra dei menu in alto' : 'vicino all’orologio'}: per chiuderla davvero usa <b>Esci</b> dalla sua icona.</p>
        <p>Il riquadro in basso mostra ciò che è in corso: puoi trascinarlo dove vuoi e bloccarlo con 📌.</p>
      </>
    ),
  },
];

export default function Wizard({ state, run, error, onClose }) {
  const ref = useRef(null);
  const [step, setStep] = useState(0);
  const forward = useRef(null);
  // Il cursore resta su Avanti, non su Salta.
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
    forward.current.focus();
  }, [step]);
  const { title, body } = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <dialog ref={ref} className="wizard" onClose={onClose}>
      <p className="hint-text">Passo {step + 1} di {STEPS.length}</p>
      <h2>{title}</h2>
      {body({ state, run })}
      {error && <p className="warning" role="alert">{error}</p>}
      <div className="actions">
        {!last && <button className="skip" onClick={onClose}>Salta</button>}
        {step > 0 && <button onClick={() => setStep(step - 1)}>Indietro</button>}
        <button className="primary" ref={forward} onClick={() => (last ? onClose() : setStep(step + 1))}>{last ? 'Inizia' : 'Avanti'}</button>
      </div>
    </dialog>
  );
}
