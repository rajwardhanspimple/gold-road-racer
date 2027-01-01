/** Per-frame HUD updates written straight to the DOM (the markup lives in ui/Hud.tsx). */
import { TR, N, TRACK_LEN, idx, idxAt } from './world/track';
import { buildingFootprints } from './world/city';
import type { Player } from './physics';
import type { Rival } from './rivals';

const cache = new Map<string, string>();
const el = (id: string) => document.getElementById(id);
export function text(id: string, v: string) {
  const e = el(id);
  if (e && (cache.get(id) !== v || e.textContent !== v)) { cache.set(id, v); e.textContent = v; }
}
export function style(id: string, prop: string, v: string) {
  const e = el(id);
  if (e && e.style.getPropertyValue(prop) !== v) e.style.setProperty(prop, v);
}
export function show(id: string, on: boolean) { el(id)?.classList.toggle('off', !on); }

let msgT = 0;
export function message(t: string, dur = 1.6, color = '#ffffff') {
  const e = el('msg');
  if (!e) return;
  e.textContent = t; e.style.color = color; e.style.opacity = '1';
  e.classList.remove('slam'); void e.offsetWidth; e.classList.add('slam');
  msgT = dur;
}
export function popup(t: string, color = '#ffcf33') {
  const box = el('popups');
  if (!box) return;
  const d = document.createElement('div');
  d.className = 'popup'; d.textContent = t; d.style.color = color;
  box.appendChild(d);
  while (box.children.length > 4) box.firstChild?.remove();
  setTimeout(() => d.remove(), 1500);
}
let goTimer: ReturnType<typeof setTimeout> | undefined;
export function countdown(v: string | null) {
  clearTimeout(goTimer);
  const e = el('count');
  if (!e) return;
  if (v === null) { e.classList.add('off'); return; }
  e.textContent = v;
  e.classList.remove('off', 'pop'); void e.offsetWidth; e.classList.add('pop');
  if (v === 'GO') goTimer = setTimeout(() => e.classList.add('off'), 850);
}
export function resetHud() {
  cache.clear(); msgT = 0;
  const e = el('msg'); if (e) e.style.opacity = '0';
  el('popups')?.replaceChildren();
  countdown(null);
}
export function tickMessage(dt: number) {
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) style('msg', 'opacity', '0'); }
}

export function drawMap(p: Player, rivals: Rival[], nextCp: number) {
  const cv = el('map') as HTMLCanvasElement | null;
  const g = cv?.getContext('2d');
  if (!g) return;
  const S = 300, sc = 0.95;
  const s = Math.sin(p.h), c = Math.cos(p.h);
  const P = (x: number, z: number): [number, number] => {
    const dx = x - p.x, dz = z - p.z;
    return [S / 2 + (-dx * c + dz * s) * sc, S * 0.6 - (dx * s + dz * c) * sc];
  };
  g.clearRect(0, 0, S, S);
  g.fillStyle = 'rgba(8,16,32,.78)'; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(120,160,210,.16)';
  for (const [x, z, w] of buildingFootprints as number[][]) {
    const [px, py] = P(x, z);
    if (px > -40 && px < S + 40 && py > -40 && py < S + 40) { g.save(); g.translate(px, py); g.rotate(p.h); g.fillRect(-w * sc / 2, -w * sc / 2, w * sc, w * sc); g.restore(); }
  }
  const path = (from: number, count: number, step: number) => {
    g.beginPath();
    for (let j = 0; j <= count; j += step) { const o = TR[idx(from + j)]; const [px, py] = P(o.p.x, o.p.z); if (j) g.lineTo(px, py); else g.moveTo(px, py); }
  };
  g.lineCap = 'round'; g.lineJoin = 'round';
  path(0, N, 6); g.closePath(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 19; g.stroke();
  g.strokeStyle = '#1d3252'; g.lineWidth = 13; g.stroke();
  path(p.loc.i, 190, 5); g.strokeStyle = '#3ea2ff'; g.lineWidth = 8; g.stroke();
  const dot = (x: number, z: number, color: string, r: number) => { const [px, py] = P(x, z); g.fillStyle = color; g.beginPath(); g.arc(px, py, r, 0, 6.3); g.fill(); };
  const start = TR[idxAt(14)];
  dot(start.p.x, start.p.z, '#ffcf33', 8);
  const cp = TR[idxAt(14 + TRACK_LEN * 0.25 * ((nextCp % 4) + 1))];
  dot(cp.p.x, cp.p.z, '#ff2e9c', 7);
  for (const r of rivals) { dot(r.x, r.z, '#0a0f1a', 9); dot(r.x, r.z, r.css, 7); }
  g.fillStyle = '#fff'; g.strokeStyle = '#123'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(150, 162); g.lineTo(165, 198); g.lineTo(150, 189); g.lineTo(135, 198); g.closePath(); g.fill(); g.stroke();
}
