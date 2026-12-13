// SyncSched engine: pure functions, no UI. step(state) runs exactly one clock tick.

export type Op = 'CPU' | 'IO' | 'LOAD' | 'INC' | 'DEC' | 'STORE' | 'WAIT' | 'SIGNAL' | 'TAS' | 'UNLOCK';
export interface Instr { op: Op; arg?: string; n?: number }
export type Algo = 'FCFS' | 'SJF' | 'SRTF' | 'RR' | 'PRIO' | 'PRIO_P' | 'MLFQ';
export type PState = 'new' | 'ready' | 'running' | 'blocked' | 'io' | 'done';

export const ALGOS: { id: Algo; label: string }[] = [
  { id: 'FCFS', label: 'First-come first-served' },
  { id: 'SJF', label: 'Shortest job first' },
  { id: 'SRTF', label: 'Shortest remaining time first' },
  { id: 'RR', label: 'Round robin' },
  { id: 'PRIO', label: 'Priority (non-preemptive)' },
  { id: 'PRIO_P', label: 'Priority (preemptive)' },
  { id: 'MLFQ', label: 'Multilevel feedback queue' },
];
export const MLFQ_QUANTA = [2, 4, Infinity];
export const COLORS = ['#5b8cff', '#3ecf8e', '#f5b941', '#c084fc', '#ff7a59', '#2dd4bf', '#f472b6', '#a3e635'];
const STARVE_LIMIT = 20;
const AGING_EVERY = 5;

export interface Settings { algo: Algo; quantum: number; inheritance: boolean; aging: boolean }
export interface ProcSpec { name: string; arrival: number; priority: number; script: Instr[] }
export interface SemSpec { name: string; init: number; mutex: boolean }
export interface Scenario { procs: ProcSpec[]; sems: SemSpec[]; memory?: Record<string, number> }

export interface PCB {
  pid: number; name: string; color: string; arrival: number;
  basePrio: number; prio: number; script: Instr[]; pc: number; state: PState;
  reg: number; ioLeft: number; firstRun: number; finish: number;
  wait: number; readyRun: number; qUsed: number; level: number;
  blockedOn: string | null; loadVer: Record<string, number>; starved: boolean;
}
export interface Sem { name: string; value: number; queue: number[]; mutex: boolean; owner: number | null }
export type LogKind = 'info' | 'sched' | 'sync' | 'warn' | 'error';
export interface LogEntry { t: number; kind: LogKind; msg: string }
export interface Tick { pid: number | null; spin: boolean }
// Per-tick, per-process cell for the Gantt chart: R run, S spin, r ready, b blocked, i I/O, '' not present.
export type Cell = 'R' | 'S' | 'r' | 'b' | 'i' | '';

export interface SimState {
  t: number; procs: PCB[]; ready: number[]; running: number | null; last: number | null;
  sems: Record<string, Sem>; locks: Record<string, number | null>;
  mem: Record<string, number>; memVer: Record<string, number>;
  timeline: Tick[]; trace: Cell[][]; log: LogEntry[];
  switches: number; busyWait: number; done: boolean; deadlock: number[] | null; settings: Settings;
}

export function init(sc: Scenario, settings: Settings): SimState {
  const procs: PCB[] = sc.procs.map((p, i) => ({
    pid: i + 1, name: p.name, color: COLORS[i % COLORS.length], arrival: p.arrival,
    basePrio: p.priority, prio: p.priority, script: p.script, pc: 0, state: 'new',
    reg: 0, ioLeft: 0, firstRun: -1, finish: -1, wait: 0, readyRun: 0, qUsed: 0, level: 0,
    blockedOn: null, loadVer: {}, starved: false,
  }));
  const mem: Record<string, number> = { ...(sc.memory ?? {}) };
  for (const p of sc.procs) for (const i of p.script) if ((i.op === 'LOAD' || i.op === 'STORE') && !(i.arg! in mem)) mem[i.arg!] = 0;
  const sems: Record<string, Sem> = {};
  for (const s of sc.sems) sems[s.name] = { name: s.name, value: s.init, queue: [], mutex: s.mutex, owner: null };
  return {
    t: 0, procs, ready: [], running: null, last: null, sems, locks: {},
    mem, memVer: {}, timeline: [], trace: [], log: [],
    switches: 0, busyWait: 0, done: procs.length === 0, deadlock: null, settings,
  };
}

