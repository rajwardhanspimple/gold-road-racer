/** Race director and main loop. */
import * as THREE from 'three';
import { canvas, renderer, scene, camera, sun, SUN_DIR, timeU, clamp, lerp, damp, wrapAngle, R, reducedMotion } from './world/ctx';
import { TR, TRACK_LEN, DS, HW, idx, idxAt, surf, locate, buildTrack } from './world/track';
import { buildWater, renderReflection, reflection, waterUniformsShared } from './world/water';
import { buildRoadside, buildTrees } from './world/flora';
import { buildCity, buildMountains, buildStructures } from './world/city';
import { buildUndercroft, buildLanterns, buildProps, buildGates, updateLanterns, props, gates } from './world/decor';
import { buildCar } from './world/car';
import { fx, buildFx, emitShard, updateShards, clearShards, updatePetals, birds, resetFlock, updateBirds, updateGulls, C_DROP } from './world/fx';
import { createPlayer, placePlayer, stepPlayer, damagePlayer, type PhysicsEvents } from './physics';
import { RivalField, speedProfile } from './rivals';
import { Items, Ghost } from './items';
import { emitCarFx, emitRivalFx, impactSparks, scrapeSpark, car as carFx, TIER_COLORS } from './effects';
import { CameraRig, CAMS } from './camera';
import { Post } from './post';
import { applyTheme, bloomStrength } from './themes';
import { audio } from './audio';
import { setupInput, pollGamepad, readInput, clearInput, rumble, IDLE, type Controls, type Action } from './input';
import * as hud from './hud';
import { getState, setState, fmt, totalStars, PAINTS, type Settings, type Results, type Standing, type Records, type ThemeId } from './store';

const STEP = 1 / 120;
const LINE_S = 14;
const DRIFT_TIME = 90;
const DRIFT_MEDALS = [10000, 25000, 45000];
const QUALITY = [
  { name: 'HIGH', pr: 1.5, shadow: 2048, refl: 0.55, every: 1, post: true, fx: 1 },
  { name: 'MED', pr: 1.1, shadow: 1536, refl: 0.4, every: 2, post: true, fx: 0.7 },
  { name: 'LOW', pr: 0.8, shadow: 1024, refl: 0, every: 4, post: false, fx: 0.45 },
];

export const idealLap = (() => {
  let cache = 0;
  return () => {
    if (!cache) { const v = speedProfile(56, 70); for (let i = 0; i < v.length; i++) cache += DS / v[i]; }
    return cache;
  };
})();
export const trialTargets = () => [idealLap() * 1.24, idealLap() * 1.12, idealLap() * 1.035]; // bronze, silver, gold

type Phase = 'attract' | 'intro' | 'race' | 'finish';

let hero: ReturnType<typeof buildCar>;
let rivals: RivalField;
let items: Items;
let ghost: Ghost;
let post: Post;
let rig: CameraRig;
const P = createPlayer();

const race = {
  phase: 'attract' as Phase, t: 0, time: 0, finalTime: 0, finishT: 0, lastCount: 99, pressedAt: -1, prevThrottle: false,
  maxProgress: 0, lapsDone: 0, lapStart: 0, laps: [] as number[], nextCp: 1, splits: [] as number[], bestSplits: [] as number[], bestSessionLap: Infinity,
  score: 0, combo: 0, mult: 1, idle: 0, driftT: 0, bestCombo: 0,
  wrongT: 0, position: 1, posShown: 1, overtakes: 0, nearMisses: 0, topSpeed: 0, wrecks: 0, smashed: 0,
  hurt: 0, padCd: 0, hitCd: 0, resetCd: 0, wasDrafting: false, newRecord: false, done: false, lastGear: 1,
};

const quality = { level: 0, acc: 0, frames: 0, warm: 4, good: 0, upgraded: false };
let accumulator = 0, last = 0, frameNo = 0, frozen = false, skipDraw = false, appliedTheme: ThemeId | null = null;
const driving = () => getState().screen === 'racing' && (race.phase === 'race' || race.phase === 'intro');

/* ----------------------------------------------------------------- boot */
export async function boot() {
  const step = async (pct: number, label: string, fn: () => void) => {
    setState({ loadPct: pct, loadLabel: label });
    await new Promise((r) => setTimeout(r, 30));
    fn();
  };
  let mats: unknown;
  await step(12, 'Laying wet asphalt', () => { mats = buildTrack(); });
  await step(24, 'Flooding the city', buildWater);
  await step(36, 'Growing bougainvillea', buildRoadside);
  await step(48, 'Planting golden ginkgos', buildTrees);
  await step(60, 'Raising towers', () => { buildCity(mats); buildMountains(); buildStructures(mats); });
  await step(70, 'Hanging lanterns', () => { buildUndercroft(mats); buildLanterns(mats); buildProps(); buildGates(); });
  await step(80, 'Polishing the cars', () => { hero = buildCar(); rivals = new RivalField(); items = new Items(); ghost = new Ghost(); });
  await step(88, 'Summoning the weather', () => { buildFx(); post = new Post(); rig = new CameraRig(); });
  await step(94, 'Compiling shaders', () => {
    const s = getState().settings;
    applyTheme(s.theme); appliedTheme = s.theme;
    rig.mode = s.camera;
    stage();
    setupInput(onAction, driving);
    applyQuality();
    window.addEventListener('resize', applyQuality);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { clearInput(); pause(); audio.suspend(); }
      else if (getState().screen !== 'paused') audio.resume();
    });
    canvas.addEventListener('webglcontextlost', (e: Event) => { e.preventDefault(); setState({ error: 'The graphics context was lost. Reload to continue driving.' }); });
    renderer.compile(scene, camera);
    render(0.016, 1);
  });
  setState({ loadPct: 100, screen: 'menu' });
  (window as unknown as { __ready: boolean }).__ready = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

/* ---------------------------------------------------------- race set-up */
function gridSlots() {
  return Array.from({ length: 8 }, (_, k) => ({ s: (LINE_S - 7 - Math.floor(k / 2) * 7.5 - (k % 2) * 2.2 + TRACK_LEN) % TRACK_LEN, d: k % 2 ? 3.1 : -3.1 }));
}

