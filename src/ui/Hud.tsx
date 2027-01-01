import { memo, type PointerEvent } from 'react';
import { touchKeys, type Key } from '../game/input';

/** Static markup only: game/hud.ts writes the live values by element id, so React never re-renders per frame. */
export const Hud = memo(function Hud({ onPause, onCamera, onMute, onReset, muted }: { onPause: () => void; onCamera: () => void; onMute: () => void; onReset: () => void; muted: boolean }) {
  return (
    <div id="hud">
      <div id="topleft">
        <div id="posbox"><span id="pos">7</span><small id="posn">/8</small></div>
        <div id="timebox">
          <div id="lapn">LAP 1 / 3</div>
          <div id="laptime">0:00.00</div>
          <div id="bestl">BEST —</div>
        </div>
      </div>
      <ol id="board" />
      <div id="toolbar">
        <button onClick={(e) => { e.currentTarget.blur(); onCamera(); }} title="Camera (C)">CAM</button>
        <button onClick={(e) => { e.currentTarget.blur(); onReset(); }} title="Reset to track (R)">RESET</button>
        <button onClick={(e) => { e.currentTarget.blur(); onMute(); }} title="Mute (M)">{muted ? 'MUTED' : 'SOUND'}</button>
        <button onClick={(e) => { e.currentTarget.blur(); onPause(); }} title="Pause (P)">❚❚</button>
      </div>
      <div id="mapwrap"><canvas id="map" width={300} height={300} /></div>
      <div id="dash">
        <div id="tach">
          <svg viewBox="0 0 120 120">
            <path d="M 25 97 A 50 50 0 1 1 95 97" pathLength={100} className="track" />
            <path d="M 25 97 A 50 50 0 1 1 95 97" pathLength={100} className="fill" id="rpmarc" />
          </svg>
          <div id="speed">0</div>
          <div className="unit">KM/H</div>
          <div id="gear">N</div>
        </div>
        <div className="meter"><label>NITRO</label><div><i id="nitrofill" /></div></div>
        <div className="meter hp"><label>BODY</label><div><i id="hpfill" /></div></div>
      </div>
      <div id="scorebox">SCORE <b id="score">0</b></div>
      <div id="drift"><span id="driftm">DRIFT ×1</span><b id="driftv">0</b></div>
      <div id="charge"><div><i id="chargefill" /></div><span>RELEASE FOR TURBO</span></div>
      <div id="hint" className="off" />
      <div id="popups" />
      <div id="msg" />
      <div id="count" className="off" />
    </div>
  );
});

function Pad({ k, id, label }: { k: Key; id: string; label: string }) {
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault(); touchKeys[k] = true; e.currentTarget.classList.add('on');
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  };
  const up = (e: PointerEvent<HTMLDivElement>) => { touchKeys[k] = false; e.currentTarget.classList.remove('on'); };
  return <div id={id} className="tb" onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}>{label}</div>;
}

export function Touch({ autoGas }: { autoGas: boolean }) {
  return (
    <div id="touch">
      <Pad k="left" id="tl" label="◀" />
      <Pad k="right" id="tr" label="▶" />
      {!autoGas && <Pad k="gas" id="tg" label="GAS" />}
      <Pad k="brake" id="tbk" label="BRAKE" />
      <Pad k="drift" id="td" label="DRIFT" />
      <Pad k="boost" id="tbo" label="NITRO" />
    </div>
  );
}
