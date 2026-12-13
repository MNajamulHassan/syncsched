import { useEffect, useMemo, useRef, useState } from 'react';
import { runToEnd, waitFor, type Cell, type SimState } from '../engine/engine';
import { compile } from '../engine/parse';
import { philosophers, priorityInversion } from '../engine/presets';
import { Chip, Clock, Controls, Field, HeaderActions, Timeline, runs, type Lane, type Player } from '../components';
import { useSim } from '../useSim';

type Problem = 'dining' | 'inversion';

// Plays back a precomputed run: just a tick counter from 0 to max.
function useTicker(max: number): Player & { t: number; setT: (t: number) => void } {
  const [t, setT] = useState(max);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(400);
  useEffect(() => {
    if (!playing) return;
    if (t >= max) { setPlaying(false); return; }
    const id = setTimeout(() => setT(x => x + 1), speed);
    return () => clearTimeout(id);
  }, [playing, t, max, speed]);
  return {
    t, setT, playing, setPlaying, speed, setSpeed, canBack: t > 0, s: { done: t >= max, deadlock: null },
    forward: () => setT(x => Math.min(max, x + 1)), back: () => { setPlaying(false); setT(x => Math.max(0, x - 1)); },
    reset: () => { setPlaying(false); setT(0); }, toEnd: () => setT(max),
  };
}

export function Classical() {
  const [problem, setProblem] = useState<Problem>('dining');
  const [fixed, setFixed] = useState(false);
  const dining = useMemo(() => { const def = philosophers(fixed); return { def, scenario: compile(def).scenario! }; }, [fixed]);
  const sim = useSim(dining.scenario, dining.def.settings);
  const replay = useRef(false);
  useEffect(() => { if (replay.current) { replay.current = false; sim.setPlaying(true); } }, [dining]); // eslint-disable-line react-hooks/exhaustive-deps

  const inv = useMemo(() => [false, true].map(inh => { const def = priorityInversion(inh); return runToEnd(compile(def).scenario!, def.settings); }), []);
  const invMax = Math.max(...inv.map(s => s.t));
  const ticker = useTicker(invMax);
  const invRef = useRef<HTMLDivElement>(null);

  const player = problem === 'dining' ? sim : ticker;
  const { s } = sim;

  return (
    <>
      <HeaderActions>
        <Field label="Problem">
          <select value={problem} onChange={e => {
            const p = e.target.value as Problem;
            setProblem(p);
            if (p === 'inversion') { ticker.reset(); invRef.current?.scrollIntoView({ behavior: 'smooth' }); } else window.scrollTo({ top: 0, behavior: 'smooth' });
          }}>
            <option value="dining">Dining philosophers</option>
            <option value="inversion">Priority inversion</option>
          </select>
        </Field>
        <Controls sim={player} />
        <Clock t={problem === 'dining' ? s.t : ticker.t} />
      </HeaderActions>
      <div className="page">
        {s.deadlock && <div className="banner bad"><b>DEADLOCK DETECTED at t = {s.t}</b> Every philosopher holds their left fork and is blocked waiting for the right one. No process can make progress, and the clock is frozen.</div>}
        {s.done && <div className="banner good">Everyone ate twice and finished at t = {s.t}. Picking up the forks in a different order broke the circular wait.</div>}
        <Dining s={s} fixed={fixed} apply={f => {
          if (f === fixed) { sim.reset(); sim.setPlaying(true); } else { replay.current = true; setFixed(f); }
          setProblem('dining');
        }} />
        <div ref={invRef} style={{ scrollMarginTop: 90 }}><Inversion runs={inv} total={invMax} t={ticker.t} live={problem === 'inversion'} /></div>
      </div>
    </>
  );
}