/** put every car and object back on the grid for the selected mode */
function stage() {
  const s = getState().settings;
  const slots = gridSlots();
  const mine = s.mode === 'gp' ? slots[6] : { s: LINE_S - 9, d: 0 };
  placePlayer(P, mine.s, mine.d);
  let prog = mine.s - LINE_S;
  if (prog > TRACK_LEN / 2) prog -= TRACK_LEN;
  Object.assign(P, { progress: prog, nitro: 0.5, health: 100, sinceHit: 9, wreckT: 0, assist: s.assist });
  if (s.mode === 'gp') rivals.reset(s.difficulty, slots.filter((_, i) => i !== 6), LINE_S);
  else rivals.clear();
  Object.assign(race, {
    t: 0, time: 0, finishT: 0, lastCount: 99, pressedAt: -1, prevThrottle: false, maxProgress: prog, lapsDone: 0, lapStart: 0, laps: [], nextCp: 1,
    splits: [], bestSplits: [], bestSessionLap: Infinity, score: 0, combo: 0, mult: 1, idle: 0, driftT: 0, bestCombo: 0, wrongT: 0,
    position: s.mode === 'gp' ? 7 : 1, posShown: s.mode === 'gp' ? 7 : 1, overtakes: 0, nearMisses: 0, topSpeed: 0, wrecks: 0, smashed: 0,
    hurt: 0, padCd: 0, hitCd: 0, resetCd: 0, wasDrafting: false, newRecord: false, done: false, lastGear: 1,
  });
  accumulator = 0;
  resetProps();
  items.reset();
  ghost.show(null);
  ghost.startLap();
  for (const f of birds.flocks) resetFlock(f);
  for (const k of ['spray', 'mist', 'drops', 'sparks', 'debris', 'smoke']) fx[k].clear();
  fx.foam.clear(); fx.rubber.clear();
  clearShards();
  hero.paintMat.color.setHex(PAINTS[s.paint]?.hex ?? PAINTS[0].hex);
  for (const g of gates) g.visible = true;
  rig.snap(P.h);
  orient(1);
}

export function startRace() {
  audio.init();
  syncAudio();
  audio.play('ui');
  clearInput();
  race.phase = 'intro';
  stage();
  hud.resetHud();
  audio.intensity = 1;
  setState({ screen: 'racing', results: null, runId: getState().runId + 1 });
  canvas.focus({ preventScroll: true });
}

export function toMenu() {
  audio.init();
  audio.resume();
  audio.intensity = 0;
  audio.play('ui');
  clearInput();
  race.phase = 'attract';
  stage();
  setState({ screen: 'menu', results: null });
}

export function pause() {
  if (getState().screen !== 'racing' || race.phase === 'finish') return;
  clearInput();
  setState({ screen: 'paused' });
  audio.suspend();
}
export function resume() {
  if (getState().screen !== 'paused') return;
  clearInput();
  setState({ screen: 'racing' });
  audio.resume();
  last = performance.now();
  canvas.focus({ preventScroll: true });
}

function syncAudio() {
  const s = getState().settings;
  audio.setVolumes(s.sfx, s.music, s.muted);
}

export function updateSettings(patch: Partial<Settings>) {
  const prev = getState().settings;
  const s = { ...prev, ...patch };
  setState({ settings: s });
  syncAudio();
  P.assist = s.assist;
  if (patch.camera !== undefined) { rig.mode = s.camera; rig.reset(); }
  if (patch.quality !== undefined) { quality.level = s.quality < 0 ? (getState().touch ? 1 : 0) : s.quality; quality.warm = 2; quality.acc = 0; quality.frames = 0; applyQuality(); }
  if (patch.theme !== undefined && patch.theme !== appliedTheme) { applyTheme(patch.theme); appliedTheme = patch.theme; applyQuality(); }
  if (patch.paint !== undefined) hero.paintMat.color.setHex(PAINTS[patch.paint].hex);
  if (race.phase === 'attract' && (patch.mode !== undefined || patch.difficulty !== undefined)) stage();
}

function onAction(a: Action) {
  const st = getState();
  if (a === 'mute') { updateSettings({ muted: !st.settings.muted }); return; }
  if (a === 'quality') {
    const q = st.settings.quality >= 2 ? -1 : st.settings.quality + 1;
    updateSettings({ quality: q });
    hud.message('QUALITY ' + (q < 0 ? 'AUTO' : QUALITY[q].name), 1.1);
    return;
  }
  if (a === 'pause') { if (st.screen === 'racing') pause(); else if (st.screen === 'paused') resume(); return; }
  if (a === 'restart') { if (st.screen === 'racing' || st.screen === 'results') startRace(); return; }
  if (st.screen !== 'racing') return;
  if (a === 'camera') {
    rig.cycle();
    updateSettings({ camera: rig.mode });
    hud.message(CAMS[rig.mode] + ' CAM', 1);
  }
  if (a === 'reset') resetToTrack();
}

function resetToTrack() {
  if (race.phase !== 'race' || race.resetCd > 0 || P.wreckT > 0) return;
  race.resetCd = 2;
  placePlayer(P, P.loc.s, 0);
  race.combo = 0; race.mult = 1; race.driftT = 0;
  fx.foam.clear(); fx.rubber.clear();
  rig.snap(P.h);
  hud.message('RESET', 0.9);
}

/* -------------------------------------------------------------- events */
const events: PhysicsEvents = {
  wall(point, vn) {
    impactSparks(point, vn, P.vx, P.vz);
    audio.play('crash', Math.min(0.8, vn * 0.05));
    const o = TR[P.loc.i], side = Math.sign(P.loc.d);
    rig.impact(o.rx * side, o.rz * side, Math.min(0.8, vn * 0.045));
    rumble(vn * 0.06, 180);
    if (vn > 7) race.hurt = Math.min(0.9, race.hurt + vn * 0.035);
    if (vn > 6 && race.combo > 0) { if (race.combo > 250) hud.popup('COMBO LOST', '#ff5a5a'); race.combo = 0; race.mult = 1; race.driftT = 0; }
  },
  scrape(point) { scrapeSpark(point, STEP, P.vx, P.vz); },
  turbo(tier) {
    audio.play('turbo', tier);
    hud.popup(['', 'TURBO', 'SUPER TURBO', 'ULTRA TURBO'][tier], ['', '#53c8ff', '#ffcf33', '#ff4fd0'][tier]);
    for (let k = 0; k < 20; k++) fx.sparks.emit(tmp.set(P.x, P.loc.y + 0.4, P.z).addScaledVector(fwd.set(Math.sin(P.h), 0, Math.cos(P.h)), -2.4), P.vx * 0.7 + R(-6, 6), R(0, 6), P.vz * 0.7 + R(-6, 6), R(0.2, 0.5), R(0.15, 0.3), TIER_COLORS[tier]);
    rig.shake = Math.max(rig.shake, 0.1 * tier);
    rumble(0.25 * tier, 160);
  },
  wreck() {
    race.wrecks++;
    race.combo = 0; race.mult = 1;
    audio.play('wreck');
    hud.message('WRECKED', 1.8, '#ff5a5a');
    race.hurt = 1;
    rig.shake = 1;
    impactSparks(tmp.set(P.x, P.loc.y + 0.8, P.z), 20, P.vx, P.vz);
    rumble(1, 600);
  },
};
const tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), col = new THREE.Color();

