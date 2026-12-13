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
  id: fixed ? 'dining-fixed' : 'dining', tags: ['Classical problem', 'Deadlock'], name: fixed ? 'Dining philosophers (ordered forks)' : 'Dining philosophers (deadlock)',
  description: fixed
    ? 'Philosopher 5 picks up the right fork first. That breaks the circular wait, so everyone eats.'
    : 'Each philosopher takes the left fork, then the right. With round robin q=1 they all hold one fork and wait forever.',
  procs: [0, 1, 2, 3, 4].map(i => philosopher(i, fixed)),
  sems: [0, 1, 2, 3, 4].map(i => `mutex fork${i}`).join('\n'),
  settings: rr(1),
});

export const priorityInversion = (inheritance: boolean): ScenarioDef => ({
  id: inheritance ? 'inversion-fixed' : 'inversion', tags: ['Priority', 'Inversion'], name: inheritance ? 'Priority inversion (with inheritance)' : 'Priority inversion',
  description: 'Low takes the lock, High waits for it, and Medium (which needs no lock) keeps preempting Low, so High waits for Medium.',
  procs: [
    { name: 'Low', arrival: 0, priority: 3, text: 'wait(res)\nCPU 4\nsignal(res)\nCPU 1' },
    { name: 'High', arrival: 1, priority: 1, text: 'wait(res)\nCPU 2\nsignal(res)' },
    { name: 'Medium', arrival: 2, priority: 2, text: 'CPU 8' },
  ],
  sems: 'mutex res',
  settings: { algo: 'PRIO_P', quantum: 2, inheritance, aging: false },
});

// The workload from the Compare screen design.
export const COMPARE_WORKLOAD = [
  { arrival: 0, burst: 8, priority: 3 },
  { arrival: 1, burst: 4, priority: 1 },
  { arrival: 2, burst: 9, priority: 4 },
  { arrival: 3, burst: 5, priority: 2 },
  { arrival: 4, burst: 2, priority: 5 },
];

export const PRESETS: ScenarioDef[] = [
  {
    id: 'showdown', name: 'Algorithm showdown', tags: ['Scheduling'],
    description: 'Five CPU-only processes from the Compare screen. Switch the algorithm and watch waiting and response time change.',
    procs: COMPARE_WORKLOAD.map((w, i) => ({ name: `Job ${i + 1}`, arrival: w.arrival, priority: w.priority, text: `CPU ${w.burst}` })),
    sems: '', settings: rr(2),
  },
  {
    id: 'bounded', name: 'Bounded buffer', tags: ['Classical problem'], description: 'Producers and a consumer share a 5-slot buffer guarded by mutex, full and empty semaphores. A logger does I/O on the side.',
    procs: [
      { name: 'Producer A', arrival: 0, priority: 2, text: producer },
      { name: 'Consumer A', arrival: 1, priority: 2, text: consumer },
      { name: 'Producer B', arrival: 2, priority: 2, text: producer },
      { name: 'Logger', arrival: 3, priority: 3, text: 'loop 3\n  CPU 1\n  IO 3\nend' },
    ],
    sems: 'sem empty 5\nsem full 0\nmutex mutex',
    settings: rr(2),
  },
  {
    id: 'race', name: 'Race condition', tags: ['Critical section'], description: 'Two processes run counter++ split into LOAD / INC / STORE with no lock. A preemption mid-update loses an increment.',
    procs: [
      { name: 'Incr A', arrival: 0, priority: 1, text: 'loop 3\n  LOAD counter\n  INC\n  STORE counter\nend' },
      { name: 'Incr B', arrival: 0, priority: 1, text: 'loop 3\n  LOAD counter\n  INC\n  STORE counter\nend' },
    ],
    sems: '', settings: rr(2),
  },
  {
    id: 'race-mutex', name: 'Race fixed with a mutex', tags: ['Critical section', 'Semaphores'], description: 'The same counter, but each update is wrapped in wait(m) / signal(m). The final count is always 6.',
    procs: ['Incr A', 'Incr B'].map(name => ({ name, arrival: 0, priority: 1, text: 'loop 3\n  wait(m)\n  LOAD counter\n  INC\n  STORE counter\n  signal(m)\nend' })),
    sems: 'mutex m', settings: rr(2),
  },
  {
    id: 'spin', name: 'TestAndSet spinlock', tags: ['Sync hardware'], description: 'Three processes use a TestAndSet spinlock. A waiting process keeps the CPU busy spinning, so watch the busy-wait ticks climb.',
    procs: ['Spin A', 'Spin B', 'Spin C'].map(name => ({ name, arrival: 0, priority: 1, text: 'loop 2\n  TAS lock\n  LOAD counter\n  INC\n  STORE counter\n  UNLOCK lock\n  CPU 1\nend' })),
    sems: '', settings: rr(2),
  },
  philosophers(false),
  priorityInversion(false),
  {
    id: 'cpu-io', name: 'MLFQ in action', tags: ['Advanced scheduling'], description: 'A CPU-heavy job is demoted through three queues while short interactive jobs that mostly do I/O stay responsive.',
    procs: [
      { name: 'Compiler', arrival: 0, priority: 3, text: 'CPU 14' },
      { name: 'Editor', arrival: 1, priority: 1, text: 'loop 4\n  CPU 1\n  IO 2\nend' },
      { name: 'Music', arrival: 2, priority: 2, text: 'loop 3\n  CPU 1\n  IO 3\nend' },
    ],
    sems: '', settings: { algo: 'MLFQ', quantum: 2, inheritance: false, aging: false },
  },
];