function Dining({ s, fixed, apply }: { s: SimState; fixed: boolean; apply: (fixed: boolean) => void }) {
  const [strategy, setStrategy] = useState(fixed ? 'asym' : 'none');
  const edges = waitFor(s);
  const cycle = new Set(s.deadlock ?? []);
  const fork = (i: number) => s.sems[`fork${i}`];
  const C = { x: 290, y: 225 };
  const at = (k: number, r: number) => { const a = (k / 5) * 2 * Math.PI - Math.PI / 2; return { x: C.x + r * Math.cos(a), y: C.y + r * Math.sin(a), a }; };
  const toward = (from: { x: number; y: number }, to: { x: number; y: number }, d: number) => {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    return { x: from.x + ((to.x - from.x) / len) * d, y: from.y + ((to.y - from.y) / len) * d };
  };
  const waiting = s.procs.find(p => p.state === 'blocked' && p.blockedOn?.startsWith('fork'));
  const held = (pid: number) => [0, 1, 2, 3, 4].filter(i => fork(i).owner === pid);

  return (
    <div className="dining-grid">
      <div className="panel">
        <h2>The table <span className="muted">solid line = holds fork · dashed red = waiting for fork</span></h2>
        <svg viewBox="0 0 580 450" className="table-svg" role="img" aria-label="Five philosophers around a table with five forks">
          <circle cx={C.x} cy={C.y} r={110} fill="#22252c" stroke="#2c3038" />
          <text x={C.x} y={C.y + 4} textAnchor="middle" fontSize={11} fill="#8b919c">shared table</text>
          {s.procs.map((p, i) => {
            const me = at(i, 175);
            return <g key={`l${p.pid}`}>
              {held(p.pid).map(f => { const fp = at(f + 0.5, 95); const a = toward(me, fp, 34); return <line key={f} x1={a.x} y1={a.y} x2={fp.x} y2={fp.y} stroke={p.color} strokeWidth={3} />; })}
              {p.state === 'blocked' && p.blockedOn?.startsWith('fork') && (() => { const fp = at(+p.blockedOn.slice(4) + 0.5, 95); const a = toward(me, fp, 34); return <line x1={a.x} y1={a.y} x2={fp.x} y2={fp.y} stroke="#f87171" strokeWidth={1.5} strokeDasharray="5 4" />; })()}
            </g>;
          })}
          {[0, 1, 2, 3, 4].map(i => {
            const f = at(i + 0.5, 95);
            const o = fork(i).owner;
            return <g key={`f${i}`} transform={`translate(${f.x} ${f.y}) rotate(${(f.a * 180) / Math.PI + 90})`}>
              <rect x={-4} y={-12} width={8} height={24} rx={2} fill={o ? s.procs[o - 1].color : '#6b7280'} />
              <text x={10} y={4} fontSize={9} fill="#8b919c" transform={`rotate(${-((f.a * 180) / Math.PI + 90)} 10 0)`}>F{i}</text>
            </g>;
          })}
          {s.procs.map((p, i) => {
            const { x, y } = at(i, 175);
            const n = held(p.pid).length;
            const label = p.state === 'done' ? 'done' : p.state === 'blocked' ? 'waiting' : n === 2 ? 'eating' : n === 1 ? 'has 1 fork' : 'thinking';
            return <g key={p.pid}>
              <circle cx={x} cy={y} r={32} fill={n === 2 ? p.color : '#16181d'} stroke={cycle.has(p.pid) ? '#f87171' : p.color} strokeWidth={2} />
              <text x={x} y={y + 1} textAnchor="middle" fontSize={14} fontWeight={700} fill={n === 2 ? '#0f1115' : p.color}>P{p.pid}</text>
              <text x={x} y={y + 15} textAnchor="middle" fontSize={9} fill={n === 2 ? '#0f1115' : '#c3c7cf'}>{label}</text>
            </g>;
          })}
        </svg>
        <p className="muted small center">
          {waiting ? <>P{waiting.pid} holds {held(waiting.pid).map(f => `F${f}`).join(', ') || 'no fork'} (solid) and waits for {`F${waiting.blockedOn!.slice(4)}`} (dashed).{s.deadlock ? ' Every philosopher is in the same state, so nobody can eat.' : ''}</>
            : 'Press Play to seat the philosophers. Each one picks up the left fork, then the right.'}
        </p>
      </div>

      <div className="stack">
        <div className="panel">
          <h2>Wait-for graph <span className="muted">edge Pi → Pj means Pi waits for a fork held by Pj</span></h2>
          <svg viewBox="0 0 300 200" className="wfg" role="img" aria-label="Wait-for graph">
            <defs>
              <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#f87171" /></marker>
              <marker id="arr-g" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#8b919c" /></marker>
            </defs>
            {edges.map(([a, b]) => {
              const pa = node(a - 1), pb = node(b - 1);
              const from = toward(pa, pb, 19), to = toward(pb, pa, 21);
              const red = cycle.has(a);
              return <line key={a} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={red ? '#f87171' : '#8b919c'} strokeWidth={1.6} markerEnd={`url(#${red ? 'arr' : 'arr-g'})`} />;
            })}
            {s.procs.map((p, i) => { const { x, y } = node(i); return <g key={p.pid}><circle cx={x} cy={y} r={17} fill={p.color} /><text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0f1115">P{p.pid}</text></g>; })}
          </svg>
          {s.deadlock ? <div className="check-line bad">Cycle found: <span className="mono">{[...s.deadlock, s.deadlock[0]].map(p => `P${p}`).join(' → ')}</span></div>
            : <p className="muted small" style={{ margin: 0 }}>{edges.length ? 'No cycle yet, so someone can still make progress.' : 'No one is waiting on a fork right now.'}</p>}
        </div>

        <div className="panel">
          <h2>Fork semaphores</h2>
          <div className="forks">
            {[0, 1, 2, 3, 4].map(i => {
              const f = fork(i);
              return <div key={i} className="fork-row">
                <span className="mono">fork[{i}] = {f.value}</span>
                <span className="muted small">held by</span>{f.owner ? <Chip p={s.procs[f.owner - 1]} /> : <span className="muted small">nobody</span>}
                <span className="muted small">waiting:</span>{f.queue.length ? f.queue.map(q => <Chip key={q} p={s.procs[q - 1]} />) : <span className="muted small">—</span>}
              </div>;
            })}
          </div>
        </div>

        <div className="panel">
          <h2>Try a fix</h2>
          <div className="row-flex" style={{ alignItems: 'flex-end' }}>
            <Field label="Strategy">
              <select value={strategy} onChange={e => setStrategy(e.target.value)}>
                <option value="none">No fix (left fork first)</option>
                <option value="asym">Asymmetric pickup</option>
              </select>
            </Field>
            <button className="primary" onClick={() => apply(strategy === 'asym')}>Apply &amp; replay</button>
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>{strategy === 'asym'
            ? 'P5 picks up its right fork first. This breaks the circular wait, so at least one philosopher can always eat.'
            : 'Everyone takes the left fork, then the right. With round robin q = 1 they can all end up holding one fork each.'}</p>
        </div>
      </div>
    </div>
  );
}
const node = (i: number) => { const a = (i / 5) * 2 * Math.PI - Math.PI / 2; return { x: 150 + 78 * Math.cos(a), y: 105 + 78 * Math.sin(a) }; };

const INV = [{ name: 'High', short: 'H', label: 'high priority', color: '#2dd4bf' }, { name: 'Medium', short: 'M', label: 'medium priority', color: '#a78bfa' }, { name: 'Low', short: 'L', label: 'low (holds lock)', color: '#fbbf24' }];

function Inversion({ runs: [off, on], total, t, live }: { runs: SimState[]; total: number; t: number; live: boolean }) {
  return (
    <div className="panel">
      <h2>Priority inversion <span className="muted">same scenario, toggling priority inheritance · preemptive priority, lower number = more urgent</span></h2>
      {[off, on].map((s, k) => {
        const upto = live ? t : total;
        const idx = (n: string) => s.procs.findIndex(p => p.name === n);
        const col = (n: string) => s.trace.slice(0, upto).map(row => row[idx(n)] ?? '');
        const hBlocked = s.trace.map(row => row[idx('High')] === 'b');
        const waited = hBlocked.filter(Boolean).length;
        const release = hBlocked.lastIndexOf(true) + 1;
        const lCells = col('Low');
        const lSegs = runs(lCells, (c: Cell) => (c === 'R' ? { color: INV[2].color } : null));
        lSegs.forEach((g, j) => {
          const boosted = k === 1 && hBlocked.slice(g.start, g.start + g.len).some(Boolean);
          const unlocks = g.start < release && g.start + g.len >= release;
          g.label = j === 0 ? 'L · lock' : unlocks ? `L${boosted ? '↑' : ''} · unlock` : `L${boosted ? '↑' : ''}`;
        });
        const lanes: Lane[] = INV.map(r => ({
          name: <><b>{r.short}</b> <span className="muted small">{r.label}</span></>,
          segs: r.short === 'L' ? lSegs : runs(col(r.name), (c: Cell) => (c === 'R' ? { color: r.color, label: r.short } : c === 'b' ? { kind: 'blocked', label: `${r.short} blocked on lock held by L` } : null)),
        }));
        const high = s.procs[idx('High')];
        return (
          <div key={k} className="inv-row">
            <div>
              <b>{k ? 'With priority inheritance' : 'Without inheritance'}</b>
              <p className={`small ${k ? 'ok-text' : 'bad-text'}`}>{k
                ? `L inherits H's priority, releases the lock at t = ${release}, and H waits only ${waited} tick${waited === 1 ? '' : 's'}.`
                : `H waits ${waited} ticks because M keeps preempting L, so L cannot release the lock.`}</p>
              <p className="muted small">H finishes at t = {high.finish}</p>
            </div>
            <Timeline lanes={lanes} total={total} now={live ? t : undefined} step={1} />
          </div>
        );
      })}
      <p className="muted small" style={{ margin: '8px 0 0' }}>This is the bug that kept resetting the Mars Pathfinder lander in 1997. NASA fixed it by turning on priority inheritance remotely.</p>
    </div>
  );
}
