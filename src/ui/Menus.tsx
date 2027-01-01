import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent } from 'react';
import { fmt, totalStars, PAINTS, type UIState, type Settings, type Mode, type Difficulty, type ThemeId } from '../game/store';

export interface Api {
  start(): void; menu(): void; resume(): void; update(p: Partial<Settings>): void; click(): void;
}

const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: 'gp', name: 'Grand Prix', desc: '8 cars · 3 laps · fight to the front' },
  { id: 'trial', name: 'Time Trial', desc: 'Chase your ghost and the gold lap' },
  { id: 'drift', name: 'Drift Attack', desc: '90 seconds · chain slides for score' },
];
const MEDAL = ['', '🥉', '🥈', '🥇'];

/** arrow keys move focus between buttons, so the menus work without a mouse */
function arrows(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  if (e.target instanceof HTMLInputElement && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input'));
  const i = items.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  items[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length]?.focus();
}

function useAutoFocus(delay = 0) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), delay); return () => clearTimeout(t); }, [delay]);
  return ref;
}

function Seg<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="seg">
      <label>{label}</label>
      <div>{options.map(([v, n]) => <button key={String(v)} className={v === value ? 'sel' : ''} aria-pressed={v === value} onClick={() => onPick(v)}>{n}</button>)}</div>
    </div>
  );
}

function SettingsPanel({ ui, api, onClose }: { ui: UIState; api: Api; onClose: () => void }) {
  const s = ui.settings;
  const slider = (label: string, key: 'sfx' | 'music') => (
    <div className="seg"><label>{label}</label><input type="range" min={0} max={1} step={0.05} value={s[key]} aria-label={label} onChange={(e) => api.update({ [key]: Number(e.target.value) })} /></div>
  );
  const onoff = (label: string, key: 'assist' | 'shake' | 'autoGas' | 'muted') => (
    <Seg label={label} value={s[key] ? 1 : 0} options={[[1, 'On'], [0, 'Off']]} onPick={(v) => api.update({ [key]: !!v })} />
  );
  const back = useAutoFocus();
  return (
    <div className="panel settings" data-menu onKeyDown={(e) => { if (e.key === 'Escape') onClose(); else arrows(e); }}>
      <h3>Settings</h3>
      {slider('Effects', 'sfx')}
      {slider('Music', 'music')}
      {onoff('Mute all', 'muted')}
      <Seg label="Camera" value={s.camera} options={[[0, 'Chase'], [1, 'Far'], [2, 'Hood'], [3, 'Cinema'], [4, 'Aerial']]} onPick={(v) => api.update({ camera: v })} />
      <Seg label="Quality" value={s.quality} options={[[-1, 'Auto'], [0, 'High'], [1, 'Med'], [2, 'Low']]} onPick={(v) => api.update({ quality: v })} />
      {onoff('Steer assist', 'assist')}
      {onoff('Camera shake', 'shake')}
      {ui.touch && onoff('Auto gas', 'autoGas')}
      <button ref={back} className="cta alt" onClick={() => { api.click(); onClose(); }}>Back</button>
    </div>
  );
}

function Controls() {
  return (
    <div className="keys">
      <span><kbd>W A S D</kbd>/<kbd>↑←↓→</kbd> drive</span>
      <span><kbd>SPACE</kbd> drift, release for turbo</span>
      <span>Hit gas on <kbd>1</kbd> for a perfect start</span>
      <span><kbd>SHIFT</kbd> nitro</span>
      <span><kbd>B</kbd> look back</span>
      <span><kbd>C</kbd> camera</span>
      <span><kbd>R</kbd> reset</span>
      <span><kbd>P</kbd> pause</span>
      <span>Gamepad: <kbd>RT</kbd> gas <kbd>X</kbd> drift <kbd>RB</kbd> nitro</span>
    </div>
  );
}