export const remaining = (p: PCB) => p.script.slice(p.pc).filter(i => i.op !== 'IO').length;
export const halted = (s: SimState) => s.done || s.deadlock !== null;
export const instrText = (i: Instr) =>
  i.op === 'WAIT' ? `wait(${i.arg})` : i.op === 'SIGNAL' ? `signal(${i.arg})`
  : i.op === 'IO' ? `IO ${i.n}` : i.arg ? `${i.op} ${i.arg}` : i.op;

export function step(prev: SimState): SimState {
  if (halted(prev)) return prev;
  const s: SimState = structuredClone(prev);
  const { t, settings: cfg } = s;
  const P = (pid: number) => s.procs[pid - 1];
  const log = (kind: LogKind, msg: string) => s.log.push({ t, kind, msg });
  const toReady = (p: PCB) => { p.state = 'ready'; p.readyRun = 0; s.ready.push(p.pid); };
  const finishIfDone = (p: PCB, at = t + 1) => {
    if (p.pc < p.script.length) return false;
    p.state = 'done'; p.finish = at; log('info', `${p.name} finished`);
    return true;
  };

  // 1. Arrivals
  for (const p of s.procs) if (p.state === 'new' && p.arrival <= t) { toReady(p); log('info', `${p.name} arrived`); }

  // 2. I/O completions
  for (const p of s.procs) {
    if (p.state !== 'io') continue;
    if (p.ioLeft > 0) { p.ioLeft--; continue; }
    if (!finishIfDone(p, t)) { toReady(p); log('info', `${p.name} finished I/O`); }
  }

  // 3. Scheduler decision: preempt the running process if the policy says so
  if (s.running !== null) {
    const r = P(s.running);
    const others = s.ready.map(P);
    let why = '';
    if (cfg.algo === 'RR' && r.qUsed >= cfg.quantum) {
      if (others.length) why = `quantum of ${cfg.quantum} expired`; else r.qUsed = 0;
    } else if (cfg.algo === 'SRTF') {
      const b = others.find(o => remaining(o) < remaining(r));
      if (b) why = `${b.name} has a shorter remaining time (${remaining(b)} < ${remaining(r)})`;
    } else if (cfg.algo === 'PRIO_P') {
      const b = others.find(o => o.prio < r.prio);
      if (b) why = `${b.name} has a higher priority (${b.prio} < ${r.prio})`;
    } else if (cfg.algo === 'MLFQ') {
      if (r.qUsed >= MLFQ_QUANTA[r.level]) {
        r.level = Math.min(r.level + 1, MLFQ_QUANTA.length - 1);
        log('sched', `${r.name} used its quantum, demoted to level ${r.level}`);
        if (others.length) why = 'quantum expired'; else r.qUsed = 0;
      } else {
        const b = others.find(o => o.level < r.level);
        if (b) why = `${b.name} is in a higher queue (level ${b.level})`;
      }
    }
    if (why) { r.qUsed = 0; s.running = null; toReady(r); log('sched', `Preempted ${r.name}: ${why}`); }
  }

  // 4. Dispatch
  if (s.running === null && s.ready.length) {
    const pid = pick(s);
    s.ready.splice(s.ready.indexOf(pid), 1);
    const p = P(pid);
    p.state = 'running'; p.qUsed = 0; p.readyRun = 0;
    if (cfg.aging && p.prio < p.basePrio && !isInheriting(s, p)) p.prio = p.basePrio;
    if (p.firstRun < 0) p.firstRun = t;
    if (s.last !== null && s.last !== pid) s.switches++;
    s.running = pid;
    log('sched', `Dispatched ${p.name} (${dispatchReason(s, p)})`);
  }

  // 5. Execute one instruction
  let spin = false;
  const ranPid = s.running;
  if (s.running !== null) {
    const p = P(s.running);
    const ins = p.script[p.pc];
    const block = () => { p.state = 'blocked'; s.running = null; };
    switch (ins.op) {
      case 'CPU': p.pc++; break;
      case 'LOAD': p.reg = s.mem[ins.arg!] ?? 0; p.loadVer[ins.arg!] = s.memVer[ins.arg!] ?? 0; p.pc++; break;
      case 'INC': p.reg++; p.pc++; break;
      case 'DEC': p.reg--; p.pc++; break;
      case 'STORE': {
        const v = ins.arg!;
        if (p.loadVer[v] !== undefined && p.loadVer[v] !== (s.memVer[v] ?? 0))
          log('error', `Lost update: ${p.name} wrote ${v} = ${p.reg} from a stale read. ${v} changed after it was loaded, so another process's update was lost`);
        s.mem[v] = p.reg; s.memVer[v] = (s.memVer[v] ?? 0) + 1; delete p.loadVer[v]; p.pc++;
        break;
      }
      case 'WAIT': {
        const sem = s.sems[ins.arg!];
        if (sem.value > 0) {
          sem.value--; if (sem.mutex) sem.owner = p.pid; p.pc++;
          log('sync', `${p.name}: wait(${sem.name}) succeeded, ${sem.name} = ${sem.value}`);
        } else {
          block(); p.blockedOn = sem.name; sem.queue.push(p.pid);
          log('sync', `${p.name} blocked on ${sem.name} (value is 0)`);
          if (cfg.inheritance && sem.mutex && sem.owner !== null) {
            const o = P(sem.owner);
            if (p.prio < o.prio) { o.prio = p.prio; log('sync', `${o.name} inherits priority ${p.prio} from ${p.name}`); }
          }
        }
        break;
      }
      case 'SIGNAL': {
        const sem = s.sems[ins.arg!];
        p.pc++;
        if (sem.mutex && sem.owner === p.pid) { sem.owner = null; if (p.prio !== p.basePrio && cfg.inheritance) { p.prio = p.basePrio; log('sync', `${p.name} drops back to priority ${p.basePrio}`); } }
        const w = sem.queue.shift();
        if (w !== undefined) {
          const wp = P(w);
          wp.pc++; wp.blockedOn = null; if (sem.mutex) sem.owner = w;
          log('sync', `${p.name}: signal(${sem.name}) woke ${wp.name}`);
          if (!finishIfDone(wp)) toReady(wp);
        } else {
          sem.value++;
          log('sync', `${p.name}: signal(${sem.name}), ${sem.name} = ${sem.value}`);
        }
        break;
      }
      case 'TAS': {
        const l = ins.arg!;
        if ((s.locks[l] ?? null) === null) { s.locks[l] = p.pid; p.pc++; log('sync', `${p.name}: TestAndSet(${l}) acquired the lock`); }
        else {
          spin = true; s.busyWait++;
          const prevTick = s.timeline[s.timeline.length - 1];
          if (!(prevTick && prevTick.pid === p.pid && prevTick.spin)) log('warn', `${p.name} spins on ${l} (held by ${P(s.locks[l]!).name}), burning CPU`);
        }
        break;
      }
      case 'UNLOCK': s.locks[ins.arg!] = null; p.pc++; log('sync', `${p.name} released ${ins.arg}`); break;
      case 'IO': p.state = 'io'; p.ioLeft = ins.n ?? 1; p.pc++; s.running = null; log('info', `${p.name} started I/O for ${ins.n} ticks`); break;
    }
    if (s.running === p.pid) { p.qUsed++; if (finishIfDone(p)) s.running = null; }
  }
  s.timeline.push({ pid: ranPid, spin });
  s.last = ranPid ?? s.last;

  // 6. Record and check
  s.trace.push(s.procs.map(p =>
    p.pid === ranPid ? (spin ? 'S' : 'R') : p.state === 'ready' ? 'r' : p.state === 'blocked' ? 'b' : p.state === 'io' ? 'i' : p.state === 'running' ? 'R' : ''));
  for (const p of s.procs) {
    if (p.state !== 'ready') continue;
    p.wait++; p.readyRun++;
    if (p.readyRun > STARVE_LIMIT && !p.starved) { p.starved = true; log('warn', `Starvation: ${p.name} has waited ${p.readyRun} ticks in the ready queue`); }
    if (cfg.aging && (cfg.algo === 'PRIO' || cfg.algo === 'PRIO_P') && p.readyRun % AGING_EVERY === 0 && p.prio > 0) {
      p.prio--; log('sched', `Aging: ${p.name} priority raised to ${p.prio}`);
    }
  }
  s.t = t + 1;
  s.done = s.procs.every(p => p.state === 'done');
  if (!s.done) {
    const cycle = findCycle(s);
    const live = s.procs.filter(p => p.state !== 'done');
    const stuck = cycle ?? (live.every(p => p.state === 'blocked') ? live.map(p => p.pid) : null);
    if (stuck) {
      s.deadlock = stuck;
      s.log.push({ t: s.t, kind: 'error', msg: `Deadlock: ${stuck.map(i => P(i).name).join(', ')} are all blocked waiting on each other` });
    }
  }
  return s;
}

