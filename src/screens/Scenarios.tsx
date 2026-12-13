import { useRef, useState, type ReactNode } from 'react';
import { ALGOS, COLORS, type Settings } from '../engine/engine';
import { compile, type ProcDef, type ScenarioDef } from '../engine/parse';
import { HeaderActions } from '../components';

const TAG_TONE: Record<string, string> = {
  Scheduling: 'teal', 'Critical section': 'red', 'Sync hardware': 'amber', Semaphores: 'teal', 'Classical problem': 'purple',
  Deadlock: 'red', Starvation: 'amber', Priority: 'teal', Inversion: 'red', 'Advanced scheduling': 'teal',
};

function mode(d: ScenarioDef) {
  if (d.sems.trim()) return 'Semaphores';
  if (/\btas\b/i.test(d.procs.map(p => p.text).join('\n'))) return `Spinlock · RR q=${d.settings.quantum}`;
  if (/\b(load|store)\b/i.test(d.procs.map(p => p.text).join('\n'))) return 'No sync';
  return d.settings.algo === 'RR' ? `RR q=${d.settings.quantum}` : d.settings.algo.startsWith('PRIO') ? 'Priority' : d.settings.algo;
}

// Trust boundary: imported files are checked field by field before they reach the parser.
function fromJson(text: string): ScenarioDef {
  const o = JSON.parse(text);
  if (typeof o !== 'object' || !o || typeof o.name !== 'string' || !Array.isArray(o.procs) || o.procs.length < 1 || o.procs.length > 8)
    throw new Error('Expected { "name": "...", "procs": [1 to 8 processes], "sems": "..." }');
  const procs: ProcDef[] = o.procs.map((p: Record<string, unknown>, i: number) => {
    if (typeof p?.name !== 'string' || typeof p.text !== 'string' || typeof p.arrival !== 'number' || typeof p.priority !== 'number')
      throw new Error(`Process ${i + 1} needs name, arrival, priority and text`);
    return { name: p.name.slice(0, 40), arrival: p.arrival, priority: p.priority, text: p.text };
  });
  const st = o.settings ?? {};
  const settings: Settings = {
    algo: ALGOS.some(a => a.id === st.algo) ? st.algo : 'RR',
    quantum: Number.isInteger(st.quantum) && st.quantum >= 1 && st.quantum <= 20 ? st.quantum : 2,
    inheritance: st.inheritance === true, aging: st.aging === true,
  };
  const def: ScenarioDef = { id: `import-${Date.now()}`, name: o.name.slice(0, 60), description: typeof o.description === 'string' ? o.description.slice(0, 200) : 'Imported scenario.', tags: ['Imported'], procs, sems: typeof o.sems === 'string' ? o.sems : '', settings };
  const { error } = compile(def);
  if (error) throw new Error(error);
  return def;
}

