import { useMemo, useState } from 'react';
import { metrics, runToEnd, waitFor } from '../engine/engine';
import { compile } from '../engine/parse';
import { philosophers, priorityInversion } from '../engine/presets';
import { Gantt, Log, Playback } from '../components';
import { useSim } from '../useSim';

export function Classical() {
  return (
    <div className="page">
      <Dining />
      <Inversion />
    </div>
  );
}

function Dining() {
  const [fixed, setFixed] = useState(false);
  const def = useMemo(() => philosophers(fixed), [fixed]);
  const scenario = useMemo(() => compile(def).scenario!, [def]);
  const sim = useSim(scenario, def.settings);
  const { s } = sim;
  const edges = waitFor(s);
  const cycle = new Set(s.deadlock ?? []);
  const R = 120, C = 160;
  const pos = (i: number, r: number, off = 0) => {
    const a = ((i + off) / 5) * 2 * Math.PI - Math.PI / 2;
    return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
  };
  const forkOwner = (i: number) => s.sems[`fork${i}`].owner;

  return (
    <div className="panel">
      <h2>Dining philosophers <span className="muted">5 philosophers, 5 forks, round robin q = 1</span></h2>
      <div className="toolbar" style={{ padding: '0 0 12px', borderBottom: 'none' }}>
        <div className="tabs">
          <button className={!fixed ? 'on' : ''} onClick={() => setFixed(false)}>Naive (left fork first)</button>
          <button className={fixed ? 'on' : ''} onClick={() => setFixed(true)}>Fixed (ordered forks)</button>
        </div>
        <span className="sep" />
        <Playback sim={sim} />
        <div className="clock mono">CLOCK<b>t = {s.t}</b></div>
      </div>
      {s.deadlock && <div className="banner bad" style={{ marginBottom: 12 }}>Deadlock: every philosopher holds one fork and waits for the next one. This is a circular wait.</div>}
      {s.done && <div className="banner good" style={{ marginBottom: 12 }}>Everyone ate twice and finished at t = {s.t}. Ordering the forks breaks the circular wait.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr 1fr', gap: 16, alignItems: 'start' }}>
        <svg viewBox="0 0 320 320" width={320} height={320} role="img" aria-label="Philosophers around the table">
          <circle cx={C} cy={C} r={78} fill="#1c202b" stroke="#272c39" />
          {[0, 1, 2, 3, 4].map(i => {
            const o = forkOwner(i);
            const [fx, fy] = pos(i, 62, 0.5);
            const [hx, hy] = o ? pos(o - 1, R - 24) : [fx, fy];
            return <g key={`f${i}`}>
              <line x1={fx} y1={fy} x2={o ? hx : fx + (fx - C) * 0.25} y2={o ? hy : fy + (fy - C) * 0.25} stroke={o ? s.procs[o - 1].color : '#959bab'} strokeWidth={4} strokeLinecap="round" />
              <text x={fx} y={fy} dy={-8} fontSize={10} fill="#959bab" textAnchor="middle">f{i}</text>
            </g>;
          })}
          {s.procs.map((p, i) => {
            const [x, y] = pos(i, R);
            const held = [i, (i + 1) % 5].filter(f => forkOwner(f) === p.pid).length;
            const label = p.state === 'done' ? 'done' : p.state === 'blocked' ? 'hungry' : held === 2 ? 'eating' : held === 1 ? '1 fork' : 'thinking';
            return <g key={p.pid}>
              <circle cx={x} cy={y} r={26} fill={held === 2 ? p.color : '#161922'} stroke={cycle.has(p.pid) ? '#ff6b6b' : p.color} strokeWidth={cycle.has(p.pid) ? 4 : 2} />
              <text x={x} y={y + 4} fontSize={12} fontWeight={700} fill={held === 2 ? '#0e1016' : '#e7e9ef'} textAnchor="middle">P{p.pid}</text>
              <text x={x} y={y + 42} fontSize={11} fill={p.state === 'blocked' ? '#ff9b9b' : '#959bab'} textAnchor="middle">{label}</text>
            </g>;
          })}
        </svg>
        <div>
          <h2>Wait-for graph</h2>
          {edges.length ? (
            <div className="stack" style={{ gap: 6 }}>
              {edges.map(([a, b, r]) => (
                <div key={a} className="mono" style={{ color: cycle.has(a) ? '#ff9b9b' : undefined }}>
                  {s.procs[a - 1].name} → {s.procs[b - 1].name} <span className="muted">(wants {r})</span>
                </div>
              ))}
              {s.deadlock && <p className="err">The arrows form a cycle, so nobody can ever proceed.</p>}
            </div>
          ) : <p className="empty">No one is waiting on a fork right now.</p>}
          <p className="muted small" style={{ marginTop: 16 }}>An arrow A → B means A is blocked on a fork that B holds. A deadlock is a cycle in this graph. The engine checks for one after every tick.</p>
        </div>
        <div><h2>Event log</h2><Log s={s} /></div>
      </div>
      <div style={{ marginTop: 16 }}><Gantt s={s} minTicks={20} /></div>
    </div>
  );
}

function Inversion() {
  const runs = useMemo(() => [false, true].map(inh => {
    const def = priorityInversion(inh);
    const s = runToEnd(compile(def).scenario!, def.settings);
    const high = s.procs.find(p => p.name === 'High')!;
    return { inh, s, high, m: metrics(s) };
  }), []);
  const [off, on] = runs;
  return (
    <div className="panel">
      <h2>Priority inversion <span className="muted">preemptive priority · Low = 3, Medium = 2, High = 1 (lower is more urgent)</span></h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Low locks <span className="mono">res</span>. High arrives and blocks on it. Medium needs no lock, but it outranks Low, so it preempts Low.
        High ends up waiting for Medium, a lower-priority process. With priority inheritance, Low temporarily gets High's priority while it holds the lock, so Medium can't cut in.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {runs.map(r => (
          <div key={String(r.inh)} className="panel" style={{ background: 'var(--panel2)' }}>
            <h2>{r.inh ? 'With priority inheritance' : 'Without inheritance'}</h2>
            <div className="row-flex" style={{ marginBottom: 10 }}>
              <span>High finishes at <b className={r.inh ? 'best' : 'err'}>t = {r.high.finish}</b></span>
              <span className="muted">· turnaround {r.high.finish - r.high.arrival} ticks for 2 ticks of work</span>
            </div>
            <Gantt s={r.s} minTicks={off.s.t} />
          </div>
        ))}
      </div>
      <div className="banner good" style={{ marginTop: 12 }}>
        Inheritance cuts High's turnaround from {off.high.finish - off.high.arrival} to {on.high.finish - on.high.arrival} ticks. This is the fix for the bug that kept resetting the Mars Pathfinder lander in 1997.
      </div>
    </div>
  );
}
