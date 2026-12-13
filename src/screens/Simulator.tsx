import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ALGOS, MLFQ_QUANTA, instrText, metrics, runToEnd, type PCB, type Scenario, type Settings, type SimState } from '../engine/engine';
import type { ScenarioDef } from '../engine/parse';
import { Chip, Clock, Controls, Field, HeaderActions, Log, StateBadge, Timeline, runs, type Lane } from '../components';
import { useSim } from '../useSim';

const AGING = 'PRIO_P+aging';
const READY_RULE: Record<Settings['algo'], string> = {
  FCFS: 'FIFO · first come runs first', SJF: 'picks the shortest job', SRTF: 'shortest remaining, preempts',
  RR: 'FIFO · RR picks the head', PRIO: 'picks the highest priority', PRIO_P: 'highest priority, preempts', MLFQ: '3 levels · top level first',
};

// Value a shared variable should have if no update were lost: every executed STORE after INC/DEC counts ±1.
function expected(s: SimState, v: string, start: number) {
  let total = start;
  for (const p of s.procs) {
    let pending = 0;
    for (const ins of p.script.slice(0, p.pc)) {
      if (ins.op === 'LOAD' && ins.arg === v) pending = 0;
      else if (ins.op === 'INC') pending = 1;
      else if (ins.op === 'DEC') pending = -1;
      else if (ins.op === 'STORE' && ins.arg === v) { total += pending; pending = 0; }
    }
  }
  return total;
}
// Processes that have LOADed v and not yet STOREd it back.
const holdingCopy = (s: SimState, v: string) => s.procs.filter(p => {
  const done = p.script.slice(0, p.pc);
  const lastLoad = done.findLastIndex(i => i.op === 'LOAD' && i.arg === v);
  return lastLoad >= 0 && lastLoad > done.findLastIndex(i => i.op === 'STORE' && i.arg === v);
});

