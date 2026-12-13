import { useMemo, useState } from 'react';
import type { Settings } from './engine/engine';
import { compile, type ScenarioDef } from './engine/parse';
import { PRESETS } from './engine/presets';
import { HeaderSlot } from './components';
import { Simulator } from './screens/Simulator';
import { Compare } from './screens/Compare';
import { Scenarios } from './screens/Scenarios';
import { Classical } from './screens/Classical';

const TABS = ['Simulator', 'Compare', 'Scenarios', 'Classical problems'] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const [tab, setTab] = useState<Tab>('Simulator');
  const [library, setLibrary] = useState<ScenarioDef[]>(PRESETS);
  const [def, setDef] = useState<ScenarioDef>(PRESETS.find(p => p.id === 'bounded')!);
  const [settings, setSettings] = useState<Settings>(def.settings);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const scenario = useMemo(() => compile(def).scenario!, [def]);
  const load = (d: ScenarioDef) => { setDef(d); setSettings(d.settings); };

  return (
    <HeaderSlot.Provider value={slot}>
      <header className={`topbar ${tab === 'Simulator' ? 'stacked' : ''}`}>
        <div className="brand-nav">
          <div className="brand"><b>SyncSched</b><span>Scheduling + Synchronization Simulator</span></div>
          <nav className="tabs">
            {TABS.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
          </nav>
        </div>
        <div className="actions" ref={setSlot} />
      </header>
      {tab === 'Simulator' && <Simulator def={def} library={library} load={load} scenario={scenario} settings={settings} setSettings={setSettings} edit={() => setTab('Scenarios')} />}
      {tab === 'Compare' && <Compare />}
      {tab === 'Scenarios' && <Scenarios library={library} setLibrary={setLibrary} current={def} open={d => { load(d); setTab('Simulator'); }} />}
      {tab === 'Classical problems' && <Classical />}
    </HeaderSlot.Provider>
  );
}
