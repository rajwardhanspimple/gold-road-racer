/** Player handling model: the original arcade physics, extended with drift turbo, nitro, slipstream and damage. */
import * as THREE from 'three';
import { TR, HW, TRACK_LEN, locate, surf, idxAt } from './world/track';
import { clamp, lerp, smooth, damp, wrapAngle } from './world/ctx';
import type { Controls } from './input';

export const VMAX = 68;
export const VMAX_BOOST = 86;
export const TURBO_TIERS = [0.5, 1.25, 2.3];
export const TURBO_TIME = [0, 0.7, 1.2, 1.9];

export interface Player {
  x: number; y: number; z: number; h: number; vx: number; vz: number;
  px: number; pz: number; ph: number; py: number; // previous fixed step, for interpolation
  steer: number; yawRate: number; drifting: boolean; slip: number; charge: number;
  nitro: number; boosting: boolean; boostT: number; draft: number; drafting: boolean;
  vf: number; speed: number; accel: number; hint: number;
  loc: { i: number; s: number; d: number; y: number; k: number };
  health: number; sinceHit: number; wreckT: number; wheelspin: number; wallT: number; assist: boolean;
  progress: number;
}

export interface PhysicsEvents {
  wall(point: THREE.Vector3, vn: number): void;
  scrape(point: THREE.Vector3): void;
  turbo(tier: number): void;
  wreck(): void;
}

export function createPlayer(): Player {
  return {
    x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, px: 0, pz: 0, ph: 0, py: 0, steer: 0, yawRate: 0, drifting: false, slip: 0, charge: 0,
    nitro: 0.5, boosting: false, boostT: 0, draft: 0, drafting: false, vf: 0, speed: 0, accel: 0, hint: 0,
    loc: { i: 0, s: 0, d: 0, y: 0, k: 0 }, health: 100, sinceHit: 9, wreckT: 0, wheelspin: 0, wallT: 0, assist: true, progress: 0,
  };
}

export function placePlayer(p: Player, s: number, d: number) {
  const idxS = idxAt(s);
  const o = TR[idxS];
  const pos = surf(idxS, d);
  Object.assign(p, {
    x: pos.x, y: pos.y, z: pos.z, h: o.ang, vx: 0, vz: 0, px: pos.x, pz: pos.z, ph: o.ang, py: pos.y,
    steer: 0, yawRate: 0, drifting: false, slip: 0, charge: 0, boosting: false, boostT: 0, draft: 0, drafting: false,
    vf: 0, speed: 0, accel: 0, hint: idxS, wheelspin: 0, wallT: 0,
  });
  locate(pos.x, pos.z, idxS, p.loc);
}

export function damagePlayer(p: Player, amount: number, ev: PhysicsEvents) {
  if (p.wreckT > 0 || amount <= 0) return;
  p.health = Math.max(0, p.health - amount);
  p.sinceHit = 0;
  if (p.health <= 0) { p.wreckT = 1.8; p.drifting = false; p.charge = 0; p.boostT = 0; ev.wreck(); }
}

const _hit = new THREE.Vector3();

