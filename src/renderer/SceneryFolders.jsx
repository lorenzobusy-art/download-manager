/** Elenco delle cartelle scenari, usato nelle impostazioni e nella procedura guidata. */
export default function SceneryFolders({ folders, run }) {
  return (
    <>
      <div className="setting">
        <span>Cartelle scenari</span>
        <button onClick={() => run(window.api.addSceneryFolder())}>Aggiungi</button>
      </div>
      {folders.length === 0 && <p className="hint">Nessuna cartella scelta.</p>}
      {folders.map((folder) => (
        <div className="setting folder-item" key={folder}>
          <span>{folder}</span>
          <button aria-label={`Togli ${folder}`} onClick={() => run(window.api.removeSceneryFolder(folder))}>Togli</button>
        </div>
      ))}
      {folders.length > 1 && <p className="hint">A ogni scenario l’app chiede in quale metterlo.</p>}
    </>
  );
}