/* --------------------------------------------------------------- props */
function resetProps() {
  for (const p of props) {
    p.obj.position.copy(p.home); p.obj.rotation.copy(p.homeRot);
    p.flying = false; p.rest = false; p.cool = 0; p.vel.set(0, 0, 0);
  }
}
function knock(p: any, nx: number, nz: number, vx: number, vz: number) {
  const speed = Math.hypot(vx, vz), power = 4 + speed * 0.55;
  p.vel.set(vx * 0.55 + nx * power * 0.5, 3.5 + speed * 0.13 + R(0, 2), vz * 0.55 + nz * power * 0.5);
  p.spin.set(R(-9, 9), R(-9, 9), R(-9, 9));
  p.flying = true; p.rest = false; p.cool = 0.35;
  col.set(p.debris);
  const P0 = p.obj.position;
  for (let i = 0; i < 12; i++) emitShard(tmp.set(P0.x, P0.y + 0.7, P0.z), vx * 0.5 + R(-7, 7), R(2, 10), vz * 0.5 + R(-7, 7), col, p.home.y - p.lift + 0.06);
  for (let i = 0; i < 7; i++) fx.debris.emit(tmp.set(P0.x, P0.y + 0.7, P0.z), vx * 0.45 + R(-6, 6), R(2, 9), vz * 0.45 + R(-6, 6), R(0.6, 1.3), R(0.1, 0.26), col);
}
function collideProps() {
  const fxh = Math.sin(P.h), fzh = Math.cos(P.h);
  const speed = P.speed;
  for (const p of props) {
    if (p.cool > 0) continue;
    const O = p.obj.position;
    if (Math.abs(O.x - P.x) < 6 && Math.abs(O.z - P.z) < 6 && Math.abs(O.y - P.y) < 2.2) {
      for (const off of [1.3, -1.3]) {
        const dx = O.x - (P.x + fxh * off), dz = O.z - (P.z + fzh * off), d = Math.hypot(dx, dz), min = p.r + 1.05;
        if (d >= min) continue;
        const nx = d > 0.01 ? dx / d : fxh, nz = d > 0.01 ? dz / d : fzh;
        O.x += nx * (min - d); O.z += nz * (min - d);
        knock(p, nx, nz, P.vx, P.vz);
        const loss = p.r > 0.8 ? 0.84 : p.r > 0.45 ? 0.93 : 0.97;
        P.vx *= loss; P.vz *= loss;
        if (speed > 3) {
          audio.play('smash', Math.min(0.6, speed * 0.015));
          rig.shake = Math.max(rig.shake, Math.min(0.5, speed * 0.008 * (p.r + 0.3)));
          rumble(p.r * 0.5, 110);
          if (p.r > 0.8) damagePlayer(P, speed * 0.12, events);
          race.smashed++;
          race.score += 50;
          P.nitro = Math.min(1, P.nitro + 0.025);
        }
        break;
      }
    }
    if (p.cool > 0) continue;
    for (const r of rivals.list) {
      if (Math.abs(O.x - r.x) > 2.5 || Math.abs(O.z - r.z) > 2.5 || Math.abs(O.y - r.y) > 2.2) continue;
      const dx = O.x - r.x, dz = O.z - r.z, d = Math.hypot(dx, dz) || 1;
      knock(p, dx / d, dz / d, Math.sin(r.h) * r.v, Math.cos(r.h) * r.v);
      r.v *= 0.97;
      break;
    }
  }
}
const ploc = { i: 0, s: 0, d: 0, y: 0, k: 0 };
function updateProps(dt: number) {
  for (const p of props) {
    if (p.cool > 0) p.cool -= dt;
    if (!p.flying) continue;
    const O = p.obj.position;
    p.vel.y -= 22 * dt;
    O.addScaledVector(p.vel, dt);
    p.obj.rotation.x += p.spin.x * dt; p.obj.rotation.y += p.spin.y * dt; p.obj.rotation.z += p.spin.z * dt;
    locate(O.x, O.z, p.hint, ploc); p.hint = ploc.i;
    const onRoad = Math.abs(ploc.d) < HW + 0.3;
    const floor = onRoad ? ploc.y + 0.15 : -0.3;
    if (O.y < floor && p.vel.y < 0) {
      if (!onRoad) { impactSparks(O, 6, 0, 0, C_DROP); p.flying = false; continue; }
      O.y = floor;
      p.vel.y *= -0.35; p.vel.x *= 0.68; p.vel.z *= 0.68; p.spin.multiplyScalar(0.6);
      if (Math.abs(p.vel.y) < 1.2 && Math.hypot(p.vel.x, p.vel.z) < 1.2) { p.flying = false; p.rest = true; }
    }
  }
}

/* ------------------------------------------------------- car vs rivals */
const sDiff = (a: number, b: number) => { let d = a - b; if (d > TRACK_LEN / 2) d -= TRACK_LEN; if (d < -TRACK_LEN / 2) d += TRACK_LEN; return d; };

