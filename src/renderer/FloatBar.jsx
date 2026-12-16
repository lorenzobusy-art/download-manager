import { useEffect, useState } from 'react';
import { formatSpeed } from '../shared/format.js';
import { activities, FLOAT_ROWS } from '../shared/summary.js';
import Sparkline from './Sparkline.jsx';

export default function FloatBar() {
  const [state, setState] = useState(null);

  useEffect(() => {
    const unsubscribe = window.api.onState(setState);
    window.api.getState().then(setState);
    return unsubscribe;
  }, []);

  if (!state) return null;

  const locked = state.settings.floatingLocked;
  const rows = activities(state.downloads, state.jobs);
  const speed = state.downloads.reduce((sum, item) => sum + item.speed, 0);
  const title = rows.length === 0 ? 'Nessuna attività in corso' : rows.length === 1 ? '1 attività' : `${rows.length} attività`;

  return (
    <div className={locked ? 'float' : 'float movable'}>
      <Sparkline values={state.speedHistory} className="float-graph" />
      <div className="float-head">
        <span className="float-title">{title} · ↓ {formatSpeed(speed)}</span>
        <button className={locked ? 'on' : ''} aria-pressed={locked} title={locked ? 'Sblocca la posizione' : 'Blocca la posizione'} onClick={() => window.api.updateSettings({ floatingLocked: !locked })}>📌</button>
        <button title="Apri Download Manager" onClick={() => window.api.showWindow()}>⤢</button>
        <button title="Nascondi fino al prossimo download" onClick={() => window.api.dismissFloating()}>✕</button>
      </div>
      {rows.slice(0, FLOAT_ROWS).map((row) => (
        <div className="float-row" key={row.id}>
          <div className="float-line">
            <span className="name">{row.name}</span>
            <span className="percent">{row.percent === null ? '—' : `${row.percent}%`}</span>
          </div>
          <div className={row.indeterminate ? 'progress indeterminate' : 'progress'} role="progressbar" aria-label={row.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.percent ?? undefined}>
            <div className="fill" style={{ width: row.indeterminate ? undefined : `${row.percent ?? 0}%` }} />
          </div>
          <div className="float-stats">{row.detail}</div>
        </div>
      ))}
      {rows.length > FLOAT_ROWS && <div className="float-stats">… e altre {rows.length - FLOAT_ROWS}</div>}
    </div>
  );
}
