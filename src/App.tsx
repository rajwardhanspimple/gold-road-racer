import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUI, setState, getState } from './game/store';
import { Hud, Touch } from './ui/Hud';
import { MainMenu, PauseMenu, ResultsScreen, type Api } from './ui/Menus';
import { audio } from './game/audio';

import * as Engine from './game/engine';
let booted: Promise<typeof Engine> | null = null;

export default function App() {
  const ui = useUI();
  const [engine, setEngine] = useState<typeof Engine | null>(null);

  useEffect(() => {
    // boot once, even under StrictMode's double-invoked effects
    if (!booted) booted = (async () => { await document.fonts?.load('italic 800 40px "Barlow Condensed"').catch(() => {}); await Engine.boot(); return Engine; })();
    booted.then(setEngine).catch((err) => { console.error(err); setState({ error: String(err?.message || err) }); });
    const touched = () => setState({ touch: true });
    window.addEventListener('touchstart', touched, { passive: true, once: true });
    return () => window.removeEventListener('touchstart', touched);
  }, []);

  useEffect(() => { document.body.classList.toggle('touch', ui.touch); }, [ui.touch]);

  const api = useMemo<Api>(() => ({
    start: () => engine?.startRace(),
    menu: () => engine?.toMenu(),
    resume: () => engine?.resume(),
    update: (p) => engine?.updateSettings(p),
    click: () => { audio.init(); const s = getState().settings; audio.setVolumes(s.sfx, s.music, s.muted); audio.play('ui'); },
  }), [engine]);

  const pause = useCallback(() => engine?.pause(), [engine]);
  const camera = useCallback(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' })), []);
  const reset = useCallback(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' })), []);
  const mute = useCallback(() => engine?.updateSettings({ muted: !getState().settings.muted }), [engine]);

  const racing = ui.screen === 'racing';
  return (
    <div id="app">
      <div className={racing || ui.screen === 'paused' ? '' : 'off'}>
        <Hud onPause={pause} onCamera={camera} onMute={mute} onReset={reset} muted={ui.settings.muted} />
      </div>
      {racing && ui.touch && <Touch autoGas={ui.settings.autoGas} />}
      {ui.screen === 'menu' && <MainMenu ui={ui} api={api} />}
      {ui.screen === 'paused' && <PauseMenu ui={ui} api={api} />}
      {ui.screen === 'results' && ui.results && <ResultsScreen key={ui.runId} ui={ui} api={api} />}
      {ui.screen === 'loading' && !ui.error && (
        <div className="overlay loading">
          <h1>Gold<span>Road</span></h1>
          <div id="bar"><i style={{ width: ui.loadPct + '%' }} /></div>
          <p>{ui.loadLabel}</p>
        </div>
      )}
      {ui.error && (
        <div className="overlay error">
          <h3>The city couldn’t load</h3>
          <p>{ui.error}</p>
          <button className="cta" onClick={() => location.reload()}>Retry</button>
        </div>
      )}
    </div>
  );
}
