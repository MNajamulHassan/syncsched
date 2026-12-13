import { useCallback, useEffect, useState } from 'react';
import { halted, init, step, type Scenario, type Settings, type SimState } from './engine/engine';

// Keeps every snapshot so "Back" can rewind any decision.
export function useSim(scenario: Scenario, settings: Settings) {
  const [hist, setHist] = useState<SimState[]>(() => [init(scenario, settings)]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(400);

  useEffect(() => { setHist([init(scenario, settings)]); setPlaying(false); }, [scenario, settings]);

  const cur = hist[hist.length - 1];
  const forward = useCallback(() => setHist(h => (halted(h[h.length - 1]) ? h : [...h, step(h[h.length - 1])])), []);
  const back = useCallback(() => { setPlaying(false); setHist(h => (h.length > 1 ? h.slice(0, -1) : h)); }, []);
  const reset = useCallback(() => { setPlaying(false); setHist(h => [h[0]]); }, []);
  const toEnd = useCallback(() => setHist(h => {
    const out = [...h];
    while (!halted(out[out.length - 1]) && out.length < 1000) out.push(step(out[out.length - 1]));
    return out;
  }), []);

  // Jump to tick t: rewind by dropping snapshots, or step forward until t (or the end).
  const seek = useCallback((t: number) => setHist(h => {
    if (t < h.length) return h.slice(0, Math.max(1, t + 1));
    const out = [...h];
    while (out.length <= t && !halted(out[out.length - 1])) out.push(step(out[out.length - 1]));
    return out;
  }), []);

  useEffect(() => {
    if (!playing) return;
    if (halted(cur)) { setPlaying(false); return; }
    const id = setTimeout(forward, speed);
    return () => clearTimeout(id);
  }, [playing, cur, speed, forward]);

  return { s: cur, playing, setPlaying, speed, setSpeed, forward, back, reset, toEnd, seek, canBack: hist.length > 1 };
}