function collideRivals() {
  const fxh = Math.sin(P.h), fzh = Math.cos(P.h);
  for (const r of rivals.list) {
    if (Math.abs(r.x - P.x) > 6.5 || Math.abs(r.z - P.z) > 6.5 || Math.abs(r.y - P.y) > 2) continue;
    const rs = Math.sin(r.h), rc = Math.cos(r.h);
    let best = 0, nx = 0, nz = 0;
    for (const a of [1.3, -1.3]) for (const b of [1.3, -1.3]) {
      const dx = P.x + fxh * a - (r.x + rs * b), dz = P.z + fzh * a - (r.z + rc * b), d = Math.hypot(dx, dz);
      const pen = 2.05 - d;
      if (pen > best && d > 0.001) { best = pen; nx = dx / d; nz = dz / d; }
    }
    if (!best) continue;
    const o = TR[idx(Math.round(r.s / DS))];
    const along = nx * o.hx + nz * o.hz, across = nx * o.rx + nz * o.rz;
    P.x += nx * best * 0.6; P.z += nz * best * 0.6;
    r.d = clamp(r.d - across * best * 0.55, -6.6, 6.6);
    const rvx = o.hx * r.v, rvz = o.hz * r.v;
    const vn = (P.vx - rvx) * nx + (P.vz - rvz) * nz;
    if (vn < 0) {
      const j = -vn * 0.62;
      P.vx += nx * j; P.vz += nz * j;
      r.v = Math.max(0, r.v - along * j * 0.8);
      const hit = -vn;
      if (hit > 4 && race.hitCd <= 0) {
        race.hitCd = 0.3;
        tmp.set((P.x + r.x) / 2, P.loc.y + 0.6, (P.z + r.z) / 2);
        impactSparks(tmp, hit, P.vx, P.vz);
        audio.play('crash', Math.min(0.7, hit * 0.045));
        rig.impact(-nx, -nz, Math.min(0.7, hit * 0.04));
        rumble(hit * 0.05, 150);
        r.wobble = 0.6;
        if (hit > 9) { r.stun = 0.8; hud.popup('SHUNT!', '#ff8a3a'); race.score += 100; }
        damagePlayer(P, (hit - 8) * 0.9, events);
      }
    }
  }
}

/* ---------------------------------------------------------- simulation */
function autopilot(vTarget = 34): Controls {
  const look = P.loc.i + Math.round((9 + P.speed * 0.3) / DS);
  const t = surf(look, 0);
  const want = Math.atan2(t.x - P.x, t.z - P.z);
  const err = wrapAngle(want - P.h);
  return { steer: clamp(-err * 2.6, -1, 1), throttle: P.vf < vTarget ? 1 : 0, brake: P.vf > vTarget + 8 ? 1 : 0, hand: false, boost: false, lookBack: false };
}

function raceStep(dt: number, raw: Controls) {
  const s = getState().settings;
  const finished = race.phase === 'finish';
  const inp = finished ? autopilot(30) : raw;
  race.time += dt;
  race.hitCd -= dt; race.padCd -= dt; race.resetCd -= dt;
  const wasBoosting = P.boosting;
  if (finished) P.health = 100; // nothing that happens on the cool-down cruise can hurt
  stepPlayer(P, dt, inp, events);
  if (rivals.list.length) {
    rivals.step(dt, race.time, { s: P.loc.s, d: P.loc.d, v: Math.max(0, P.vf), progress: P.progress }, s.laps);
    collideRivals();
  }
  collideProps();
  if (P.boosting && !wasBoosting) rig.shake = Math.max(rig.shake, 0.18);
  if (finished) return;
  race.topSpeed = Math.max(race.topSpeed, P.speed);

  // pickups and pads
  const hit = items.check(P.loc.s, P.loc.d, P.loc.y, dt);
  if (hit.pad && race.padCd <= 0) { race.padCd = 1; P.boostT = Math.max(P.boostT, 1.3); audio.play('pad'); hud.popup('BOOST PAD', '#53c8ff'); rig.shake = Math.max(rig.shake, 0.25); rumble(0.5, 200); }
  if (hit.cell) {
    P.nitro = Math.min(1, P.nitro + 0.22); P.health = Math.min(100, P.health + 4); race.score += 100;
    audio.play('pickup'); hud.popup('+NITRO');
    for (let k = 0; k < 16; k++) fx.sparks.emit(hit.cell.pos, P.vx * 0.6 + R(-6, 6), R(-1, 6), P.vz * 0.6 + R(-6, 6), R(0.2, 0.45), R(0.06, 0.12), TIER_COLORS[2]);
  }

  // slipstream and near misses
  let inDraft = false;
  for (const r of rivals.list) {
    const ds = sDiff(r.s, P.loc.s), dd = r.d - P.loc.d;
    if (ds > 4 && ds < 26 && Math.abs(dd) < 2.2 && P.vf > 30) inDraft = true;
    if (r.wasAhead && ds < -0.5 && ds > -12) {
      r.wasAhead = false;
      if (Math.abs(dd) > 1.9 && Math.abs(dd) < 3.8 && P.vf - r.v > 4) {
        race.nearMisses++; race.score += 150; P.nitro = Math.min(1, P.nitro + 0.1);
        audio.play('nearmiss'); hud.popup('NEAR MISS +150', '#8affc1');
      }
    } else if (!r.wasAhead && ds > 1.5 && ds < 40) r.wasAhead = true;
  }
  P.draft = clamp(P.draft + (inDraft ? dt : -dt * 2), 0, 1);
  P.drafting = P.draft > 0.45;
  if (P.drafting && !race.wasDrafting) hud.popup('SLIPSTREAM', '#bfe9ff');
  race.wasDrafting = P.drafting;

  // wrong way
  const o = TR[P.loc.i];
  const along = P.vx * o.hx + P.vz * o.hz;
  if (along < -5 && Math.sin(P.h) * o.hx + Math.cos(P.h) * o.hz < -0.3) race.wrongT += dt; else race.wrongT = 0;
  if (race.wrongT > 0.8) hud.message('WRONG WAY', 0.3, '#ff5a5a');

  // drift scoring: only counts while actually making progress down the road
  const sliding = Math.abs(P.slip) > 0.14 && P.speed > 14 && along > 10 && P.wreckT <= 0 && P.wallT <= 0;
  if (sliding) {
    race.driftT += dt; race.idle = 0;
    race.mult = 1 + Math.min(4, Math.floor(race.driftT / 1.5));
    race.combo += P.speed * Math.min(Math.abs(P.slip), 0.8) * dt * 26 * race.mult;
    race.bestCombo = Math.max(race.bestCombo, race.combo);
  } else if (race.combo > 0) {
    race.idle += dt;
    if (race.idle > 1.9) bankCombo();
  }

  // checkpoints and laps, driven by furthest distance reached so reversing can never be farmed
  race.maxProgress = Math.max(race.maxProgress, P.progress);
  const quarter = TRACK_LEN / 4;
  if (race.maxProgress >= race.nextCp * quarter) {
    const lapT = race.time - race.lapStart;
    const c = (race.nextCp - 1) % 4;
    if (c < 3) {
      race.splits[c] = lapT;
      const ref = race.bestSplits[c];
      const delta = ref === undefined ? '' : `   ${lapT <= ref ? '−' : '+'}${Math.abs(lapT - ref).toFixed(2)}`;
      hud.message(`CHECKPOINT ${c + 1}   ${fmt(lapT)}${delta}`, 1.4, ref !== undefined && lapT > ref ? '#ffb0b0' : '#ffffff');
      audio.play('checkpoint');
      P.nitro = Math.min(1, P.nitro + 0.12);
      P.health = Math.min(100, P.health + 12);
    } else completeLap(lapT);
    race.nextCp++;
  }

  // standings
  let pos = 1;
  for (const r of rivals.list) if (r.finished || r.progress > P.progress) pos++;
  race.position = pos;
  if (pos !== race.posShown && race.hitCd <= 0 && race.time > 2.5) {
    if (pos < race.posShown) { race.overtakes += race.posShown - pos; hud.popup(`OVERTAKE · P${pos}`, '#ffffff'); }
    race.posShown = pos;
    race.hitCd = 0.25;
  }

  if (s.mode === 'trial') {
    ghost.record(dt, P.x, P.loc.y, P.z, P.h);
  }
  if (s.mode === 'drift' && race.time >= DRIFT_TIME) finishRace();
}

