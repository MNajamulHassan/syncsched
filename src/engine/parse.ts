import type { Instr, Scenario, SemSpec, Settings } from './engine';

// Editable form of a scenario: what the Scenarios screen edits and presets are written in.
export interface ProcDef { name: string; arrival: number; priority: number; text: string }
export interface ScenarioDef {
  id: string; name: string; description: string; tags?: string[];
  procs: ProcDef[]; sems: string; settings: Settings;
}

const MAX_INSTR = 2000;

export function parseSems(text: string): { sems: SemSpec[]; error?: string } {
  const sems: SemSpec[] = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let m = line.match(/^mutex\s+(\w+)$/i);
    if (m) { sems.push({ name: m[1], init: 1, mutex: true }); continue; }
    m = line.match(/^sem\s+(\w+)\s+(\d+)$/i);
    if (m) { sems.push({ name: m[1], init: +m[2], mutex: false }); continue; }
    return { sems, error: `Semaphores line ${i + 1}: "${line}" — write "mutex name" or "sem name 3"` };
  }
  const dup = sems.find((s, i) => sems.findIndex(o => o.name === s.name) !== i);
  if (dup) return { sems, error: `Semaphore ${dup.name} is declared twice` };
  return { sems };
}

export function parseScript(text: string, sems: Set<string>): { script: Instr[]; error?: string } {
  const stack: { count: number; body: Instr[] }[] = [{ count: 1, body: [] }];
  const err = (i: number, msg: string) => ({ script: [], error: `Line ${i + 1}: ${msg}` });
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.replace(/(#|\/\/).*$/, '').trim();
    if (!line) continue;
    const top = stack[stack.length - 1].body;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^cpu\s+(\d+)$/i))) {
      const n = +m[1]; if (n < 1) return err(i, 'CPU needs at least 1 tick');
      for (let k = 0; k < n; k++) top.push({ op: 'CPU' });
    } else if ((m = line.match(/^io\s+(\d+)$/i))) {
      if (+m[1] < 1) return err(i, 'IO needs at least 1 tick');
      top.push({ op: 'IO', n: +m[1] });
    } else if ((m = line.match(/^(load|store)\s+(\w+)$/i))) top.push({ op: m[1].toUpperCase() as Instr['op'], arg: m[2] });
    else if ((m = line.match(/^(inc|dec)$/i))) top.push({ op: m[1].toUpperCase() as Instr['op'] });
    else if ((m = line.match(/^(wait|signal)\s*\(\s*(\w+)\s*\)$/i))) {
      if (!sems.has(m[2])) return err(i, `semaphore "${m[2]}" is not declared`);
      top.push({ op: m[1].toUpperCase() as Instr['op'], arg: m[2] });
    } else if ((m = line.match(/^(tas|unlock)\s+(\w+)$/i))) top.push({ op: m[1].toUpperCase() as Instr['op'], arg: m[2] });
    else if ((m = line.match(/^loop\s+(\d+)$/i))) stack.push({ count: +m[1], body: [] });
    else if (/^end$/i.test(line)) {
      if (stack.length < 2) return err(i, '"end" without "loop"');
      const { count, body } = stack.pop()!;
      const parent = stack[stack.length - 1].body;
      for (let k = 0; k < count; k++) parent.push(...body);
    } else return err(i, `unknown instruction "${line}"`);
    if (stack[0].body.length > MAX_INSTR) return err(i, `script is longer than ${MAX_INSTR} instructions`);
  }
  if (stack.length > 1) return { script: [], error: '"loop" without "end"' };
  if (!stack[0].body.length) return { script: [], error: 'script is empty' };
  return { script: stack[0].body };
}

export function compile(def: ScenarioDef): { scenario?: Scenario; error?: string } {
  const { sems, error } = parseSems(def.sems);
  if (error) return { error };
  if (!def.procs.length) return { error: 'Add at least one process' };
  const names = new Set(sems.map(s => s.name));
  const procs = [];
  for (const p of def.procs) {
    if (!p.name.trim()) return { error: 'Every process needs a name' };
    if (!Number.isInteger(p.arrival) || p.arrival < 0) return { error: `${p.name}: arrival must be a whole number ≥ 0` };
    if (!Number.isInteger(p.priority) || p.priority < 0) return { error: `${p.name}: priority must be a whole number ≥ 0` };
    const r = parseScript(p.text, names);
    if (r.error) return { error: `${p.name}, ${r.error}` };
    procs.push({ name: p.name.trim(), arrival: p.arrival, priority: p.priority, script: r.script });
  }
  return { scenario: { procs, sems } };
}
