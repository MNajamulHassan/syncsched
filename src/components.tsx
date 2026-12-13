import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PCB, SimState } from './engine/engine';
import type { useSim } from './useSim';

export const Chip = ({ p, big }: { p: Pick<PCB, 'pid' | 'color' | 'name'>; big?: boolean }) =>
  <span className={`chip${big ? ' big' : ''}`} style={{ background: p.color }} title={p.name}>P{p.pid}</span>;

export const StateBadge = ({ state }: { state: PCB['state'] }) =>
  <span className={`state ${state}`}>{state === 'io' ? 'I/O wait' : state[0].toUpperCase() + state.slice(1)}</span>;

// Each screen puts its own actions into the right side of the app header.
export const HeaderSlot = createContext<HTMLElement | null>(null);
export function HeaderActions({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  return slot ? createPortal(children, slot) : null;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function Log({ s }: { s: SimState }) {
  const rows = s.log.slice(-300).reverse();
  return (
    <div className="log" aria-live="polite">
      {rows.length ? rows.map((l, i) => <div key={s.log.length - i} className={`${l.kind}${i === 0 ? ' latest' : ''}`}><span className="t">t={String(l.t).padStart(2, '0')}</span><span>{l.msg}</span></div>)
        : <span className="empty">Press Step or Play to start the clock.</span>}
    </div>
  );
}

// Anything Controls can drive: a useSim result, or a simple tick counter.
export type Player = Pick<ReturnType<typeof useSim>, 'playing' | 'setPlaying' | 'speed' | 'setSpeed' | 'forward' | 'back' | 'reset' | 'toEnd' | 'canBack'> & { s: { done: boolean; deadlock: unknown } };

const SPEEDS = [[900, '0.5×'], [400, '1×'], [150, '2×'], [50, '4×']] as const;

// Back / Play / Step as in the Figma toolbar. ⏭ runs to the end (handy in a demo).
export function Controls({ sim, reset = true }: { sim: Player; reset?: boolean }) {
  const over = sim.s.done || sim.s.deadlock !== null;
  const sp = SPEEDS.findIndex(([ms]) => ms === sim.speed);
  return (
    <div className="controls">
      {reset && <button className="icon" onClick={sim.reset} disabled={!sim.canBack} title="Reset to t = 0" aria-label="Reset">↺</button>}
      <button onClick={sim.back} disabled={!sim.canBack} title="Rewind one tick">◂ Back</button>
      <button className="primary" onClick={() => sim.setPlaying(!sim.playing)} disabled={over}>{sim.playing ? '❚❚ Pause' : '▶ Play'}</button>
      <button onClick={sim.forward} disabled={over}>Step ▸</button>
      <button className="icon" onClick={sim.toEnd} disabled={over} title="Run to end" aria-label="Run to end">⏭</button>
      <button className="icon" onClick={() => sim.setSpeed(SPEEDS[(sp + 1) % SPEEDS.length][0])} title="Playback speed">{SPEEDS[sp]?.[1] ?? '1×'}</button>
    </div>
  );
}

export const Clock = ({ t }: { t: number }) => <div className="clock"><span>CLOCK</span><b>t = {t}</b></div>;

export interface Seg { start: number; len: number; color?: string; label?: string; kind?: 'run' | 'spin' | 'blocked' | 'io' }
export interface Lane { name: ReactNode; segs: Seg[] }

// Merge per-tick values into runs: value -> segment props, or null for a gap.
export function runs<T>(ticks: T[], toSeg: (v: T, start: number) => Omit<Seg, 'start' | 'len'> | null, key: (v: T) => unknown = v => v): Seg[] {
  const out: Seg[] = [];
  ticks.forEach((v, t) => {
    const seg = toSeg(v, t);
    const last = out[out.length - 1];
    if (seg && last && last.start + last.len === t && key(ticks[t - 1]) === key(v)) last.len++;
    else if (seg) out.push({ start: t, len: 1, ...seg });
  });
  return out;
}

// Horizontal timeline with a shared axis. `now` draws the red marker and shades future ticks;
// onSeek makes the chart a scrubber (click or drag to jump to a tick).
// tickWidth: fixed pixels per tick; long runs then scroll sideways and follow the now marker.
export function Timeline({ lanes, total, now, onSeek, step = 1, tickWidth }: { lanes: Lane[]; total: number; now?: number; onSeek?: (t: number) => void; step?: number; tickWidth?: number }) {
  const track = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !tickWidth || now === undefined) return;
    const x = 150 + now * tickWidth;
    if (x < el.scrollLeft + 150 || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = x - el.clientWidth / 2;
  }, [now, tickWidth]);
  const pct = (t: number) => `${(t / total) * 100}%`;
  const seek = (e: React.PointerEvent) => {
    if (!onSeek || !track.current || (e.type === 'pointermove' && e.buttons !== 1)) return;
    const r = track.current.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(total, Math.round(((e.clientX - r.left) / r.width) * total))));
  };
  return (
    <div className="timeline-scroll" ref={scroller} style={{ overflowX: tickWidth ? 'auto' : 'visible' }}>
    <div className="timeline" style={tickWidth ? { width: `max(100%, ${150 + total * tickWidth}px)` } : undefined}>
      {lanes.map((l, i) => (
        <div className="lane" key={i}>
          <div className="lname">{l.name}</div>
          <div className="ltrack">
            {l.segs.map((g, j) => (
              <div key={j} className={`seg ${g.kind ?? 'run'}`} style={{ left: pct(g.start), width: `calc(${pct(g.len)} - 2px)`, background: g.kind === 'blocked' ? undefined : g.color }}
                title={`${g.label ?? ''} t=${g.start}–${g.start + g.len}`}>{(tickWidth ? g.len * tickWidth >= 24 : g.len / total > 0.035) ? g.label : ''}</div>
            ))}
          </div>
        </div>
      ))}
      <div className="lane axis">
        <div className="lname" />
        <div className="ltrack" ref={track} onPointerDown={seek} onPointerMove={seek} style={{ cursor: onSeek ? 'ew-resize' : undefined }}>
          {Array.from({ length: Math.floor(total / step) + 1 }, (_, k) => <span key={k} style={{ left: pct(k * step) }}>{k * step}</span>)}
        </div>
      </div>
      {now !== undefined && <div className="overlay">
        <div className="lname" />
        <div className="otrack">
          <div className="future" style={{ left: pct(now) }} />
          <div className="now" style={{ left: pct(now) }}><span>now</span></div>
        </div>
      </div>}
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
