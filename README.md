# SyncSched: scheduling and synchronisation simulator

**Try it in the browser:** https://mnajamulhassan.github.io/syncsched/ (redeployed automatically on every push to `main`).

## Run
SyncSched is a desktop app (Electron).
```bash
npm install
npx install-electron   # first time only: downloads the Electron binary
npm run app            # build and open the desktop window
npm run dist           # package release/SyncSched-1.0.0.AppImage (runs without Node)
npm test               # 14 engine tests
```
While developing, run `npm run dev` in one terminal and `npm run app:dev` in another for hot reload.

## Layout
- `src/engine/engine.ts`: the OS engine, pure TypeScript with no UI. `step(state)` runs one clock tick in six stages:
  arrivals → I/O completions → scheduler decision (preempt?) → dispatch → execute one instruction → record and check (metrics, starvation, deadlock).
- `src/engine/parse.ts`: the script language (`CPU n`, `IO n`, `LOAD/STORE x`, `INC/DEC`, `wait(S)/signal(S)`, `TAS L/UNLOCK L`, `loop n … end`).
- `src/engine/presets.ts`: the preset scenarios.
- `src/screens/`: the Simulator, Compare, Scenarios and Classical problems screens.
- `electron/main.cjs`: the desktop window (loads `dist/index.html`).
- `src/useSim.ts`: keeps every snapshot so ◂ Back can rewind.

What it covers: FCFS, SJF, SRTF, round robin, priority (preemptive and non-preemptive, with aging) and MLFQ. Blocking semaphores and mutexes, TestAndSet spinlocks, priority inheritance. Detectors for lost updates, deadlock (wait-for cycle) and starvation.

## Demo script (~5 min)
1. **Compare tab.** Five processes under five algorithms. SRTF has the best waiting time and RR the best response time, but RR needs 13 context switches. Change a burst and everything updates.
2. **Simulator tab, Bounded buffer preset.** Press Step a few times. Show a process blocking on `empty`/`mutex` (its script line turns red), the queues explaining who waits and why, and the event log. Drag across the Gantt chart to scrub back and forth, or use ◂ Back.
3. **Scenarios tab, Race condition card, Load ▸, then ⏭ (run to end).** `counter = 3`, not 6: the Shared memory card shows "✗ Lost update, expected 6 ≠ actual 3" and the log marks each lost update in red. Then load **Race fixed with a mutex** to get 6.
4. **Classical problems tab.** Press ⏭: the philosophers deadlock and the wait-for graph shows the red cycle. In *Try a fix* pick *Asymmetric pickup*, then *Apply & replay*, and everyone eats. Switch *Problem* to *Priority inversion* and step: High finishes at t = 18 without inheritance and t = 10 with it (the Mars Pathfinder bug).