function isInheriting(s: SimState, p: PCB) {
  return Object.values(s.sems).some(m => m.mutex && m.owner === p.pid && m.queue.length);
}

function pick(s: SimState): number {
  const ps = s.ready.map(pid => s.procs[pid - 1]);
  const byArrival = (a: PCB, b: PCB) => a.arrival - b.arrival || a.pid - b.pid;
  switch (s.settings.algo) {
    case 'SJF': case 'SRTF': return ps.sort((a, b) => remaining(a) - remaining(b) || byArrival(a, b))[0].pid;
    case 'PRIO': case 'PRIO_P': return ps.sort((a, b) => a.prio - b.prio || byArrival(a, b))[0].pid;
    case 'MLFQ': return ps.reduce((best, p) => (p.level < best.level ? p : best)).pid;
    default: return ps[0].pid;
  }
}

function dispatchReason(s: SimState, p: PCB) {
  switch (s.settings.algo) {
    case 'SJF': case 'SRTF': return `shortest remaining: ${remaining(p)}`;
    case 'PRIO': case 'PRIO_P': return `highest priority: ${p.prio}`;
    case 'MLFQ': return `level ${p.level}`;
    default: return 'head of ready queue';
  }
}

// Wait-for graph: blocked process -> owner of the mutex it waits on. Returns pids in a cycle.
export function waitFor(s: SimState): [number, number, string][] {
  const edges: [number, number, string][] = [];
  for (const p of s.procs) {
    if (p.state !== 'blocked' || !p.blockedOn) continue;
    const o = s.sems[p.blockedOn]?.owner;
    if (o != null) edges.push([p.pid, o, p.blockedOn]);
  }
  return edges;
}