export function stepPlayer(p: Player, dt: number, inp: Controls, ev: PhysicsEvents) {
  p.px = p.x; p.pz = p.z; p.ph = p.h; p.py = p.loc.y;
  const wrecked = p.wreckT > 0;
  if (wrecked) {
    p.wreckT -= dt;
    p.h += dt * 7 * Math.max(0, p.wreckT / 1.8);
    if (p.wreckT <= 0) {
      p.health = 65;
      const o = TR[p.loc.i];
      p.h = o.ang; p.vx = o.hx * 14; p.vz = o.hz * 14; p.yawRate = 0;
    }
  }
  p.sinceHit += dt;
  if (p.sinceHit > 4 && !wrecked) p.health = Math.min(100, p.health + dt * 2.5);
  p.boostT = Math.max(0, p.boostT - dt);
  p.wheelspin = Math.max(0, p.wheelspin - dt);

  p.steer = damp(p.steer, wrecked ? 0 : inp.steer, inp.steer ? 8 : 12, dt);
  let fxh = Math.sin(p.h), fzh = Math.cos(p.h);
  const rxh = -fzh, rzh = fxh;
  let vf = p.vx * fxh + p.vz * fzh;
  let vl = p.vx * rxh + p.vz * rzh;
  const vf0 = vf;

  const throttle = wrecked ? 0 : inp.throttle, brake = wrecked ? 0 : inp.brake, hand = !wrecked && inp.hand;
  const manual = !wrecked && inp.boost && p.nitro > 0.01 && vf > 2;
  p.boosting = manual || (!wrecked && p.boostT > 0);
  const dmg = lerp(0.86, 1, smooth(0, 55, p.health));
  const vmax = (p.boosting ? VMAX_BOOST : VMAX) * dmg + (p.drafting ? 6 : 0);
  const head = Math.max(0, 1 - Math.pow(Math.max(vf, 0) / vmax, 2));
  let a = 0;
  if (throttle) a += vf < -0.5 ? 40 : (24 + 8 * (1 - smooth(8, 35, vf))) * head * throttle * (p.wheelspin > 0 ? 0.55 : 1);
  if (manual) { a += 24 * head; p.nitro = Math.max(0, p.nitro - dt * 0.28); }
  else p.nitro = Math.min(1, p.nitro + dt * (p.drifting && Math.abs(p.slip) > 0.15 ? 0.13 : p.drafting ? 0.11 : 0.015));
  if (p.boostT > 0) a += 30 * head;
  if (p.drafting) a += 8 * head;
  if (brake) { if (vf > 0.8) a -= 46 * brake; else if (vf > -16 && !throttle) a -= 13 * brake; }
  a -= vf * 0.035;
  if (!throttle && !brake && !p.boosting) a -= Math.sign(vf) * Math.min(Math.abs(vf) * 4, 6);
  if (vf > vmax) a -= 14;
  if (hand) a -= Math.sign(vf) * Math.min(Math.abs(vf), 3);
  if (wrecked) a -= Math.sign(vf) * Math.min(Math.abs(vf) * 3, 30);
  vf += a * dt;

  // drift: hold the drift button while steering to slide, release for a turbo sized by how long you held it
  if (!p.drifting && hand && vf > 15 && Math.abs(inp.steer) > 0.25) { p.drifting = true; p.charge = 0; }
  if (p.drifting) {
    if (Math.abs(p.slip) > 0.1) p.charge += dt * (0.55 + Math.min(Math.abs(p.slip), 0.7));
    if (vf < 11) { p.drifting = false; p.charge = 0; }
    else if (!hand) {
      const tier = TURBO_TIERS.filter((t) => p.charge >= t).length;
      if (tier) { p.boostT = Math.max(p.boostT, TURBO_TIME[tier]); ev.turbo(tier); }
      p.drifting = false; p.charge = 0;
    }
  }
  const sliding = Math.abs(p.slip) > 0.1;
  const grip = p.drifting ? 1.5 : hand ? 4 : wrecked ? 2 : sliding ? 5.5 : 10;
  const dvl = vl * (1 - Math.exp(-grip * dt));
  vl -= dvl;
  if (vf > 3) vf += Math.abs(dvl) * (p.drifting ? 0.6 : 0.35) * Math.min(1, vf / Math.max(1, Math.hypot(vf, vl)));
  p.vx = fxh * vf + rxh * vl;
  p.vz = fzh * vf + rzh * vl;
  p.slip = Math.hypot(vf, vl) > 4 ? Math.atan2(vl, Math.max(Math.abs(vf), 0.5)) : 0;

  const spd = Math.abs(vf);
  const maxYaw = lerp(1.95, 0.86, smooth(14, 72, spd));
  let yaw = -p.steer * maxYaw * smooth(0.3, 11, spd) * (vf >= 0 ? 1 : -1);
  if (p.drifting) yaw = yaw * 1.45 - p.slip * 0.75;
  if (!wrecked) {
    p.yawRate = damp(p.yawRate, yaw, 9, dt);
    p.h += p.yawRate * dt;
    if (Math.abs(p.slip) > 0.7 && vf > 5) p.h -= Math.sign(p.slip) * (Math.abs(p.slip) - 0.7) * Math.min(1, dt * 14);
  }

  // gentle steering assist when the wheel is centred
  const o = TR[p.loc.i];
  let trackAng = o.ang;
  if (Math.cos(wrapAngle(p.h - trackAng)) < 0) trackAng += Math.PI;
  if (p.assist && !inp.steer && !p.drifting && !wrecked && spd > 4 && vf > 0 && Math.abs(wrapAngle(trackAng - p.h)) < 0.7) {
    const centre = clamp(p.loc.d * 0.006, -0.05, 0.05) * (Math.cos(wrapAngle(p.h - o.ang)) > 0 ? 1 : -1);
    p.h += wrapAngle(trackAng + centre - p.h) * Math.min(1, dt * 1.5);
  }

  // drift guard (part of steering assist): as a slide nears the barrier, ease the nose and momentum back along the road
  if (p.assist && p.drifting && vf > 0) {
    const side = Math.sign(p.loc.d), out = (p.vx * o.rx + p.vz * o.rz) * side;
    // the closer to the rail, the less outward speed is allowed, reaching zero just short of contact
    const room = Math.max(0, HW - 2.3 - Math.abs(p.loc.d)) * 2.6;
    if (out > room) {
      const cut = (out - room) * Math.min(1, dt * 12);
      p.vx -= o.rx * side * cut; p.vz -= o.rz * side * cut;
      p.h += wrapAngle(trackAng - p.h) * Math.min(1, dt * 4);
    }
  }

  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const prevS = p.loc.s;
  locate(p.x, p.z, p.hint, p.loc);
  p.hint = p.loc.i;

  // guard rails: the car's rotated footprint can never cross them
  const q = TR[p.loc.i];
  const rel = p.h - q.ang;
  const ext = Math.abs(Math.cos(rel)) * 1.15 + Math.abs(Math.sin(rel)) * 2.34;
  const limit = HW - ext - 0.04;
  if (Math.abs(p.loc.d) > limit) {
    const side = Math.sign(p.loc.d);
    const push = p.loc.d - side * limit;
    p.x -= q.rx * push; p.z -= q.rz * push;
    const vn = (p.vx * q.rx + p.vz * q.rz) * side;
    if (vn > 0) {
      p.vx -= q.rx * side * vn * 1.25; p.vz -= q.rz * side * vn * 1.25;
      const loss = 1 - clamp(vn * 0.012, 0, 0.45);
      p.vx *= loss; p.vz *= loss;
      let ta = q.ang;
      if (Math.cos(wrapAngle(p.h - ta)) < 0) ta += Math.PI;
      p.h += wrapAngle(ta - p.h) * clamp(0.05 + vn * 0.025, 0, 0.6);
      p.yawRate *= 0.4;
      if (vn > 2.5) {
        surf(p.loc.i, side * (HW - 0.05), 0.6, _hit);
        ev.wall(_hit, vn);
        if (vn > 7) damagePlayer(p, (vn - 7) * 1.3, ev);
      }
    }
    // grinding along the rail costs real speed, so wall-riding through corners never pays
    p.wallT = Math.min(0.5, p.wallT + dt);
    const keep = Math.exp(-0.75 * dt);
    p.vx *= keep; p.vz *= keep;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > 18) { const k = (sp - 9 * dt) / sp; p.vx *= k; p.vz *= k; }
    if (sp > 10) { surf(p.loc.i, side * (HW - 0.05), 0.45, _hit); ev.scrape(_hit); }
    locate(p.x, p.z, p.hint, p.loc);
  } else p.wallT = Math.max(0, p.wallT - dt * 3);

  let ds = p.loc.s - prevS;
  if (ds > TRACK_LEN / 2) ds -= TRACK_LEN;
  if (ds < -TRACK_LEN / 2) ds += TRACK_LEN;
  p.progress += ds;

  fxh = Math.sin(p.h); fzh = Math.cos(p.h);
  p.vf = p.vx * fxh + p.vz * fzh;
  p.speed = Math.hypot(p.vx, p.vz);
  p.accel = damp(p.accel, clamp((p.vf - vf0) / dt, -60, 60), 8, dt);
  p.y = p.loc.y;
}
