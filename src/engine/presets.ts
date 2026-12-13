import type { Settings } from './engine';
import type { ProcDef, ScenarioDef } from './parse';

const rr = (quantum = 2): Settings => ({ algo: 'RR', quantum, inheritance: false, aging: false });

const producer = `loop 3
  CPU 1        # produce an item
  wait(empty)
  wait(mutex)
  LOAD count
  INC
  STORE count
  signal(mutex)
  signal(full)
end`;
const consumer = `loop 6
  wait(full)
  wait(mutex)
  LOAD count
  DEC
  STORE count
  signal(mutex)
  signal(empty)
  CPU 1        # consume the item
end`;

const philosopher = (i: number, fixed: boolean): ProcDef => {
  const left = `fork${i}`, right = `fork${(i + 1) % 5}`;
  const [first, second] = fixed && i === 4 ? [right, left] : [left, right];
  return {
    name: `Phil ${i + 1}`, arrival: 0, priority: 1,
    text: `loop 2\n  wait(${first})\n  CPU 1        # reach for the second fork\n  wait(${second})\n  CPU 2        # eat\n  signal(${second})\n  signal(${first})\n  CPU 1        # think\nend`,
  };
};
export const philosophers = (fixed: boolean): ScenarioDef => ({
  id: fixed ? 'dining-fixed' : 'dining', name: fixed ? 'Dining philosophers (ordered forks)' : 'Dining philosophers (deadlock)',
  description: fixed
    ? 'Philosopher 5 picks up the right fork first. That breaks the circular wait, so everyone eats.'
    : 'Each philosopher takes the left fork, then the right. With round robin q=1 they all hold one fork and wait forever.',
  procs: [0, 1, 2, 3, 4].map(i => philosopher(i, fixed)),
  sems: [0, 1, 2, 3, 4].map(i => `mutex fork${i}`).join('\n'),
  settings: rr(1),
});

export const priorityInversion = (inheritance: boolean): ScenarioDef => ({
  id: inheritance ? 'inversion-fixed' : 'inversion', name: inheritance ? 'Priority inversion (with inheritance)' : 'Priority inversion',
  description: 'Low takes the lock, High waits for it, and Medium (which needs no lock) keeps preempting Low, so High waits for Medium.',
  procs: [
    { name: 'Low', arrival: 0, priority: 3, text: 'wait(res)\nCPU 4\nsignal(res)\nCPU 1' },
    { name: 'High', arrival: 1, priority: 1, text: 'wait(res)\nCPU 2\nsignal(res)' },
    { name: 'Medium', arrival: 2, priority: 2, text: 'CPU 8' },
  ],
  sems: 'mutex res',
  settings: { algo: 'PRIO_P', quantum: 2, inheritance, aging: false },
});

export const PRESETS: ScenarioDef[] = [
  {
    id: 'bounded', name: 'Bounded buffer', description: 'Two producers and a consumer share a 3-slot buffer guarded by empty, full and mutex. A logger does I/O on the side.',
    procs: [
      { name: 'Producer A', arrival: 0, priority: 2, text: producer },
      { name: 'Consumer A', arrival: 1, priority: 2, text: consumer },
      { name: 'Producer B', arrival: 2, priority: 2, text: producer },
      { name: 'Logger', arrival: 3, priority: 3, text: 'loop 3\n  CPU 1\n  IO 3\nend' },
    ],
    sems: 'sem empty 3\nsem full 0\nmutex mutex',
    settings: rr(2),
  },
  {
    id: 'race', name: 'Race condition (no lock)', description: 'Two processes increment a shared counter 3 times each with no lock. Round robin interrupts them mid-update and increments get lost.',
    procs: [
      { name: 'Incr A', arrival: 0, priority: 1, text: 'loop 3\n  LOAD counter\n  INC\n  STORE counter\nend' },
      { name: 'Incr B', arrival: 0, priority: 1, text: 'loop 3\n  LOAD counter\n  INC\n  STORE counter\nend' },
    ],
    sems: '', settings: rr(2),
  },
  {
    id: 'race-mutex', name: 'Race fixed with a mutex', description: 'The same counter, but each update is wrapped in wait(m) / signal(m). The final count is always 6.',
    procs: ['Incr A', 'Incr B'].map(name => ({ name, arrival: 0, priority: 1, text: 'loop 3\n  wait(m)\n  LOAD counter\n  INC\n  STORE counter\n  signal(m)\nend' })),
    sems: 'mutex m', settings: rr(2),
  },
  {
    id: 'spin', name: 'TestAndSet spinlock', description: 'Three processes use a TestAndSet spinlock. A waiting process keeps the CPU busy spinning, so watch the busy-wait ticks climb.',
    procs: ['Spin A', 'Spin B', 'Spin C'].map(name => ({ name, arrival: 0, priority: 1, text: 'loop 2\n  TAS lock\n  LOAD counter\n  INC\n  STORE counter\n  UNLOCK lock\n  CPU 1\nend' })),
    sems: '', settings: rr(2),
  },
  philosophers(false),
  philosophers(true),
  priorityInversion(false),
  {
    id: 'cpu-io', name: 'CPU-bound vs I/O-bound', description: 'One long CPU job and two interactive jobs that mostly do I/O. Try MLFQ: the interactive jobs stay in the top queue.',
    procs: [
      { name: 'Compiler', arrival: 0, priority: 3, text: 'CPU 14' },
      { name: 'Editor', arrival: 1, priority: 1, text: 'loop 4\n  CPU 1\n  IO 2\nend' },
      { name: 'Music', arrival: 2, priority: 2, text: 'loop 3\n  CPU 1\n  IO 3\nend' },
    ],
    sems: '', settings: { algo: 'MLFQ', quantum: 2, inheritance: false, aging: false },
  },
];

// The workload from the Compare screen design.
export const COMPARE_WORKLOAD = [
  { arrival: 0, burst: 8, priority: 3 },
  { arrival: 1, burst: 4, priority: 1 },
  { arrival: 2, burst: 9, priority: 4 },
  { arrival: 3, burst: 5, priority: 2 },
  { arrival: 4, burst: 2, priority: 5 },
];
