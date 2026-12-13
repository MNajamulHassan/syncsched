import { useState } from 'react';
import { COLORS } from '../engine/engine';
import { compile, type ScenarioDef } from '../engine/parse';
import { PRESETS } from '../engine/presets';
import { SettingsBar } from './Simulator';

const HELP = `CPU n          use the CPU for n ticks
IO n           do I/O for n ticks (CPU is free)
LOAD x / STORE x   read / write shared variable x
INC / DEC      change the loaded value
wait(S) / signal(S)  semaphore operations
TAS L / UNLOCK L     TestAndSet spinlock
loop n ... end       repeat a block
# comment`;

export function Scenarios({ current, open }: { current: ScenarioDef; open: (d: ScenarioDef) => void }) {
  const [draft, setDraft] = useState<ScenarioDef>(current);
  const { error } = compile(draft);
  const setProc = (i: number, patch: Partial<ScenarioDef['procs'][number]>) =>
    setDraft(d => ({ ...d, procs: d.procs.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const num = (v: string) => (v === '' ? NaN : Number(v));

  return (
    <div className="page" style={{ gridTemplateColumns: '340px minmax(0,1fr) 300px' }}>
      <div className="panel">
        <h2>Preset library</h2>
        <div className="presets">
          {PRESETS.map(p => (
            <button key={p.id} className={`preset ${draft.id === p.id ? 'on' : ''}`} onClick={() => setDraft(structuredClone(p))}>
              <b>{p.name}</b><span>{p.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="stack">
        <div className="panel">
          <h2>Process editor <span className="muted">{draft.name}</span></h2>
          <div className="stack" style={{ gap: 14 }}>
            {draft.procs.map((p, i) => (
              <div key={i} className="stack" style={{ gap: 6 }}>
                <div className="proc-edit">
                  <label className="check"><span className="chip" style={{ background: COLORS[i % COLORS.length] }}>P{i + 1}</span>
                    <input value={p.name} aria-label="Name" onChange={e => setProc(i, { name: e.target.value })} style={{ flex: 1 }} /></label>
                  <label className="check small muted">Arr<input type="number" min={0} value={Number.isNaN(p.arrival) ? '' : p.arrival} style={{ width: 52 }} onChange={e => setProc(i, { arrival: num(e.target.value) })} /></label>
                  <label className="check small muted">Pri<input type="number" min={0} value={Number.isNaN(p.priority) ? '' : p.priority} style={{ width: 52 }} onChange={e => setProc(i, { priority: num(e.target.value) })} /></label>
                  <button aria-label={`Remove ${p.name}`} onClick={() => setDraft(d => ({ ...d, procs: d.procs.filter((_, j) => j !== i) }))}>Remove</button>
                </div>
                <textarea rows={Math.min(10, p.text.split('\n').length + 1)} value={p.text} aria-label={`${p.name} script`} onChange={e => setProc(i, { text: e.target.value })} spellCheck={false} />
              </div>
            ))}
            <div className="row-flex">
              <button onClick={() => setDraft(d => ({ ...d, procs: [...d.procs, { name: `Proc ${d.procs.length + 1}`, arrival: 0, priority: 1, text: 'CPU 3' }] }))} disabled={draft.procs.length >= 8}>Add process</button>
            </div>
          </div>
        </div>
      </div>

      <div className="stack">
        <div className="panel">
          <h2>Semaphores</h2>
          <textarea rows={4} value={draft.sems} spellCheck={false} aria-label="Semaphores" placeholder={'mutex m\nsem empty 3'} onChange={e => setDraft(d => ({ ...d, sems: e.target.value }))} />
          <p className="muted small">"mutex name" for a lock (tracks its owner). "sem name 3" for a counting semaphore.</p>
        </div>
        <div className="panel">
          <h2>Policy</h2>
          <div className="stack" style={{ gap: 8 }}><SettingsBar settings={draft.settings} set={settings => setDraft(d => ({ ...d, settings }))} /></div>
        </div>
        <div className="panel">
          {error ? <p className="err" role="alert">{error}</p> : <p className="best small">Scenario is valid.</p>}
          <button className="primary" disabled={!!error} onClick={() => open(draft)} style={{ width: '100%' }}>Open in simulator</button>
        </div>
        <div className="panel"><h2>Script language</h2><pre className="mono small muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{HELP}</pre></div>
      </div>
    </div>
  );
}
