import type { Cell, Metrics, PCB, SimState } from './engine/engine';
import type { useSim } from './useSim';

export const Chip = ({ p }: { p: Pick<PCB, 'pid' | 'color' | 'name'> }) =>
  <span className="chip" style={{ background: p.color }} title={p.name}>P{p.pid}</span>;

export const StateBadge = ({ state }: { state: PCB['state'] }) =>
  <span className={`state ${state}`}>{state === 'io' ? 'I/O wait' : state[0].toUpperCase() + state.slice(1)}</span>;

const fmt = (v: number | null, d = 1) => (v === null ? '–' : v.toFixed(d));

export function Tiles({ m }: { m: Metrics }) {
  const tiles: [string, string][] = [
    ['Avg waiting', fmt(m.avgWaiting)], ['Avg turnaround', fmt(m.avgTurnaround)], ['Avg response', fmt(m.avgResponse)],
    ['CPU utilisation', `${Math.round(m.utilisation * 100)}%`], ['Context switches', String(m.switches)], ['Busy-wait ticks', String(m.busyWait)],
  ];
  return <div className="tiles">{tiles.map(([k, v]) => <div className="tile" key={k}><div className="v">{v}</div><div className="k">{k}</div></div>)}</div>;
}

export function Log({ s }: { s: SimState }) {
  const rows = s.log.slice(-300).reverse();
  return (
    <div className="log" aria-live="polite">
      {rows.length ? rows.map((l, i) => <div key={s.log.length - i} className={l.kind}><span className="t">t={l.t}</span><span>{l.msg}</span></div>)
        : <span className="empty">Press Step or Play to start the clock.</span>}
    </div>
  );
}

const cellStyle = (c: Cell, color: string): React.CSSProperties => {
  switch (c) {
    case 'R': return { background: color };
    case 'S': return { background: `repeating-linear-gradient(45deg, ${color}, ${color} 3px, transparent 3px, transparent 6px)` };
    case 'r': return { background: color, opacity: 0.18 };
    case 'b': return { background: 'repeating-linear-gradient(-45deg, #ff6b6b55, #ff6b6b55 2px, transparent 2px, transparent 5px)' };
    case 'i': return { background: '#f5b94155' };
    default: return {};
  }
};

// One row per process, one cell per tick.
export function Gantt({ s, minTicks = 30 }: { s: SimState; minTicks?: number }) {
  const T = Math.max(s.trace.length, minTicks);
  const w = T > 80 ? 10 : T > 45 ? 16 : 24;
  return (
    <div className="gantt">
      {s.procs.map((p, i) => (
        <div className="row" key={p.pid}>
          <div className="name"><Chip p={p} /> {p.name}</div>
          {Array.from({ length: T }, (_, t) => <div key={t} className="cell" style={{ width: w, ...cellStyle(s.trace[t]?.[i] ?? '', p.color) }} title={`t=${t}`} />)}
        </div>
      ))}
      <div className="axis">{Array.from({ length: T }, (_, t) => <span key={t} style={{ width: w }}>{t % 5 === 0 ? t : ''}</span>)}</div>
      <div className="legend">
        <span><i style={{ background: '#5b8cff' }} />Running</span>
        <span><i style={cellStyle('S', '#5b8cff')} />Spinning</span>
        <span><i style={cellStyle('r', '#5b8cff')} />Ready</span>
        <span><i style={cellStyle('b', '')} />Blocked</span>
        <span><i style={cellStyle('i', '')} />I/O</span>
      </div>
    </div>
  );
}

// Single CPU row with merged segments, used for side-by-side comparisons.
export function Segments({ s, total }: { s: SimState; total: number }) {
  const segs: { pid: number | null; len: number }[] = [];
  for (const x of s.timeline) {
    const last = segs[segs.length - 1];
    if (last && last.pid === x.pid) last.len++; else segs.push({ pid: x.pid, len: 1 });
  }
  return (
    <div className="segs">
      {segs.map((g, i) => {
        const p = g.pid ? s.procs[g.pid - 1] : null;
        return <div key={i} style={{ flex: `0 0 calc(${(g.len / total) * 100}% - 1px)`, background: p ? p.color : 'transparent', border: p ? 'none' : '1px dashed var(--border)' }}
          title={`${p ? p.name : 'idle'} × ${g.len}`}>{p && g.len / total > 0.03 ? `P${p.pid}` : ''}</div>;
      })}
    </div>
  );
}

export function Playback({ sim }: { sim: ReturnType<typeof useSim> }) {
  const over = sim.s.done || sim.s.deadlock !== null;
  return (
    <>
      <button onClick={sim.back} disabled={!sim.canBack} title="Rewind one tick">◂ Back</button>
      <button className="primary" onClick={() => sim.setPlaying(!sim.playing)} disabled={over}>{sim.playing ? '❚❚ Pause' : '▶ Play'}</button>
      <button onClick={sim.forward} disabled={over}>Step ▸</button>
      <button onClick={sim.toEnd} disabled={over}>Run to end</button>
      <button onClick={sim.reset} disabled={!sim.canBack}>Reset</button>
      <select value={sim.speed} onChange={e => sim.setSpeed(+e.target.value)} aria-label="Speed">
        <option value={900}>Slow</option><option value={400}>Normal</option><option value={120}>Fast</option>
      </select>
    </>
  );
}
