import { useMemo, useState } from 'react';
import { COLORS, metrics, runToEnd, type Algo, type Scenario } from '../engine/engine';
import { COMPARE_WORKLOAD } from '../engine/presets';
import { Segments } from '../components';

type Row = { arrival: number; burst: number; priority: number };
const OPTIONS: { id: Algo; label: string; short: string }[] = [
  { id: 'FCFS', label: 'First-come first-served', short: 'FCFS' },
  { id: 'SJF', label: 'Shortest job first', short: 'SJF' },
  { id: 'SRTF', label: 'Shortest remaining time first', short: 'SRTF' },
  { id: 'RR', label: 'Round robin', short: 'RR' },
  { id: 'PRIO', label: 'Priority (non-preemptive)', short: 'Priority' },
  { id: 'PRIO_P', label: 'Priority (preemptive)', short: 'Priority-P' },
  { id: 'MLFQ', label: 'Multilevel feedback queue', short: 'MLFQ' },
];
const clampInt = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(+v) || lo));

export function Compare() {
  const [rows, setRows] = useState<Row[]>(COMPARE_WORKLOAD);
  const [picked, setPicked] = useState<Algo[]>(['FCFS', 'SJF', 'SRTF', 'RR', 'PRIO']);
  const [quantum, setQuantum] = useState(2);

  const results = useMemo(() => {
    const sc: Scenario = { sems: [], procs: rows.map((r, i) => ({ name: `P${i + 1}`, arrival: r.arrival, priority: r.priority, script: Array(r.burst).fill({ op: 'CPU' }) })) };
    return OPTIONS.filter(o => picked.includes(o.id)).map(o => {
      const s = runToEnd(sc, { algo: o.id, quantum, inheritance: false, aging: false });
      return { ...o, short: o.id === 'RR' ? `RR q=${quantum}` : o.short, s, m: metrics(s) };
    });
  }, [rows, picked, quantum]);

  const total = Math.max(1, ...results.map(r => r.s.t));
  const best = (k: 'avgWaiting' | 'avgTurnaround' | 'avgResponse' | 'switches') => Math.min(...results.map(r => r.m[k] ?? Infinity));
  const setRow = (i: number, k: keyof Row, v: number) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  const exportCsv = () => {
    const lines = ['algorithm,avg_waiting,avg_turnaround,avg_response,context_switches',
      ...results.map(r => [r.short, r.m.avgWaiting?.toFixed(2), r.m.avgTurnaround?.toFixed(2), r.m.avgResponse?.toFixed(2), r.m.switches].join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = 'syncsched-compare.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  const bw = results.length ? results.reduce((a, b) => ((b.m.avgWaiting ?? 1e9) < (a.m.avgWaiting ?? 1e9) ? b : a)) : null;
  const br = results.length ? results.reduce((a, b) => ((b.m.avgResponse ?? 1e9) < (a.m.avgResponse ?? 1e9) ? b : a)) : null;

  return (
    <>
      <div className="toolbar">
        <span className="muted">The same workload under every selected algorithm. Edit any number and the results update instantly.</span>
        <button style={{ marginLeft: 'auto' }} onClick={exportCsv} disabled={!results.length}>Export CSV</button>
      </div>
      <div className="page" style={{ gridTemplateColumns: '340px minmax(0,1fr)' }}>
        <div className="stack">
          <div className="panel">
            <h2>Workload <span className="muted">same input for every algorithm</span></h2>
            <table>
              <thead><tr><th>PID</th><th>Arrival</th><th>Burst</th><th>Priority</th><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td><span className="chip" style={{ background: COLORS[i % COLORS.length] }}>P{i + 1}</span></td>
                    <td><input type="number" min={0} value={r.arrival} style={{ width: 56 }} aria-label={`P${i + 1} arrival`} onChange={e => setRow(i, 'arrival', clampInt(e.target.value, 0, 99))} /></td>
                    <td><input type="number" min={1} value={r.burst} style={{ width: 56 }} aria-label={`P${i + 1} burst`} onChange={e => setRow(i, 'burst', clampInt(e.target.value, 1, 50))} /></td>
                    <td><input type="number" min={0} value={r.priority} style={{ width: 56 }} aria-label={`P${i + 1} priority`} onChange={e => setRow(i, 'priority', clampInt(e.target.value, 0, 20))} /></td>
                    <td><button aria-label={`Remove P${i + 1}`} disabled={rows.length < 2} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row-flex" style={{ marginTop: 10 }}>
              <button onClick={() => setRows(rs => [...rs, { arrival: rs.length, burst: 3, priority: 1 }])} disabled={rows.length >= 8}>Add process</button>
              <button onClick={() => setRows(COMPARE_WORKLOAD)}>Reset</button>
            </div>
            <p className="muted small">Lower number = higher priority.</p>
          </div>
          <div className="panel">
            <h2>Algorithms to compare</h2>
            <div className="stack" style={{ gap: 8 }}>
              {OPTIONS.map(o => (
                <label className="check" key={o.id}>
                  <input type="checkbox" checked={picked.includes(o.id)} onChange={e => setPicked(p => (e.target.checked ? [...p, o.id] : p.filter(x => x !== o.id)))} />
                  {o.label}
                  {o.id === 'RR' && <> · q = <input type="number" min={1} max={20} value={quantum} style={{ width: 52 }} aria-label="Round robin quantum" onChange={e => setQuantum(clampInt(e.target.value, 1, 20))} /></>}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="stack">
          {!results.length ? <div className="panel empty">Pick at least one algorithm.</div> : <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <BarChart title="Average waiting time" results={results.map(r => ({ label: r.short, v: r.m.avgWaiting ?? 0 }))} color="#3ecf8e" />
              <BarChart title="Average response time" results={results.map(r => ({ label: r.short, v: r.m.avgResponse ?? 0 }))} color="#5b8cff" />
            </div>
            <div className="panel">
              <h2>Results table</h2>
              <table>
                <thead><tr><th>Algorithm</th><th>Avg waiting</th><th>Avg turnaround</th><th>Avg response</th><th>Context switches</th></tr></thead>
                <tbody>
                  {results.map(r => (
                    <tr key={r.id}>
                      <td><b>{r.short}</b></td>
                      {(['avgWaiting', 'avgTurnaround', 'avgResponse', 'switches'] as const).map(k => {
                        const v = r.m[k] ?? 0, isBest = results.length > 1 && v === best(k);
                        return <td key={k} className={isBest ? 'best' : ''}>{k === 'switches' ? v : v.toFixed(1)}{isBest && ' ★'}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panel">
              <h2>Timelines side by side <span className="muted">t = 0 … {total}</span></h2>
              <div className="stack" style={{ gap: 10 }}>
                {results.map(r => (
                  <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '90px 1fr', alignItems: 'center' }}>
                    <span className="muted small">{r.short}</span><Segments s={r.s} total={total} />
                  </div>
                ))}
                <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr' }}>
                  <span />
                  <div className="row-flex small muted" style={{ justifyContent: 'space-between' }}>
                    {Array.from({ length: 8 }, (_, i) => <span key={i}>{Math.round((total * i) / 7)}</span>)}
                  </div>
                </div>
              </div>
              {bw && br && results.length > 1 && (
                <div className="banner" style={{ background: 'var(--panel2)', marginTop: 14 }}>
                  <b style={{ color: 'var(--accent)' }}>Insight </b>
                  {bw.id === br.id
                    ? `${bw.short} wins on both waiting (${bw.m.avgWaiting?.toFixed(1)}) and response time (${br.m.avgResponse?.toFixed(1)}) for this workload.`
                    : `${bw.short} gives the lowest average waiting time (${bw.m.avgWaiting?.toFixed(1)}), but ${br.short} responds fastest (${br.m.avgResponse?.toFixed(1)}) at the cost of ${br.m.switches} context switches.`}
                </div>
              )}
            </div>
          </>}
        </div>
      </div>
    </>
  );
}

function BarChart({ title, results, color }: { title: string; results: { label: string; v: number }[]; color: string }) {
  const max = Math.max(1, ...results.map(r => r.v));
  const min = Math.min(...results.map(r => r.v));
  return (
    <div className="panel">
      <h2>{title} <span className="muted">ticks · lower is better</span></h2>
      <div className="bars">
        {results.map(r => (
          <div className="b" key={r.label}>
            <span className={r.v === min ? 'best' : ''}>{r.v.toFixed(1)}</span>
            <div style={{ height: `${(r.v / max) * 100}%`, background: color, opacity: r.v === min ? 1 : 0.45, minHeight: 2 }} />
            <span className="lbl">{r.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