export function Scenarios({ library, setLibrary, current, open }: {
  library: ScenarioDef[]; setLibrary: (f: (l: ScenarioDef[]) => ScenarioDef[]) => void; current: ScenarioDef; open: (d: ScenarioDef) => void;
}) {
  const start = library.find(d => d.id === current.id) ?? library[0];
  const [draft, setDraft] = useState<ScenarioDef>(() => structuredClone(start));
  const [pi, setPi] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const saved = library.find(d => d.id === draft.id);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const { scenario, error } = compile(draft);
  const proc = draft.procs[Math.min(pi, draft.procs.length - 1)];
  const idx = draft.procs.indexOf(proc);

  const editCard = (d: ScenarioDef) => { setDraft(structuredClone(d)); setPi(0); setNotice(null); };
  const setProc = (patch: Partial<ProcDef>) => setDraft(d => ({ ...d, procs: d.procs.map((p, j) => (j === idx ? { ...p, ...patch } : p)) }));
  const num = (v: string) => (v === '' ? NaN : Number(v));
  const addCard = (d: ScenarioDef) => { setLibrary(l => [...l, d]); editCard(d); };

  // Across the whole scenario, does every semaphore get as many signal()s as wait()s?
  const unbalanced = scenario ? scenario.sems.map(x => {
    const count = (op: string) => scenario.procs.reduce((n, p) => n + p.script.filter(i => i.op === op && i.arg === x.name).length, 0);
    return { name: x.name, w: count('WAIT'), s: count('SIGNAL') };
  }).filter(x => x.w !== x.s) : [];

  const sem = draft.sems.match(/^\s*(?:mutex|sem)\s+(\w+)/m)?.[1] ?? 'mutex';
  const v = draft.procs.map(p => p.text).join('\n').match(/\b(?:LOAD|STORE)\s+(\w+)/i)?.[1] ?? 'counter';
  const palette: [string, string, string?][] = [
    ['CPU n', 'CPU 1'], ['IO n', 'IO 2'], ['LOAD x', `LOAD ${v}`], ['INC', 'INC'], ['DEC', 'DEC'], ['STORE x', `STORE ${v}`],
    ['wait(S)', `wait(${sem})`, 'amber'], ['signal(S)', `signal(${sem})`, 'green'], ['TestAndSet(L)', 'TAS lock', 'orange'], ['unlock(L)', 'UNLOCK lock', 'orange'],
    ['loop n … end', 'loop 2\n  CPU 1\nend', 'purple'],
  ];

  return (
    <>
      <HeaderActions>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try { addCard(fromJson(await f.text())); setNotice(`Imported "${f.name}".`); } catch (err) { setNotice(`Could not import ${f.name}: ${(err as Error).message}`); }
        }} />
        <button onClick={() => file.current?.click()}>Import JSON</button>
        <button className="primary" onClick={() => addCard({
          id: `custom-${Date.now()}`, name: `Custom scenario ${library.filter(d => d.id.startsWith('custom')).length + 1}`, description: 'Your own processes and scripts.',
          tags: ['Custom'], procs: [{ name: 'Proc 1', arrival: 0, priority: 1, text: 'CPU 3' }], sems: '', settings: { algo: 'RR', quantum: 2, inheritance: false, aging: false },
        })}>+ New scenario</button>
      </HeaderActions>

      <div className="page scen-grid">
        <div>
          <h1>Preset scenarios</h1>
          <p className="muted small" style={{ margin: '0 0 14px' }}>Each preset loads processes, scripts, an algorithm and a sync mode, ready to run for the demo. Click a card to edit it.</p>
          {notice && <div className={`banner ${notice.startsWith('Could') ? 'bad' : 'good'}`} style={{ marginBottom: 12 }} role="status">{notice}</div>}
          <div className="cards">
            {library.map(d => (
              <div key={d.id} className={`card ${d.id === draft.id ? 'on' : ''}`} onClick={() => editCard(d)}>
                <div className="row-flex">{(d.tags ?? []).map(t => <span key={t} className={`tag ${TAG_TONE[t] ?? ''}`}>{t}</span>)}</div>
                <h3>{d.name}</h3>
                <p className="muted small">{d.description}</p>
                <div className="row-between">
                  <span className="muted small">{d.procs.length} process{d.procs.length > 1 ? 'es' : ''} · {mode(d)}</span>
                  <button className={d.id === draft.id ? 'primary' : ''} onClick={e => { e.stopPropagation(); open(d); }}
                    title={d.id === draft.id && dirty ? 'Opens the saved version. Save first to include your edits.' : 'Open in the simulator'}>
                    {d.id === draft.id ? 'Editing · Load ▸' : 'Load ▸'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel editor">
          <h2>Process editor <span className="muted">{draft.name} · P{idx + 1} {proc.name}</span></h2>
          <div className="row-flex" role="tablist" aria-label="Processes">
            {draft.procs.map((p, j) => (
              <button key={j} role="tab" aria-selected={j === idx} className={`proc-tab ${j === idx ? 'on' : ''}`} onClick={() => setPi(j)} title={p.name}>
                <span className="chip" style={{ background: COLORS[j % COLORS.length] }}>P{j + 1}</span>
              </button>
            ))}
            <button className="proc-tab" disabled={draft.procs.length >= 8} title="Add a process" aria-label="Add a process"
              onClick={() => { setDraft(d => ({ ...d, procs: [...d.procs, { name: `Proc ${d.procs.length + 1}`, arrival: 0, priority: 1, text: 'CPU 3' }] })); setPi(draft.procs.length); }}>+</button>
          </div>
          <label className="field wide"><span>Name</span><input value={proc.name} onChange={e => setProc({ name: e.target.value })} /></label>
          <div className="row-flex" style={{ alignItems: 'flex-end' }}>
            <label className="field"><span>Arrival</span><input type="number" min={0} value={Number.isNaN(proc.arrival) ? '' : proc.arrival} onChange={e => setProc({ arrival: num(e.target.value) })} /></label>
            <label className="field"><span>Priority</span><input type="number" min={0} value={Number.isNaN(proc.priority) ? '' : proc.priority} onChange={e => setProc({ priority: num(e.target.value) })} /></label>
            <div className="field"><span>Color</span><div className="color-box"><span className="chip" style={{ background: COLORS[idx % COLORS.length] }}>P{idx + 1}</span></div></div>
          </div>
          <div className="field wide"><span>Script</span></div>
          <CodeEditor value={proc.text} onChange={text => setProc({ text })} label={`${proc.name} script`} palette={palette} />
          <label className="field wide"><span>Semaphores (one per line: "mutex m" or "sem empty 5")</span>
            <textarea rows={3} value={draft.sems} spellCheck={false} onChange={e => setDraft(d => ({ ...d, sems: e.target.value }))} /></label>

          {error ? <div className="check-line bad" role="alert">✗ {error}</div>
            : unbalanced.length ? <div className="check-line warn">⚠ Script valid, but {unbalanced.map(x => `wait(${x.name}) runs ${x.w}× and signal(${x.name}) ${x.s}×`).join('; ')}. Some process may block forever.</div>
            : <div className="check-line ok">✓ Script valid <span>every wait() has a matching signal()</span></div>}

          <div className="row-between" style={{ marginTop: 14 }}>
            <button disabled={draft.procs.length < 2} onClick={() => { setDraft(d => ({ ...d, procs: d.procs.filter((_, j) => j !== idx) })); setPi(Math.max(0, idx - 1)); }}>Remove process</button>
            <div className="row-flex">
              <button disabled={!dirty} onClick={() => saved && editCard(saved)}>Cancel</button>
              <button className="primary" disabled={!!error || !dirty} onClick={() => { setLibrary(l => l.map(d => (d.id === draft.id ? structuredClone(draft) : d))); setNotice(`Saved "${draft.name}". Press Load to run it.`); }}>Save process</button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const KEYWORDS: [RegExp, string][] = [[/#.*$/, 'c-comment'], [/\bwait\s*\(\w*\)/i, 'c-wait'], [/\bsignal\s*\(\w*\)/i, 'c-signal'], [/\b(?:tas|unlock)\b/i, 'c-lock'], [/^\s*(?:loop\b.*|end)\s*$/i, 'c-loop']];

function highlight(line: string): ReactNode[] {
  for (const [re, cls] of KEYWORDS) {
    const m = line.match(re);
    if (m && m.index !== undefined) return [...highlight(line.slice(0, m.index)), <span key={m.index} className={cls}>{m[0]}</span>, ...highlight(line.slice(m.index + m[0].length))];
  }
  return line ? [line] : [];
}

// A textarea over a highlighted copy of the same text, plus line numbers and a click-to-insert palette.
function CodeEditor({ value, onChange, label, palette }: { value: string; onChange: (v: string) => void; label: string; palette: [string, string, string?][] }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const hl = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const lines = value.split('\n');
  const sync = () => {
    if (!ta.current) return;
    if (hl.current) { hl.current.scrollTop = ta.current.scrollTop; hl.current.scrollLeft = ta.current.scrollLeft; }
    if (gutter.current) gutter.current.scrollTop = ta.current.scrollTop;
  };
  const insert = (snippet: string) => {
    const el = ta.current!;
    const at = el.selectionStart ?? value.length;
    const lineEnd = value.indexOf('\n', at) === -1 ? value.length : value.indexOf('\n', at);
    const indent = value.slice(value.lastIndexOf('\n', at - 1) + 1).match(/^\s*/)![0];
    const text = `\n${snippet.split('\n').map(l => indent + l).join('\n')}`;
    const next = value.slice(0, lineEnd) + text + value.slice(lineEnd);
    onChange(value.trim() ? next : snippet);
    requestAnimationFrame(() => { el.focus(); const pos = value.trim() ? lineEnd + text.length : snippet.length; el.setSelectionRange(pos, pos); });
  };
  return (
    <>
      <div className="code">
        <pre className="gutter" ref={gutter} aria-hidden>{lines.map((_, i) => i + 1).join('\n')}</pre>
        <div className="code-body">
          <pre className="hl" ref={hl} aria-hidden>{lines.map((l, i) => <div key={i}>{highlight(l)}{'\n'}</div>)}</pre>
          <textarea ref={ta} value={value} spellCheck={false} aria-label={label} wrap="off" onChange={e => onChange(e.target.value)} onScroll={sync} />
        </div>
      </div>
      <div className="muted small" style={{ margin: '12px 0 6px' }}>Instruction palette · click to insert below the cursor</div>
      <div className="palette">{palette.map(([k, snip, tone]) => <button key={k} className={`ins ${tone ?? ''}`} onClick={() => insert(snip)}>{k}</button>)}</div>
    </>
  );
}