function bankCombo() {
  if (race.combo <= 0) return;
  const c = Math.round(race.combo);
  race.score += c;
  if (c > 300) { hud.popup(`DRIFT +${c.toLocaleString()}`); audio.play('checkpoint'); }
  race.combo = 0; race.mult = 1; race.driftT = 0;
}

function completeLap(lapT: number) {
  const st = getState(), s = st.settings;
  race.laps.push(lapT);
  race.lapsDone++;
  race.lapStart = race.time;
  const sessionBest = lapT < race.bestSessionLap;
  if (sessionBest) { race.bestSessionLap = lapT; race.bestSplits = race.splits.slice(); }
  const best = st.records.bestLap;
  const isRecord = best === null || lapT < best;
  if (isRecord) { race.newRecord = true; setState({ records: { ...st.records, bestLap: lapT } }); }
  if (s.mode === 'trial') {
    ghost.commit(lapT); // the ghost keeps its own best, independent of records set in other modes
    ghost.startLap();
  }
  if (s.mode !== 'drift' && race.lapsDone >= s.laps) { finishRace(); return; }
  resetProps();
  if (s.mode !== 'drift' && race.lapsDone === s.laps - 1) {
    hud.message(`FINAL LAP   ${fmt(lapT)}`, 2.6, '#ffcf33');
    audio.play('finalLap');
    audio.intensity = 2;
  } else {
    hud.message(`${isRecord ? 'BEST LAP' : 'LAP ' + race.lapsDone}   ${fmt(lapT)}`, 2.4, isRecord ? '#ffcf33' : '#ffffff');
    audio.play(isRecord ? 'best' : 'lap');
  }
}

let pending: Results | null = null;
function finishRace() {
  if (race.done) return;
  race.done = true;
  race.finalTime = race.time;
  bankCombo();
  const st = getState(), s = st.settings;
  const before = totalStars(st.records);
  const records: Records = { ...st.records, gp: { ...st.records.gp }, races: st.records.races + 1 };
  let medal = 0, title = '', subtitle = '';
  const standings: Standing[] = [];
  const stats: [string, string][] = [];
  let newRecord = race.newRecord;
  const playerBest = race.laps.length ? Math.min(...race.laps) : null;
  if (s.mode === 'gp') {
    const rows = [
      ...rivals.list.map((r) => ({
        name: r.name, color: r.css, player: false, best: r.best,
        // rivals still on track get a projected time from their current pace
        time: r.finishTime ?? race.time + Math.max(0.3, (s.laps * TRACK_LEN - r.progress) / Math.max(35, r.v)),
      })),
      { name: 'YOU', color: PAINTS[s.paint].css, player: true, best: playerBest, time: race.time },
    ].sort((a, b) => a.time - b.time);
    const pos = rows.findIndex((r) => r.player) + 1;
    race.position = pos;
    rows.forEach((r, i) => standings.push({ ...r, gap: i === 0 ? fmt(r.time) : '+' + (r.time - rows[0].time).toFixed(2) }));
    medal = pos <= 3 ? 4 - pos : 0;
    const prev = records.gp[s.difficulty];
    if (s.laps >= 3 && (!prev || pos < prev)) records.gp[s.difficulty] = pos; // sprints don't earn stars
    title = pos === 1 ? 'VICTORY' : pos <= 3 ? 'PODIUM FINISH' : `FINISHED P${pos}`;
    subtitle = `${s.difficulty.toUpperCase()} GRAND PRIX · ${s.laps} LAP${s.laps > 1 ? 'S' : ''}`;
    stats.push(['Race time', fmt(race.time)], ['Best lap', fmt(playerBest)], ['Overtakes', String(race.overtakes)], ['Near misses', String(race.nearMisses)]);
  } else if (s.mode === 'trial') {
    const [b, sv, g] = trialTargets();
    medal = playerBest === null ? 0 : playerBest <= g ? 3 : playerBest <= sv ? 2 : playerBest <= b ? 1 : 0;
    records.trialMedal = Math.max(records.trialMedal, medal);
    title = ['SESSION COMPLETE', 'BRONZE LAP', 'SILVER LAP', 'GOLD LAP'][medal];
    subtitle = `TIME TRIAL · ${s.laps} LAP${s.laps > 1 ? 'S' : ''}`;
    stats.push(['Best lap', fmt(playerBest)], ['Total', fmt(race.time)], ['Gold target', fmt(g)], ['Silver target', fmt(sv)], ['Bronze target', fmt(b)], ['All-time best', fmt(records.bestLap)]);
  } else {
    const score = race.score;
    medal = DRIFT_MEDALS.filter((m) => score >= m).length;
    newRecord = score > records.driftBest;
    records.driftBest = Math.max(records.driftBest, score);
    records.driftMedal = Math.max(records.driftMedal, medal);
    title = ['TIME UP', 'BRONZE DRIFTER', 'SILVER DRIFTER', 'GOLD DRIFTER'][medal];
    subtitle = `DRIFT ATTACK · ${DRIFT_TIME} SECONDS`;
    stats.push(['Score', score.toLocaleString()], ['Best combo', Math.round(race.bestCombo).toLocaleString()], ['Personal best', records.driftBest.toLocaleString()], ['Next medal', medal < 3 ? DRIFT_MEDALS[medal].toLocaleString() : '—']);
  }
  stats.push(['Top speed', Math.round(race.topSpeed * 3.6) + ' km/h'], ['Stalls smashed', String(race.smashed)]);
  const after = totalStars(records);
  const unlocked = PAINTS.filter((p) => p.stars > before && p.stars <= after).map((p) => p.name);
  pending = { mode: s.mode, title, subtitle, medal, standings, stats, laps: race.laps.slice(), unlocked, newRecord };
  setState({ records });
  race.phase = 'finish';
  race.finishT = 0;
  rig.reset();
  P.drafting = false;
  hud.message(s.mode === 'drift' ? 'TIME UP' : 'FINISH', 2.4, '#ffcf33');
  audio.play('finish');
  audio.intensity = 0;
  clearInput();
}

