import { useMemo, useState } from 'react';
import type { Settings } from './engine/engine';
import { compile, type ScenarioDef } from './engine/parse';
import { PRESETS } from './engine/presets';
import { Simulator } from './screens/Simulator';
import { Compare } from './screens/Compare';
import { Scenarios } from './screens/Scenarios';
import { Classical } from './screens/Classical';

const TABS = ['Simulator', 'Compare', 'Scenarios', 'Classical problems'] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const [tab, setTab] = useState<Tab>('Simulator');
  const [def, setDef] = useState<ScenarioDef>(PRESETS[0]);
  const [settings, setSettings] = useState<Settings>(PRESETS[0].settings);
  const scenario = useMemo(() => compile(def).scenario!, [def]);

  return (
    <>
      <header className="topbar">
        <div className="brand"><b>SyncSched</b><span className="muted small">Scheduling + synchronization simulator</span></div>
        <nav className="tabs">
          {TABS.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
        </nav>
      </header>
      {tab === 'Simulator' && <Simulator def={def} scenario={scenario} settings={settings} setSettings={setSettings} />}
      {tab === 'Compare' && <Compare />}
      {tab === 'Scenarios' && <Scenarios current={def} open={d => { setDef(d); setSettings(d.settings); setTab('Simulator'); }} />}
      {tab === 'Classical problems' && <Classical />}
    </>
  );
}
