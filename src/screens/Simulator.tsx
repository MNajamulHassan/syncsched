import { useState } from 'react';
import { ALGOS, MLFQ_QUANTA, instrText, metrics, type Scenario, type Settings } from '../engine/engine';
import type { ScenarioDef } from '../engine/parse';
import { Chip, Gantt, Log, Playback, StateBadge, Tiles } from '../components';
import { useSim } from '../useSim';

export function SettingsBar({ settings, set }: { settings: Settings; set: (s: Settings) => void }) {
  return (
    <>
      <select value={settings.algo} onChange={e => set({ ...settings, algo: e.target.value as Settings['algo'] })} aria-label="Scheduling algorithm">
        {ALGOS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      {settings.algo === 'RR' && (
        <label className="check small">Quantum
          <input type="number" min={1} max={20} value={settings.quantum} style={{ width: 56 }}
            onChange={e => set({ ...settings, quantum: Math.max(1, Math.min(20, Math.round(+e.target.value) || 1)) })} />
        </label>
      )}
      {settings.algo === 'MLFQ' && <span className="muted small">Quanta {MLFQ_QUANTA.map(q => (q === Infinity ? 'FCFS' : q)).join(' / ')}</span>}
      <label className="check small"><input type="checkbox" checked={settings.inheritance} onChange={e => set({ ...settings, inheritance: e.target.checked })} />Priority inheritance</label>
      {(settings.algo === 'PRIO' || settings.algo === 'PRIO_P') &&
        <label className="check small"><input type="checkbox" checked={settings.aging} onChange={e => set({ ...settings, aging: e.target.checked })} />Aging</label>}
    </>
  );
}

export function Simulator({ def, scenario, settings, setSettings }: { def: ScenarioDef; scenario: Scenario; settings: Settings; setSettings: (s: Settings) => void }) {
  const sim = useSim(scenario, settings);
  const { s } = sim;
  const [sel, setSel] = useState<number | null>(null);
  const run = s.running !== null ? s.procs[s.running - 1] : null;
  const lastPid = s.timeline[s.timeline.length - 1]?.pid;
  const lastRan = lastPid ? s.procs[lastPid - 1] : null;
  const shown = s.procs[(sel ?? run?.pid ?? 1) - 1];
  const m = metrics(s);
  const quantum = run ? (settings.algo === 'RR' ? settings.quantum : settings.algo === 'MLFQ' ? MLFQ_QUANTA[run.level] : null) : null;
  const sems = Object.values(s.sems);
  const locks = Object.entries(s.locks);
  const memVars = Object.entries(s.mem);
  const P = (pid: number) => s.procs[pid - 1];

  return (
    <>
      <div className="toolbar">
        <span className="muted small">Scenario</span><b>{def.name}</b>
        <span className="sep" />
        <SettingsBar settings={settings} set={setSettings} />
        <span className="sep" />
        <Playback sim={sim} />
        <div className="clock mono">CLOCK<b>t = {s.t}</b></div>
      </div>
      <div className="page">
        {s.deadlock && <div className="banner bad">Deadlock at t = {s.t}: {s.deadlock.map(p => P(p).name).join(' → ')} are each waiting for a resource another one holds. Nothing can run. Press ◂ Back to see how it happened.</div>}
        {s.done && <div className="banner good">All processes finished at t = {s.t}. Avg waiting {m.avgWaiting?.toFixed(1)}, avg turnaround {m.avgTurnaround?.toFixed(1)}.</div>}
        <div className="grid3">
          <div className="stack">
            <div className="panel">
              <h2>Processes <span className="muted">{s.procs.length} loaded · click one to see its script</span></h2>
              <table>
                <thead><tr><th>PID</th><th>Name</th><th>Arr</th><th>Pri</th><th>State</th></tr></thead>
                <tbody>
                  {s.procs.map(p => (
                    <tr key={p.pid} className={`click ${shown?.pid === p.pid ? 'sel' : ''}`} onClick={() => setSel(p.pid)}>
                      <td><Chip p={p} /></td><td>{p.name}</td><td>{p.arrival}</td>
                      <td title={p.prio !== p.basePrio ? `base ${p.basePrio}` : undefined}>{p.prio}{p.prio !== p.basePrio && <span className="muted small"> ({p.basePrio})</span>}</td>
                      <td><StateBadge state={p.state} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown && (
              <div className="panel">
                <h2>Script · <Chip p={shown} /> {shown.name} <span className="muted">{shown.pc}/{shown.script.length} done</span></h2>
                <div className="script mono">
                  {shown.script.map((ins, i) => (
                    <div key={i} className={i === shown.pc && shown.state !== 'done' ? 'pc' : ''} ref={el => { if (el && i === shown.pc) el.scrollIntoView({ block: 'nearest' }); }}>
                      <span className="ln">{i + 1}</span><span style={{ opacity: i < shown.pc ? 0.4 : 1 }}>{instrText(ins)}</span>
                      {i === shown.pc && shown.state === 'blocked' && <span className="err">◀ blocked here</span>}
                      {i === shown.pc && shown.state === 'running' && <span className="best">◀ next</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="stack">
            <div className="panel">
              <h2>CPU</h2>
              <div className="cpu">
                <div className="die" style={{ borderColor: run?.color, color: run?.color }}>{run ? `P${run.pid}` : 'idle'}</div>
                <div style={{ flex: 1 }}>
                  <div className="muted small">Running process</div>
                  <div style={{ fontSize: 18, fontWeight: 600 }}>{run ? run.name : s.ready.length ? 'Free: picks next tick' : 'Nobody (CPU idle)'}</div>
                  {!run && lastRan && <div className="small muted">Last tick: {lastRan.name}{lastRan.state === 'io' ? ' (started I/O)' : lastRan.state === 'blocked' ? ' (blocked)' : lastRan.state === 'done' ? ' (finished)' : ''}</div>}
                  {run && <div className="mono small muted">Next: {run.script[run.pc] ? instrText(run.script[run.pc]) : '—'}
                    {sems.filter(x => x.owner === run.pid).map(x => ` · holds ${x.name}`)}</div>}
                  {run && quantum !== null && quantum !== Infinity && <>
                    <div className="small muted" style={{ marginTop: 8 }}>Time quantum · {run.qUsed} of {quantum} ticks used</div>
                    <div className="bar"><div style={{ width: `${(run.qUsed / quantum) * 100}%` }} /></div>
                  </>}
                </div>
              </div>
            </div>
            <div className="panel">
              <h2>Queues</h2>
              <div className="queues">
                <Queue label={settings.algo === 'MLFQ' ? 'Ready (level)' : 'Ready queue'} pids={s.ready} P={P} tag={settings.algo === 'MLFQ' ? p => `L${p.level}` : undefined} />
                {sems.map(x => <Queue key={x.name} label={`Blocked on ${x.name}`} pids={x.queue} P={P} />)}
                <Queue label="I/O device" pids={s.procs.filter(p => p.state === 'io').map(p => p.pid)} P={P} tag={p => `${p.ioLeft} left`} />
                <Queue label="Finished" pids={s.procs.filter(p => p.state === 'done').map(p => p.pid)} P={P} />
              </div>
            </div>
            {(sems.length > 0 || memVars.length > 0 || locks.length > 0) && (
              <div className="panel">
                <h2>Shared memory and semaphores</h2>
                <div className="mem">
                  {memVars.map(([k, v]) => <div className="cell" key={k}><span className="muted small">variable</span><b className="mono">{k} = {v}</b></div>)}
                  {sems.map(x => <div className="cell" key={x.name}><span className="muted small">{x.mutex ? 'mutex' : 'semaphore'}</span><b className="mono">{x.name} = {x.value}</b>
                    {x.mutex && <span className="small muted">{x.owner ? `held by ${P(x.owner).name}` : 'free'}</span>}</div>)}
                  {locks.map(([k, v]) => <div className="cell" key={k}><span className="muted small">spinlock</span><b className="mono">{k}</b><span className="small muted">{v ? `held by ${P(v).name}` : 'free'}</span></div>)}
                </div>
              </div>
            )}
          </div>

          <div className="stack">
            <div className="panel"><h2>Live metrics <span className="muted">finished processes only</span></h2><Tiles m={m} /></div>
            <div className="panel"><h2>Event log <span className="muted">newest first · explains every decision</span></h2><Log s={s} /></div>
          </div>
        </div>
        <div className="panel"><h2>Gantt chart</h2><Gantt s={s} /></div>
      </div>
    </>
  );
}

function Queue({ label, pids, P, tag }: { label: string; pids: number[]; P: (pid: number) => import('../engine/engine').PCB; tag?: (p: import('../engine/engine').PCB) => string }) {
  return (
    <div className="queue">
      <span className="label">{label}</span>
      <div className="items">
        {pids.length ? pids.map(pid => <span key={pid} className="row-flex"><Chip p={P(pid)} />{tag && <span className="muted small">{tag(P(pid))}</span>}</span>) : <span className="empty">empty</span>}
      </div>
    </div>
  );
}
