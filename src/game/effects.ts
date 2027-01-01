/** Particle emission for the player and rivals: spray, smoke, wake, rubber, drift sparks, damage smoke. */
import * as THREE from 'three';
import { floodAt, TR, TRACK_LEN, DS, idx } from './world/track';
import { clamp, smooth, R } from './world/ctx';
import { fx, C_SPRAY, C_MIST, C_SMOKE, C_DROP, C_SPARK } from './world/fx';
import type { Player } from './physics';
import type { Controls } from './input';
import type { Rival } from './rivals';

const C_DARK = new THREE.Color(0.022, 0.022, 0.026);
const C_FIRE = new THREE.Color(7, 2.2, 0.3);
export const TIER_COLORS = [new THREE.Color(1.5, 1.7, 2), new THREE.Color(0.6, 2.8, 9), new THREE.Color(9, 5.5, 0.5), new THREE.Color(9, 0.8, 5)];

const acc = { spray: 0, mist: 0, drops: 0 };
const _w = new THREE.Vector3(), _e = new THREE.Vector3();
export const car = { level: 0, drift: 0 };

export function emitCarFx(dt: number, p: Player, inp: Controls, q: THREE.Quaternion, pos: THREE.Vector3, density: number) {
  const speed = p.speed, flood = floodAt(p.loc.i);
  const drift = smooth(0.08, 0.45, Math.abs(p.slip)) * smooth(8, 20, speed);
  car.drift = drift;
  const base = smooth(3, 48, speed);
  car.level = base * (0.5 + 0.5 * flood) + drift * 0.8 + (p.boosting ? 0.25 : 0) + Math.abs(p.steer) * base * 0.25;
  const fxh = Math.sin(p.h), fzh = Math.cos(p.h), rx = -fzh, rz = fxh;
  const wet = flood > 0.5;
  const rate = wet ? 0.8 : 0.3;
  acc.spray = Math.min(100, acc.spray + dt * (base * 800 * rate + drift * 600 + (p.boosting ? 120 : 0)) * density);
  const n = Math.floor(acc.spray); acc.spray -= n;
  for (let k = 0; k < n; k++) {
    const side = k % 2 ? 1 : -1;
    _e.set(side * (1.0 + Math.random() * 0.3), 0.1 + Math.random() * 0.25, -1.65 - Math.random() * 0.5).applyQuaternion(q).add(pos);
    const back = Math.random() * dt;
    _e.x -= p.vx * back * 0.3; _e.z -= p.vz * back * 0.3;
    const outside = 1 + clamp(-side * p.steer - side * p.slip * 2, -0.4, 1.5);
    const out = (0.4 + Math.pow(Math.random(), 1.4) * 6.5) * outside * -side;
    const up = (wet ? R(0.8, 4.4) : R(0.3, 2.2)) * (0.45 + base * 0.65 + drift * 0.5);
    const carry = 0.84 + Math.random() * 0.18;
    fx.spray.emit(_e, p.vx * carry + rx * out, up, p.vz * carry + rz * out, R(0.35, wet ? 0.9 : 0.75), R(0.28, 0.58) * (wet ? 1.05 : 0.85), wet ? C_SPRAY : C_SMOKE);
  }
  acc.drops = Math.min(90, acc.drops + dt * (base * (wet ? 600 : 90) + drift * 200) * density);
  const nd = Math.floor(acc.drops); acc.drops -= nd;
  for (let k = 0; k < nd; k++) {
    const side = k % 2 ? 1 : -1, front = k % 5 === 0;
    _e.set(side * 1.15, 0.2, front ? 1.4 : -1.7).applyQuaternion(q).add(pos);
    const out = R(3, 13) * -side, c3 = R(0.7, 1.0);
    fx.drops.emit(_e, p.vx * c3 + rx * out, R(1.5, wet ? 7.5 : 3) * (0.4 + base), p.vz * c3 + rz * out, R(0.35, 0.9), R(0.03, 0.095), C_DROP);
  }
  acc.mist = Math.min(30, acc.mist + dt * (base * 80 + drift * 110 + (speed < 2 && inp.throttle ? 12 : 0) + (p.wheelspin > 0 ? 90 : 0)) * density);
  const nm = Math.floor(acc.mist); acc.mist -= nm;
  for (let k = 0; k < nm; k++) {
    _e.set(R(-1.5, 1.5), R(0.15, 0.6), R(-3.8, -2.4)).applyQuaternion(q).add(pos);
    const back = Math.random() * dt;
    _e.x -= p.vx * back; _e.z -= p.vz * back;
    fx.mist.emit(_e, p.vx * 0.14 + R(-1.5, 1.5), R(0.1, 0.8), p.vz * 0.14 + R(-1.5, 1.5), R(1.2, 2.4), R(0.8, 1.5), wet ? C_MIST : C_SMOKE);
  }
  // drift charge sparks: colour shows the turbo tier you have banked
  if (p.drifting && speed > 10) {
    const tier = [0.5, 1.25, 2.3].filter((t) => p.charge >= t).length;
    for (let k = 0; k < (tier ? 3 : 1); k++) {
      _e.set((Math.random() < 0.5 ? -1 : 1) * 1.15, 0.12, -1.5).applyQuaternion(q).add(pos);
      fx.sparks.emit(_e, p.vx * 0.82 + R(-4, 4), R(1.5, 6), p.vz * 0.82 + R(-4, 4), R(0.15, 0.4), R(0.09, 0.17) * (1 + tier * 0.25), TIER_COLORS[tier]);
    }
  }
  // battle damage
  if (p.health < 50 && Math.random() < dt * (55 + (50 - p.health) * 3)) {
    _e.set(R(-0.4, 0.4), 0.8, 1.5).applyQuaternion(q).add(pos);
    // a dedicated buoyant pool: it rises and trails behind the car
    fx.smoke.emit(_e, p.vx * 0.8 + R(-1, 1), R(1, 2.5), p.vz * 0.8 + R(-1, 1), R(0.7, 1.3), R(0.8, 1.35), C_DARK);
    if (p.health < 25 && Math.random() < 0.6) fx.sparks.emit(_e, p.vx * 0.85, R(2, 5), p.vz * 0.85, R(0.15, 0.3), R(0.12, 0.24), C_FIRE);
  }
  // wake and tyre marks from the rear wheels
  const hard = drift > 0.15 || (inp.brake > 0 && p.vf > 15) || p.wheelspin > 0;
  for (let w = 0; w < 2; w++) {
    const side = w ? 1 : -1;
    _w.set(side * 0.97, 0.05, -1.4).applyQuaternion(q).add(pos);
    fx.foam.add(w, _w, rx, rz, 0.5 + drift * 0.4, wet ? smooth(6, 30, speed) * 0.85 : 0);
    _w.y -= 0.005;
    fx.rubber.add(w, _w, rx, rz, 0.19, !wet && hard ? 0.35 + drift * 0.6 : 0);
  }
}