function findCycle(s: SimState): number[] | null {
  const next = new Map(waitFor(s).map(([a, b]) => [a, b]));
  for (const start of next.keys()) {
    const path: number[] = [];
    let cur: number | undefined = start;
    while (cur !== undefined && !path.includes(cur)) { path.push(cur); cur = next.get(cur); }
    if (cur !== undefined) return path.slice(path.indexOf(cur));
  }
  return null;
}

export interface ProcMetrics { pid: number; name: string; waiting: number; turnaround: number; response: number }
export interface Metrics {
  per: ProcMetrics[]; avgWaiting: number | null; avgTurnaround: number | null; avgResponse: number | null;
  utilisation: number; switches: number; busyWait: number;
}

export function metrics(s: SimState): Metrics {
  const fin = s.procs.filter(p => p.state === 'done');
  const per = fin.map(p => ({ pid: p.pid, name: p.name, waiting: p.wait, turnaround: p.finish - p.arrival, response: p.firstRun - p.arrival }));
  const avg = (k: keyof ProcMetrics) => (per.length ? per.reduce((a, m) => a + (m[k] as number), 0) / per.length : null);
  const busy = s.timeline.filter(x => x.pid !== null).length;
  return {
    per, avgWaiting: avg('waiting'), avgTurnaround: avg('turnaround'), avgResponse: avg('response'),
    utilisation: s.t ? busy / s.t : 0, switches: s.switches, busyWait: s.busyWait,
  };
}

export function runToEnd(sc: Scenario, settings: Settings, maxTicks = 1000): SimState {
  let s = init(sc, settings);
  while (!halted(s) && s.t < maxTicks) s = step(s);
  return s;
}