function simulate(dt: number, inp: Controls) {
  timeU.value += dt;
  if (race.phase === 'intro') {
    race.t += dt;
    const rem = 3.6 - race.t;
    const n = Math.ceil(rem);
    if (n <= 3 && n > 0 && n !== race.lastCount) { race.lastCount = n; hud.countdown(String(n)); audio.play('count'); }
    const autoGas = document.body.classList.contains('touch') && getState().settings.autoGas;
    const gas = inp.throttle > 0.5 && !autoGas;
    if (gas && !race.prevThrottle) race.pressedAt = rem;
    if (!gas) race.pressedAt = -1;
    race.prevThrottle = gas;
    if (rem <= 0) {
      race.phase = 'race';
      hud.countdown('GO'); audio.play('go');
      if (race.pressedAt > 0 && race.pressedAt <= 1.15) { P.boostT = 1.5; hud.popup('PERFECT START', '#ffcf33'); audio.play('turbo', 3); rig.shake = 0.3; }
      else if (race.pressedAt > 2.2) { P.wheelspin = 1; hud.popup('WHEELSPIN', '#ff8a3a'); }
    }
  }
  if (race.phase === 'race' || race.phase === 'finish') {
    accumulator += dt;
    while (accumulator >= STEP) { raceStep(STEP, inp); accumulator -= STEP; }
    emitCarFx(dt, P, inp, hero.root.quaternion, hero.root.position, QUALITY[quality.level].fx);
    emitRivalFx(dt, rivals.list, camera.position, QUALITY[quality.level].fx);
  } else {
    carFx.level = 0; carFx.drift = 0;
    if (Math.random() < dt * 14) {
      const s = Math.sin(P.h), c = Math.cos(P.h);
      fx.mist.emit(tmp.set(P.x - s * 2.6 + R(-1, 1), P.loc.y + 0.25, P.z - c * 2.6 + R(-1, 1)), R(-0.6, 0.6), R(0.1, 0.5), R(-0.6, 0.6), 2, R(0.4, 0.8), col.setRGB(0.72, 0.8, 0.84));
    }
  }
  if (race.phase === 'finish') {
    race.finishT += dt;
    if (race.finishT > 3 && pending && getState().screen === 'racing') { setState({ screen: 'results', results: pending }); pending = null; }
  }
  race.hurt = Math.max(0, race.hurt - dt * 1.4);
  updateProps(dt);
  updateShards(dt);
}

/* -------------------------------------------------------------- visuals */
const _m = new THREE.Matrix4(), _f = new THREE.Vector3(), _l = new THREE.Vector3(), _n = new THREE.Vector3(), _tv = new THREE.Vector3(), _rv = new THREE.Vector3();
const normal = new THREE.Vector3(0, 1, 0);
const pose = { x: 0, y: 0, z: 0, h: 0 };

function orient(alpha: number, dt = 1) {
  pose.x = lerp(P.px, P.x, alpha); pose.z = lerp(P.pz, P.z, alpha); pose.y = lerp(P.py, P.loc.y, alpha);
  pose.h = P.ph + wrapAngle(P.h - P.ph) * alpha;
  const i = P.loc.i, o = TR[i], a = TR[idx(i - 3)], b = TR[idx(i + 3)];
  const slope = ((b.p.y + b.k * P.loc.d) - (a.p.y + a.k * P.loc.d)) / (6 * DS);
  _tv.set(o.hx, slope, o.hz);
  _rv.set(o.rx, P.loc.k, o.rz);
  _n.crossVectors(_rv, _tv).normalize();
  normal.lerp(_n, dt >= 1 ? 1 : 1 - Math.exp(-16 * dt)).normalize();
  _f.set(Math.sin(pose.h), 0, Math.cos(pose.h));
  _f.addScaledVector(normal, -_f.dot(normal)).normalize();
  _l.crossVectors(normal, _f);
  _m.makeBasis(_l, normal, _f);
  hero.root.quaternion.setFromRotationMatrix(_m);
  hero.root.position.set(pose.x, pose.y, pose.z);
  hero.root.updateMatrixWorld(true);
}

function updateHero(dt: number, alpha: number, inp: Controls) {
  orient(alpha, dt);
  const B = hero.body;
  B.rotation.z = damp(B.rotation.z, clamp(P.yawRate * P.vf * 0.0011, -0.065, 0.065), 7, dt);
  B.rotation.x = damp(B.rotation.x, clamp(-P.accel * 0.0011, -0.035, 0.04), 7, dt);
  B.position.y = reducedMotion ? 0 : Math.sin(timeU.value * 31) * 0.004 * Math.min(1, P.speed / 30);
  for (const w of hero.wheels) {
    w.spin.rotation.x = (w.spin.rotation.x + (P.vf / 0.38) * dt * (w.front || !inp.hand ? 1 : 0.25)) % (Math.PI * 2);
    if (w.front) w.steer.rotation.y = clamp(-P.steer * 0.36 - P.slip * 0.8, -0.6, 0.6);
  }
  hero.tailMat.color.setRGB(inp.brake > 0 && P.vf > 1 ? 12 : 5, 0.12, 0.28);
  for (const f of hero.flames) { f.visible = P.boosting; if (P.boosting) f.scale.set(1, 1, 0.75 + Math.random() * 0.6); }
}