export function emitRivalFx(dt: number, rivals: Rival[], camPos: THREE.Vector3, density: number) {
  for (const r of rivals) {
    if (r.v < 12) continue;
    const dx = r.x - camPos.x, dz = r.z - camPos.z;
    if (dx * dx + dz * dz > 120 * 120) continue;
    const i = idx(Math.round((r.s % TRACK_LEN) / DS));
    const wet = floodAt(i) > 0.5;
    if (Math.random() > dt * (wet ? 90 : 14) * density) continue;
    const s = Math.sin(r.h), c = Math.cos(r.h), side = Math.random() < 0.5 ? -1 : 1;
    _e.set(r.x - s * 2.2 - c * side * 0.9, r.y + 0.3, r.z - c * 2.2 + s * side * 0.9);
    const vx = TR[i].hx * r.v, vz = TR[i].hz * r.v;
    fx.spray.emit(_e, vx * 0.82 - c * side * R(0.5, 3), R(1, wet ? 4.5 : 2), vz * 0.82 + s * side * R(0.5, 3), R(0.35, 0.8), R(0.3, 0.6), wet ? C_SPRAY : C_SMOKE);
  }
}

export function impactSparks(point: THREE.Vector3, strength: number, vx: number, vz: number, color?: THREE.Color) {
  const n = Math.min(40, 6 + strength * 2);
  for (let i = 0; i < n; i++) {
    fx.sparks.emit(point, vx * 0.5 + R(-6, 6), R(1, 8), vz * 0.5 + R(-6, 6), R(0.2, 0.6), R(0.07, 0.16), color || C_SPARK);
    if (i % 3 === 0) fx.spray.emit(point, vx * 0.3 + R(-4, 4), R(0.5, 4), vz * 0.3 + R(-4, 4), R(0.4, 0.8), R(0.3, 0.6), C_SPRAY);
  }
}

export function scrapeSpark(point: THREE.Vector3, dt: number, vx: number, vz: number) {
  if (Math.random() < dt * 45) fx.sparks.emit(point, vx * 0.6 + R(-3, 3), R(1, 5), vz * 0.6 + R(-3, 3), R(0.2, 0.45), R(0.06, 0.12), C_SPARK);
}
