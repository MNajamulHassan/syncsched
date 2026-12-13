import { describe, expect, it } from 'vitest';
import { metrics, runToEnd, type Algo, type Scenario } from './engine';
import { compile } from './parse';
import { COMPARE_WORKLOAD, PRESETS, philosophers, priorityInversion } from './presets';

const workload: Scenario = {
  sems: [],
  procs: COMPARE_WORKLOAD.map((w, i) => ({ name: `P${i + 1}`, arrival: w.arrival, priority: w.priority, script: Array(w.burst).fill({ op: 'CPU' }) })),
};
const run = (algo: Algo, quantum = 2) => metrics(runToEnd(workload, { algo, quantum, inheritance: false, aging: false }));
const sim = (def: ReturnType<typeof philosophers>) => runToEnd(compile(def).scenario!, def.settings);

describe('schedulers on the Compare workload (hand-checked)', () => {
  it('FCFS: waits 0,7,10,18,22', () => {
    const m = run('FCFS');
    expect(m.per.map(p => p.waiting)).toEqual([0, 7, 10, 18, 22]);
    expect(m.avgWaiting).toBeCloseTo(11.4);
    expect(m.switches).toBe(4);
  });
  it('SJF: avg waiting 8.2', () => expect(run('SJF').avgWaiting).toBeCloseTo(8.2));
  it('SRTF: avg waiting 6.6', () => expect(run('SRTF').avgWaiting).toBeCloseTo(6.6));
  it('Priority (non-preemptive): avg waiting 10.6', () => expect(run('PRIO').avgWaiting).toBeCloseTo(10.6));
  it('RR q=2 finishes everything with response 2.8', () => {
    const m = run('RR', 2);
    expect(m.per).toHaveLength(5);
    expect(m.avgResponse).toBeCloseTo(2.8);
  });
  it('every algorithm keeps waiting = turnaround - burst', () => {
    for (const a of ['FCFS', 'SJF', 'SRTF', 'RR', 'PRIO', 'PRIO_P', 'MLFQ'] as Algo[])
      for (const p of run(a).per) expect(p.turnaround - p.waiting).toBe(COMPARE_WORKLOAD[p.pid - 1].burst);
  });
});

describe('synchronisation presets', () => {
  it('all presets compile', () => { for (const p of PRESETS) expect(compile(p).error).toBeUndefined(); });
  it('race without a lock loses updates', () => {
    const s = sim(PRESETS.find(p => p.id === 'race')!);
    expect(s.mem.counter).toBeLessThan(6);
    expect(s.log.some(l => l.msg.startsWith('Lost update'))).toBe(true);
  });
  it('race with a mutex counts to 6', () => expect(sim(PRESETS.find(p => p.id === 'race-mutex')!).mem.counter).toBe(6));
  it('spinlock counts to 6 and burns busy-wait ticks', () => {
    const s = sim(PRESETS.find(p => p.id === 'spin')!);
    expect(s.mem.counter).toBe(6);
    expect(s.busyWait).toBeGreaterThan(0);
  });
  it('bounded buffer finishes with an empty buffer', () => {
    const s = sim(PRESETS.find(p => p.id === 'bounded')!);
    expect(s.done).toBe(true);
    expect(s.mem.count).toBe(0);
  });
  it('dining philosophers deadlock, ordered forks do not', () => {
    expect(sim(philosophers(false)).deadlock).toHaveLength(5);
    const fixed = sim(philosophers(true));
    expect(fixed.deadlock).toBeNull();
    expect(fixed.done).toBe(true);
  });
  it('priority inheritance lets High finish sooner', () => {
    const high = (inh: boolean) => sim(priorityInversion(inh)).procs.find(p => p.name === 'High')!.finish;
    expect(high(true)).toBeLessThan(high(false));
  });
});

describe('parser', () => {
  it('rejects unknown instructions and undeclared semaphores', () => {
    const def = { ...PRESETS[0], procs: [{ name: 'X', arrival: 0, priority: 1, text: 'jump 3' }] };
    expect(compile(def).error).toMatch(/unknown instruction/);
    expect(compile({ ...def, procs: [{ ...def.procs[0], text: 'wait(nope)' }] }).error).toMatch(/not declared/);
  });
});