const sunP = new THREE.Vector3(), size = new THREE.Vector2(), fw = new THREE.Vector3();
function render(dt: number, alpha: number) {
  const st = getState(), s = st.settings;
  const inp = st.screen === 'racing' && race.phase !== 'finish' ? readInput(s.autoGas) : IDLE;
  updateHero(dt, alpha, race.phase === 'intro' ? IDLE : inp);
  rivals.draw(dt, alpha, timeU.value);
  rig.update(dt, {
    x: pose.x, y: pose.y, z: pose.z, h: pose.h, vx: P.vx, vz: P.vz, speed: P.speed, vf: P.vf, slip: P.slip, boosting: P.boosting, drifting: P.drifting, i: P.loc.i, s: P.loc.s,
  }, {
    view: race.phase, introU: race.t / 3.5, lookBack: inp.lookBack, reduced: reducedMotion, shakeOn: s.shake, time: performance.now() / 1000,
    hood: (p, l) => { hero.body.localToWorld(p.set(0, 1.38, 0.75)); hero.body.localToWorld(l.set(0, 0.95, 14)); },
  });
  if (s.mode === 'trial' && race.phase === 'race') ghost.show(race.time - race.lapStart); else ghost.show(null);
  items.draw(timeU.value, camera.position);

  const texel = (110 / sun.shadow.mapSize.x) * 4;
  sun.target.position.set(Math.round((pose.x + Math.sin(pose.h) * 22) / texel) * texel, pose.y, Math.round((pose.z + Math.cos(pose.h) * 22) / texel) * texel);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 150);
  fx.sunGlow.position.copy(camera.position).addScaledVector(SUN_DIR, 3000);
  updateLanterns(timeU.value);
  updatePetals(dt, tmp.set(camera.position.x, pose.y, camera.position.z).lerp(hero.root.position, 0.5), hero.root.position, { x: P.vx, z: P.vz }, P.speed);
  updateBirds(dt, hero.root.position);
  updateGulls(timeU.value);

  const scale = renderer.getDrawingBufferSize(size).y * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  for (const k of ['spray', 'mist', 'drops', 'sparks', 'debris', 'smoke']) { fx[k].mat.uniforms.scale.value = scale; fx[k].flush(); }
  const hood = rig.mode === 2 && race.phase === 'race';
  hero.headMat.color.setScalar(hood ? 1.1 : 3.5);
  fx.mist.mat.uniforms.opacity.value = rig.mode === 4 ? 0.6 : 0.24;
  fx.spray.mat.uniforms.opacity.value = hood || rig.mode === 4 ? 0.85 : camera.aspect < 1 ? 0.3 : 0.52;

  if (skipDraw) return; // test hook: run everything except the GPU work
  const q = QUALITY[quality.level];
  frameNo++;
  renderer.shadowMap.autoUpdate = true;
  if (q.refl > 0 && frameNo % q.every === 0) renderReflection();
  if (q.post && post.ok) {
    const u = post.uniforms;
    const live = race.phase === 'race' && !reducedMotion && rig.mode !== 4;
    u.uSpeed.value = live ? clamp((P.speed - 24) / 62, 0, 1) * (P.boosting ? 1 : 0.62) : 0;
    u.uBoost.value = damp(u.uBoost.value, live && P.boosting ? 1 : 0, 7, dt);
    const low = race.phase === 'race' && P.health < 30 ? 0.25 + Math.sin(timeU.value * 6) * 0.1 : 0;
    u.uDamage.value = Math.max(race.hurt, low);
    u.uAspect.value = camera.aspect;
    sunP.copy(camera.position).addScaledVector(SUN_DIR, 100).project(camera);
    camera.getWorldDirection(fw);
    const facing = fw.dot(SUN_DIR) > 0;
    u.uSun.value.set(facing ? sunP.x * 0.5 + 0.5 : 0.1, facing ? sunP.y * 0.5 + 0.5 : 1.15);
    post.bloom.strength = bloomStrength;
    post.composer.render(dt);
  } else renderer.render(scene, camera);
}

/* ------------------------------------------------------------------ HUD */
const GEARS = [0, 14, 25, 36, 47, 58, 90];
function gearInfo() {
  const v = Math.abs(P.vf);
  let g = 1;
  while (g < 6 && v > GEARS[g]) g++;
  return { g, rpm: 0.3 + 0.7 * clamp((v - GEARS[g - 1]) / (GEARS[g] - GEARS[g - 1]), 0, 1) };
}

let hudFrame = 0;
function updateHud(dt: number) {
  hudFrame++;
  const st = getState(), s = st.settings;
  const { g, rpm } = gearInfo();
  hud.text('speed', String(Math.round(P.speed * 3.6)));
  hud.text('gear', P.vf < -0.5 ? 'R' : P.speed < 0.5 ? 'N' : String(g));
  hud.style('rpmarc', 'stroke-dashoffset', String(Math.round(100 - (P.speed < 0.5 ? 8 : rpm * 100))));
  hud.style('nitrofill', 'transform', `scaleX(${P.nitro.toFixed(3)})`);
  hud.style('hpfill', 'transform', `scaleX(${(P.health / 100).toFixed(3)})`);
  hud.style('hpfill', 'background', P.health > 50 ? '#8affc1' : P.health > 25 ? '#ffcf33' : '#ff4a4a');
  const clock = race.phase === 'intro' ? 0 : race.time - race.lapStart;
  if (s.mode === 'drift') {
    hud.text('lapn', 'TIME LEFT');
    hud.text('laptime', fmt(Math.max(0, DRIFT_TIME - race.time)));
    hud.text('bestl', 'RECORD ' + st.records.driftBest.toLocaleString());
  } else {
    hud.text('lapn', `LAP ${Math.min(s.laps, race.lapsDone + 1)} / ${s.laps}`);
    hud.text('laptime', fmt(race.done ? race.finalTime : clock));
    hud.text('bestl', 'BEST ' + fmt(st.records.bestLap));
  }
  hud.show('posbox', s.mode === 'gp');
  hud.show('scorebox', s.mode !== 'trial');
  // coach new players through their first couple of races
  const coaching = st.records.races < 2 && race.phase !== 'finish' && race.time < 16;
  hud.show('hint', coaching);
  if (coaching) {
    const touch = document.body.classList.contains('touch');
    hud.text('hint', race.time < 4 ? (touch ? 'STEER WITH ◀ ▶ · GAS IS AUTOMATIC' : 'W / ↑ TO ACCELERATE · A D TO STEER')
      : race.time < 10 ? (touch ? 'HOLD DRIFT IN CORNERS, LET GO FOR TURBO' : 'HOLD SPACE IN CORNERS, LET GO FOR TURBO')
      : (touch ? 'TAP NITRO ON THE STRAIGHTS' : 'SHIFT FOR NITRO · GOLD RINGS REFILL IT'));
  }
  if (s.mode === 'gp') { hud.text('pos', String(race.position)); hud.text('posn', '/' + (rivals.list.length + 1)); }
  hud.text('score', race.score.toLocaleString());
  hud.style('drift', 'opacity', race.combo > 40 ? '1' : '0');
  if (race.combo > 40) { hud.text('driftv', Math.round(race.combo).toLocaleString()); hud.text('driftm', 'DRIFT ×' + race.mult); }
  hud.style('charge', 'opacity', P.drifting ? '1' : '0');
  if (P.drifting) {
    const tier = [0.5, 1.25, 2.3].filter((t) => P.charge >= t).length;
    hud.style('chargefill', 'transform', `scaleX(${clamp(P.charge / 2.3, 0.02, 1).toFixed(3)})`);
    hud.style('chargefill', 'background', ['#e8eefc', '#3fc0ff', '#ffcf33', '#ff4fd0'][tier]);
  }
  hud.tickMessage(dt);
  if (hudFrame % 2 === 0) hud.drawMap(P, rivals.list, race.nextCp - 1);
  if (hudFrame % 12 === 0 && s.mode === 'gp') {
    const rows = [...rivals.list.map((r) => ({ n: r.name, p: r.finished ? 1e9 - (r.finishTime ?? 0) : r.progress, c: r.css, me: false })), { n: 'YOU', p: P.progress, c: PAINTS[s.paint].css, me: true }].sort((a, b) => b.p - a.p);
    const box = document.getElementById('board');
    if (box) {
      const html = rows.map((r, i) => `<li class="${r.me ? 'me' : ''}"><b>${i + 1}</b><i style="background:${r.c}"></i>${r.n}<span>${r.me ? '' : Math.round(Math.abs(r.p - P.progress)) + 'm'}</span></li>`).join('');
      if (box.innerHTML !== html) box.innerHTML = html;
    }
  }
  const gi = document.getElementById('gear');
  if (gi && g !== race.lastGear) { race.lastGear = g; if (race.phase === 'race' && P.speed > 5) audio.play('shift'); }
}