export function Simulator({ def, library, load, scenario, settings, setSettings, edit }: {
  def: ScenarioDef; library: ScenarioDef[]; load: (d: ScenarioDef) => void; scenario: Scenario;
  settings: Settings; setSettings: (s: Settings) => void; edit: () => void;
}) {
  const sim = useSim(scenario, settings);
  const { s } = sim;
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => setSel(null), [scenario]);
  const total = useMemo(() => Math.max(runToEnd(scenario, settings).t, 1), [scenario, settings]);
  const P = (pid: number) => s.procs[pid - 1];
  const run = s.running !== null ? P(s.running) : null;
  const lastTick = s.timeline[s.timeline.length - 1];
  const lastRan = lastTick?.pid ? P(lastTick.pid) : null;
  const shown = (sel && P(sel)) || s.procs.find(p => p.state === 'blocked') || s.procs.find(p => p !== run) || s.procs[0];
  const m = metrics(s);
  const quantum = run ? (settings.algo === 'RR' ? settings.quantum : settings.algo === 'MLFQ' ? MLFQ_QUANTA[run.level] : null) : null;
  const hasQuantum = quantum !== null && quantum !== Infinity;
  const sems = Object.values(s.sems);
  const init = Object.fromEntries(scenario.sems.map(x => [x.name, x.init]));
  const cap = 'empty' in init && 'full' in init ? init.empty + init.full : null;
  const lockNames = [...new Set(s.procs.flatMap(p => p.script.filter(i => i.op === 'TAS').map(i => i.arg!)))];
  const ioProcs = s.procs.filter(p => p.state === 'io');

  const algoValue = settings.algo === 'PRIO_P' && settings.aging ? AGING : settings.algo;
  const setAlgo = (v: string) => setSettings({ ...settings, algo: v === AGING ? 'PRIO_P' : (v as Settings['algo']), aging: v === AGING });
  const options = library.some(d => d.id === def.id) ? library : [def, ...library];

  const lanes: Lane[] = [
    { name: 'CPU', segs: runs(s.timeline, x => (x.pid ? { color: P(x.pid).color, label: `P${x.pid}${x.spin ? ' spin' : ''}`, kind: x.spin ? 'spin' : 'run' } : null), x => `${x.pid}${x.spin}`) },
    { name: 'I/O', segs: runs(s.trace.map(row => row.indexOf('i')), i => (i >= 0 ? { color: s.procs[i].color, label: `P${i + 1}`, kind: 'io' } : null)) },
  ];

  return (
    <>
      <HeaderActions>
        <Field label="Scenario">
          <select value={def.id} onChange={e => load(options.find(d => d.id === e.target.value)!)}>
            {options.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Scheduling algorithm">
          <select value={algoValue} onChange={e => setAlgo(e.target.value)}>
            {ALGOS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
            <option value={AGING}>Priority (preemptive + aging)</option>
          </select>
        </Field>
        <Field label="Quantum">
          <select value={settings.algo === 'MLFQ' ? 'mlfq' : settings.quantum} disabled={settings.algo !== 'RR'}
            onChange={e => setSettings({ ...settings, quantum: +e.target.value })}>
            {settings.algo === 'MLFQ' && <option value="mlfq">2 / 4 / FCFS</option>}
            {[1, 2, 3, 4, 5, 6, 8].map(q => <option key={q} value={q}>{q} tick{q > 1 ? 's' : ''}</option>)}
          </select>
        </Field>
        <Field label="Synchronization">
          <select value={settings.inheritance ? 'inh' : 'block'} onChange={e => setSettings({ ...settings, inheritance: e.target.value === 'inh' })}>
            <option value="block">Blocking semaphore</option>
            <option value="inh">+ Priority inheritance</option>
          </select>
        </Field>
        <Controls sim={sim} />
        <Clock t={s.t} />
      </HeaderActions>

      <div className="page">
        {s.deadlock && <div className="banner bad"><b>DEADLOCK DETECTED at t = {s.t}</b> {s.deadlock.map(p => P(p).name).join(' → ')} are each waiting for a resource another one holds. Nothing can run. Press ◂ Back to see how it happened.</div>}
        {s.done && <div className="banner good">All processes finished at t = {s.t}. Avg waiting {m.avgWaiting?.toFixed(1)}, avg turnaround {m.avgTurnaround?.toFixed(1)}.</div>}
        <div className="sim-grid">
          <div className="panel" style={{ gridArea: 'proc' }}>
            <h2>Processes <span className="muted">{s.procs.length} loaded</span></h2>
            <table className="procs">
              <thead><tr><th>PID</th><th>Name</th><th>Arr</th><th>Pri</th><th>State</th></tr></thead>
              <tbody>
                {s.procs.map(p => (
                  <tr key={p.pid} className={`click ${shown.pid === p.pid ? 'sel' : ''}`} onClick={() => setSel(p.pid)} title="Show this script">
                    <td><Chip p={p} /></td><td>{p.name}</td><td>{p.arrival}</td>
                    <td title={p.prio !== p.basePrio ? `inherited, base ${p.basePrio}` : undefined}>{p.prio}{p.prio !== p.basePrio && <span className="muted small">↑</span>}</td>
                    <td><StateBadge state={p.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row-flex" style={{ margin: '14px 0' }}>
              <button onClick={edit}>+ Add process</button>
              <button onClick={edit}>Edit script</button>
            </div>
            <div className="well">
              <div className="well-title">Script · P{shown.pid} {shown.name}</div>
              <Script p={shown} at={shown === run ? execIndex(run, lastTick?.spin) : shown.pc} maxHeight={300}
                note={shown === run ? (lastTick?.spin ? 'spinning' : 'executing') : shown.state === 'blocked' ? 'blocked here' : shown.state === 'ready' ? 'next' : null} />
            </div>
          </div>

          <div className="panel" style={{ gridArea: 'cpu' }}>
            <h2>CPU <span className="muted">Running process</span></h2>
            {run ? <>
              <div className="cpu-head">
                <Chip p={run} big />
                <div>
                  <div className="cpu-name">{run.name}</div>
                  <div className="muted small">{lastTick?.spin ? 'Spinning on ' : 'Executing '}<span className="mono">{instrText(run.script[execIndex(run, lastTick?.spin)])}</span>
                    {sems.filter(x => x.owner === run.pid).map(x => ` · holds ${x.name}`)}
                    {lockNames.filter(l => s.locks[l] === run.pid).map(l => ` · holds ${l}`)}</div>
                </div>
              </div>
              <div className="row-between small"><span className="muted">Time quantum</span>
                <span>{hasQuantum ? `${run.qUsed} of ${quantum} ticks used` : 'none: runs until it blocks or finishes'}</span></div>
              <div className="bar"><div style={{ width: hasQuantum ? `${(run.qUsed / quantum!) * 100}%` : '100%', background: run.color, opacity: hasQuantum ? 1 : 0.25 }} /></div>
              <div className="well" style={{ marginTop: 14 }}>
                <Script p={run} at={execIndex(run, lastTick?.spin)} note={lastTick?.spin ? 'spinning' : 'executing'} window={6} />
              </div>
            </> : (
              <div className="cpu-head">
                <span className="chip big idle">idle</span>
                <div>
                  <div className="cpu-name">{s.ready.length ? 'Free: picks next tick' : 'Nobody (CPU idle)'}</div>
                  {lastRan && <div className="small muted">Last tick: {lastRan.name}{lastRan.state === 'io' ? ' (started I/O)' : lastRan.state === 'blocked' ? ' (blocked)' : lastRan.state === 'done' ? ' (finished)' : ''}</div>}
                </div>
              </div>
            )}
          </div>

          <div className="panel" style={{ gridArea: 'mem' }}>
            <h2>Shared memory</h2>
            {Object.keys(s.mem).length === 0 && <p className="empty">This scenario has no shared variables.</p>}
            {Object.entries(s.mem).map(([v, val]) => {
              const exp = expected(s, v, scenario.memory?.[v] ?? 0);
              const copies = holdingCopy(s, v);
              return (
                <div key={v} style={{ marginBottom: 14 }}>
                  <div className="var">
                    <div className="var-box">{val}</div>
                    <div><div className="mono">{v}</div>
                      <div className="muted small">{copies.length ? copies.map(p => `P${p.pid} register: ${p.reg} (loaded)`).join(' · ') : 'no process holds a copy'}</div></div>
                  </div>
                  {cap !== null && v === 'count' && <>
                    <div className="muted small" style={{ margin: '12px 0 6px' }}>buffer [{cap} slots]</div>
                    <div className="slots">{Array.from({ length: cap }, (_, i) => <i key={i} className={i < Math.min(val, cap) ? 'on' : ''} />)}</div>
                  </>}
                  <div className={`check-line ${exp === val ? 'ok' : 'bad'}`}>
                    {exp === val ? <>✓ Consistent <span>expected {exp} = actual {val}</span></> : <>✗ Lost update <span>expected {exp} ≠ actual {val}</span></>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="panel" style={{ gridArea: 'queues' }}>
            <h2>Queues <span className="muted">who is waiting, and why</span></h2>
            <QueueRow title="Ready queue" sub={READY_RULE[settings.algo]} pids={s.ready} P={P}
              tag={settings.algo === 'MLFQ' ? p => `L${p.level}` : undefined} status={s.ready.length ? <span className="tag teal">next → CPU</span> : null} />
            <QueueRow title="I/O device" sub={ioProcs.length ? ioProcs.map(p => `P${p.pid} has ${p.ioLeft} tick${p.ioLeft === 1 ? '' : 's'} left`).join(' · ') : 'idle'}
              pids={ioProcs.map(p => p.pid)} P={P} status={ioProcs.length ? <span className="tag purple">returns at t={s.t + Math.min(...ioProcs.map(p => p.ioLeft))}</span> : null} />
            {sems.map(x => (
              <QueueRow key={x.name} title={`Semaphore ${x.name}`} P={P} pids={x.queue}
                sub={x.mutex ? `value ${x.value} · ${x.owner ? `held by P${x.owner}` : 'free'}` : `value ${x.value} of ${cap !== null && (x.name === 'full' || x.name === 'empty') ? cap : init[x.name]}`}
                status={x.queue.length ? <span className="tag red">{x.queue.length} blocked</span> : x.value > 0 ? <span className="tag green">available</span> : <span className="tag">taken</span>} />
            ))}
            {lockNames.map(l => {
              const spinners = s.procs.filter(p => p.state !== 'done' && p.script[p.pc]?.op === 'TAS' && p.script[p.pc].arg === l && s.locks[l] !== p.pid);
              return <QueueRow key={l} title={`Spinlock ${l}`} sub={s.locks[l] ? `TestAndSet · held by P${s.locks[l]}` : 'TestAndSet · free'} P={P} pids={spinners.map(p => p.pid)}
                status={spinners.length ? <span className="tag amber">{spinners.length} spinning</span> : <span className="tag green">free</span>} />;
            })}
          </div>

          <div className="stack" style={{ gridArea: 'side' }}>
            <div className="panel">
              <h2>Live metrics</h2>
              <div className="tiles">
                {([['Avg waiting', m.avgWaiting?.toFixed(1) ?? '–'], ['Avg response', m.avgResponse?.toFixed(2) ?? '–'],
                  ['CPU utilization', `${Math.round(m.utilisation * 100)}%`], ['Context switches', m.switches],
                  ['Completed', `${m.per.length} of ${s.procs.length}`], ['Busy-wait ticks', m.busyWait]] as const).map(([k, v]) =>
                  <div className="tile" key={k}><div className="k">{k}</div><div className="v">{v}</div></div>)}
              </div>
            </div>
            <div className="panel"><h2>Event log <span className="muted">newest first</span></h2><Log s={s} /></div>
          </div>
        </div>

        <div className="panel">
          <h2>Gantt chart <span className="muted">one block = one tick of CPU or I/O · drag the scrubber to rewind</span></h2>
          <Timeline lanes={lanes} total={total} now={s.t} onSeek={sim.seek} step={total > 16 ? 2 : 1} tickWidth={total > 32 ? 30 : undefined} />
          <div className="legend">
            {s.procs.map(p => <span key={p.pid}><i style={{ background: p.color }} />P{p.pid} {p.name}</span>)}
            <span className="muted">Shaded area = future ticks</span>
          </div>
        </div>
      </div>
    </>
  );
}

// After a tick the pc points at the next instruction, so the one just executed is pc - 1 (a spin does not advance pc).
const execIndex = (p: PCB, spin?: boolean) => Math.max(0, spin ? p.pc : p.pc - 1);

function Script({ p, at, note, window, maxHeight }: { p: PCB; at: number; note: string | null; window?: number; maxHeight?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const from = window ? Math.max(0, Math.min(at - 2, p.script.length - window)) : 0;
  const lines = p.script.slice(from, window ? from + window : undefined);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('.at');
    if (box.current && el) box.current.scrollTop = el.offsetTop - box.current.clientHeight / 2;
  }, [at, p.pid]);
  return (
    <div className="script mono" ref={box} style={{ maxHeight }}>
      {lines.map((ins, k) => {
        const i = from + k;
        const here = i === at && p.state !== 'done' && note;
        return (
          <div key={i} className={here ? `at ${note === 'blocked here' ? 'blocked' : 'live'}` : i < at ? 'past' : ''}>
            <span className="ln">{i + 1}</span><span>{instrText(ins)}</span>{here && <span className="note">{note === 'blocked here' ? '' : '◀ '}{note}</span>}
          </div>
        );
      })}
    </div>
  );
}

function QueueRow({ title, sub, pids, P, tag, status }: { title: string; sub: string; pids: number[]; P: (pid: number) => PCB; tag?: (p: PCB) => string; status: ReactNode }) {
  return (
    <div className="qrow">
      <div><b>{title}</b><div className="muted small">{sub}</div></div>
      <div className="qtrack">{pids.length ? pids.map(pid => <span key={pid} className="row-flex"><Chip p={P(pid)} />{tag && <span className="muted small">{tag(P(pid))}</span>}</span>) : <span className="empty">empty</span>}</div>
      <div className="qstatus">{status}</div>
    </div>
  );
}