export function MainMenu({ ui, api }: { ui: UIState; api: Api }) {
  const [settings, setSettings] = useState(false);
  const s = ui.settings, r = ui.records, stars = totalStars(r);
  const go = useAutoFocus(100);
  const pick = (p: Partial<Settings>) => { api.click(); api.update(p); };
  if (settings) return <div className="overlay menu"><SettingsPanel ui={ui} api={api} onClose={() => setSettings(false)} /></div>;
  const record: Record<Mode, string> = {
    gp: r.gp[s.difficulty] ? `Best finish P${r.gp[s.difficulty]}` : s.laps < 3 ? 'Stars need 3+ laps' : 'Podium earns ★',
    trial: `${MEDAL[r.trialMedal]} Best lap ${fmt(r.bestLap)}`,
    drift: `${MEDAL[r.driftMedal]} Record ${r.driftBest.toLocaleString()}`,
  };
  return (
    <div className="overlay menu">
      <div className="menucol" data-menu onKeyDown={arrows}>
        <header>
          <h1>Gold<span>Road</span></h1>
          <h2>Drowned City · Blossom Circuit</h2>
        </header>
        <div className="modes">
          {MODES.map((m) => (
            <button key={m.id} className={m.id === s.mode ? 'sel' : ''} aria-pressed={m.id === s.mode} onClick={() => pick({ mode: m.id })}>
              <b>{m.name}</b><small>{m.desc}</small><em>{record[m.id]}</em>
            </button>
          ))}
        </div>
        {s.mode === 'gp' && <Seg<Difficulty> label="Rivals" value={s.difficulty} options={[['rookie', 'Rookie'], ['pro', 'Pro'], ['ace', 'Ace']]} onPick={(v) => pick({ difficulty: v })} />}
        {s.mode !== 'drift' && <Seg label="Laps" value={s.laps} options={[[1, '1'], [3, '3'], [5, '5']]} onPick={(v) => pick({ laps: v })} />}
        <Seg<ThemeId> label="Sky" value={s.theme} options={[['noon', 'Noon'], ['golden', 'Golden hour'], ['dusk', 'Neon dusk']]} onPick={(v) => pick({ theme: v })} />
        <div className="seg">
          <label>Paint</label>
          <div className="paints">
            {PAINTS.map((p, i) => (
              <button key={p.name} disabled={stars < p.stars} className={i === s.paint ? 'sel' : ''} style={{ background: p.css }} title={stars < p.stars ? `${p.name} · needs ${p.stars} stars` : p.name} aria-label={p.name} onClick={() => pick({ paint: i })}>
                {stars < p.stars ? `${p.stars}★` : ''}
              </button>
            ))}
          </div>
          <span className="stars">★ {stars}</span>
        </div>
        <div className="row">
          <button ref={go} className="cta" onClick={api.start}>Race now</button>
          <button className="cta alt" onClick={() => { api.click(); setSettings(true); }}>Settings</button>
        </div>
      </div>
      <Controls />
    </div>
  );
}

export function PauseMenu({ ui, api }: { ui: UIState; api: Api }) {
  const [settings, setSettings] = useState(false);
  const go = useAutoFocus(50);
  if (settings) return <div className="overlay dim"><SettingsPanel ui={ui} api={api} onClose={() => setSettings(false)} /></div>;
  return (
    <div className="overlay dim">
      <div className="panel" data-menu onKeyDown={arrows}>
        <h3>Paused</h3>
        <button ref={go} className="cta" onClick={api.resume}>Resume</button>
        <button className="cta alt" onClick={api.start}>Restart race</button>
        <button className="cta alt" onClick={() => { api.click(); setSettings(true); }}>Settings</button>
        <button className="cta alt" onClick={api.menu}>Quit to menu</button>
        <Controls />
      </div>
    </div>
  );
}

export function ResultsScreen({ ui, api }: { ui: UIState; api: Api }) {
  const res = ui.results!;
  const go = useAutoFocus(700);
  const Stat = ({ k, v }: { k: string; v: ReactNode }) => <div><small>{k}</small><b>{v}</b></div>;
  return (
    <div className="overlay dim results">
      <div className="panel wide" data-menu onKeyDown={arrows}>
        <h3 className={`m${res.medal}`}>{res.medal ? MEDAL[res.medal] + ' ' : ''}{res.title}</h3>
        <p className="sub">{res.subtitle}{res.newRecord && <span className="rec">NEW RECORD</span>}</p>
        {res.unlocked.length > 0 && <p className="unlock">Paint unlocked: {res.unlocked.join(', ')}</p>}
        <div className="cols">
          {res.standings.length > 0 && (
            <table>
              <tbody>
                {res.standings.map((r, i) => (
                  <tr key={r.name} className={r.player ? 'me' : ''}>
                    <td>{i + 1}</td><td><i style={{ background: r.color }} />{r.name}</td><td>{r.gap}</td><td>{fmt(r.best)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="stats">
            {res.stats.map(([k, v]) => <Stat key={k} k={k} v={v} />)}
            {res.laps.map((t, i) => <Stat key={'lap' + i} k={`Lap ${i + 1}`} v={fmt(t)} />)}
          </div>
        </div>
        <div className="row">
          <button ref={go} className="cta" onClick={api.start}>Race again</button>
          <button className="cta alt" onClick={api.menu}>Main menu</button>
        </div>
      </div>
    </div>
  );
}