function updateAudio(inp: Controls) {
  const gi = gearInfo();
  const active = getState().screen === 'racing' || getState().screen === 'results';
  audio.update({
    active, speed: P.speed, rpm: race.phase === 'intro' ? (inp.throttle ? 0.65 + Math.random() * 0.06 : 0.22) : gi.rpm, gear: gi.g,
    throttle: race.phase === 'finish' ? 0.3 : inp.throttle, spray: carFx.level, drift: carFx.drift, boost: P.boosting,
  });
  let near = 1e9, pan = 0, v = 0, closing = 0;
  if (active) for (const r of rivals.list) {
    const dx = r.x - P.x, dz = r.z - P.z, d = Math.hypot(dx, dz);
    if (d < near) { near = d; v = r.v; pan = (-dx * Math.cos(P.h) + dz * Math.sin(P.h)) / 10; closing = sDiff(r.s, P.loc.s) > 0 ? P.vf - r.v : r.v - P.vf; }
  }
  audio.setRival(near, pan, v, closing);
  audio.tickMusic();
}

/* -------------------------------------------------------------- quality */
function applyQuality() {
  const s = getState().settings;
  if (s.quality >= 0) quality.level = s.quality;
  const q = QUALITY[quality.level];
  const pr = Math.min(window.devicePixelRatio || 1, q.pr);
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (post.ok) { post.composer.setPixelRatio(pr); post.composer.setSize(w, h); }
  if (sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  waterUniformsShared.useRefl.value = q.refl > 0 ? 1 : 0;
  if (q.refl > 0) reflection.rt.setSize(Math.max(64, Math.min(1280, Math.round(w * pr * q.refl))), Math.max(64, Math.min(720, Math.round(h * pr * q.refl))));
}
function autoQuality(raw: number) {
  const st = getState();
  if (st.settings.quality >= 0 || st.screen === 'paused' || document.hidden || raw > 0.5) return;
  if (quality.warm > 0) { quality.warm -= raw; return; }
  quality.acc += raw; quality.frames++;
  if (quality.acc > 2.5) {
    const avg = quality.acc / quality.frames;
    quality.acc = 0; quality.frames = 0;
    quality.good = avg < 1 / 57 ? quality.good + 1 : 0;
    if (avg > 1 / 46 && quality.level < 2) { quality.level++; quality.warm = 1.5; applyQuality(); }
    else if (quality.good >= 4 && quality.level > 0 && !quality.upgraded) { quality.upgraded = true; quality.good = 0; quality.level--; quality.warm = 1.5; applyQuality(); }
  }
}

/* ------------------------------------------------------------ main loop */
function tick(dt: number) {
  const st = getState();
  const playing = st.screen === 'racing' || st.screen === 'results' || st.screen === 'menu';
  const inp = st.screen === 'racing' && race.phase !== 'finish' ? readInput(st.settings.autoGas) : IDLE;
  if (playing) simulate(dt, inp);
  render(playing ? dt : 0, race.phase === 'race' || race.phase === 'finish' ? clamp(accumulator / STEP, 0, 1) : 1);
  if (st.screen === 'racing') updateHud(dt);
  updateAudio(inp);
}

function frame(now: number) {
  requestAnimationFrame(frame);
  if (frozen) { render(0, 1); return; }
  const raw = (now - last) / 1000;
  last = now;
  const dt = clamp(raw, 0.001, 0.066);
  autoQuality(raw);
  pollGamepad(dt, onAction, driving());
  tick(dt);
}

/* test / debug hook used by the automated playtests */
(window as unknown as { __game: object }).__game = {
  P, race, audio, renderer, scene, camera, props, quality, TR,
  get rivals() { return rivals.list; },
  get state() { return getState(); },
  get length() { return TRACK_LEN; },
  freeze(v: boolean) { frozen = v; },
  noDraw(v: boolean) { skipDraw = v; },
  start: startRace, menu: toMenu, pause, resume, action: onAction, settings: updateSettings, autopilot, ideal: () => idealLap(),
  /** advance the simulation without drawing */
  advance(seconds: number, controls?: Partial<Controls> | 'auto', speed = 60) {
    for (let t = 0; t < seconds; t += 1 / 60) {
      const inp: Controls = controls === 'auto' ? { ...autopilot(speed) } : { ...IDLE, ...(controls || {}) };
      simulate(1 / 60, inp);
      orient(1, 1 / 60);
    }
  },
  draw(n = 2) { for (let k = 0; k < n; k++) { render(1 / 60, 1); if (getState().screen === 'racing') updateHud(1 / 60); } },
  idx, idxAt, surf,
};
