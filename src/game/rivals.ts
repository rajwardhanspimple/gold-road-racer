/** AI opponents: racing-line followers in track space, drawn with instanced copies of the hero car. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TR, N, DS, TRACK_LEN, idx, surf } from './world/track';
import { clamp, lerp, damp, wrapAngle, scene } from './world/ctx';
import { buildCar } from './world/car';
import type { Difficulty } from './store';

export interface Rival {
  name: string; color: number; css: string;
  s: number; d: number; v: number; progress: number; lane: number; skill: number; reaction: number;
  stun: number; wobble: number; boostT: number; boostCd: number; yaw: number; dd: number;
  ps: number; pd: number; spin: number;
  finished: boolean; finishTime: number | null; lapStart: number; best: number | null; lapsDone: number;
  x: number; z: number; y: number; h: number;
  wasAhead: boolean;
}

const ROSTER: [string, number, string][] = [
  ['MEI LIN', 0xc00d18, '#ff3b46'], ['KOVA', 0xe0a400, '#ffc420'], ['RIOS', 0x04906e, '#19c99c'],
  ['ARASHI', 0xd8dde2, '#e8edf2'], ['VEGA', 0x6a14b8, '#a758ff'], ['OKAFOR', 0xe0500a, '#ff7a2a'], ['SATO', 0x15181d, '#8d96a5'],
];

const TUNE: Record<Difficulty, { vmax: number; grip: number; accel: number; rubber: number; boost: boolean }> = {
  rookie: { vmax: 57, grip: 31, accel: 27, rubber: 0.11, boost: false },
  pro: { vmax: 63, grip: 44, accel: 31, rubber: 0.085, boost: true },
  ace: { vmax: 70, grip: 60, accel: 33, rubber: 0.06, boost: true },
};

/* racing line and speed profile, computed once per difficulty */
const LINE = new Float32Array(N);
for (let i = 0; i < N; i++) {
  let s = 0;
  for (let j = -6; j <= 30; j += 4) s += TR[idx(i + j)].curv;
  LINE[i] = clamp((-s / 10) * 430, -4.6, 4.6);
}
export function speedProfile(grip: number, vmax: number, brake = 30) {
  const v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = Math.min(vmax, Math.sqrt(grip / Math.max(1e-4, Math.abs(TR[i].curv))));
  for (let k = N * 2; k >= 0; k--) { const i = k % N; v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % N] ** 2 + 2 * brake * DS)); }
  return v;
}

export class RivalField {
  list: Rival[] = [];
  private profile = speedProfile(44, 63);
  private tune = TUNE.pro;
  private bodies: THREE.InstancedMesh[] = [];
  private wheels: THREE.InstancedMesh[] = [];
  private flames!: THREE.InstancedMesh;
  private blobs!: THREE.InstancedMesh;

  constructor() { this.buildMeshes(); }

  private buildMeshes() {
    const template = buildCar(0xffffff, 56); // lighter hull for the seven rivals
    scene.remove(template.root);
    const n = ROSTER.length;
    const collect = (root: THREE.Object3D, skip: (o: THREE.Object3D) => boolean) => {
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || skip(m)) return;
        let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.deleteAttribute('uv');
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const groups = Array.isArray(m.material) ? g.groups : [{ start: 0, count: g.getAttribute('position').count, materialIndex: 0 }];
        for (const gr of groups) {
          const part = new THREE.BufferGeometry();
          for (const name of ['position', 'normal']) {
            const a = g.getAttribute(name) as THREE.BufferAttribute;
            part.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(gr.start * 3, (gr.start + gr.count) * 3), 3));
          }
          const mat = mats[gr.materialIndex ?? 0];
          if (!byMat.has(mat)) byMat.set(mat, []);
          byMat.get(mat)!.push(part);
        }
      });
      return byMat;
    };
    const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, cast = true) => {
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.frustumCulled = false; im.castShadow = cast;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
      return im;
    };
    const col = new THREE.Color();
    for (const [mat, list] of collect(template.body, (o) => template.flames.includes(o as THREE.Mesh))) {
      const merged = mergeGeometries(list);
      const im = instanced(merged, mat, n);
      if (mat === template.paintMat) ROSTER.forEach((r, i) => im.setColorAt(i, col.setHex(r[1])));
      this.bodies.push(im);
    }
    // one rear-left wheel is the template for all 28 wheels
    const w = template.wheels[2];
    w.steer.position.set(0, 0, 0);
    for (const [mat, list] of collect(w.steer, () => false)) this.wheels.push(instanced(mergeGeometries(list), mat, n * 4, false));
    this.flames = instanced(
      mergeGeometries([-0.11, 0.11].map((x) => new THREE.ConeGeometry(0.09, 1.1, 8, 1, true).rotateX(-Math.PI / 2).translate(x, 0.56, -3.0))),
      (template.flames[0] as THREE.Mesh).material as THREE.Material, n, false);
    this.flames.layers.set(1);
    this.blobs = instanced(template.blob.geometry, template.blob.material, n, false);
    this.blobs.renderOrder = 2;
    this.setVisible(false);
  }

  setVisible(v: boolean) {
    for (const m of [...this.bodies, ...this.wheels, this.flames, this.blobs]) m.visible = v;
  }

  reset(difficulty: Difficulty, slots: { s: number; d: number }[], startLine: number) {
    this.tune = TUNE[difficulty];
    this.profile = speedProfile(this.tune.grip, 100);
    this.list = slots.map((g, i) => {
      const [name, color, css] = ROSTER[i];
      let progress = g.s - startLine;
      if (progress > TRACK_LEN / 2) progress -= TRACK_LEN;
      return {
        name, color, css, s: (g.s + TRACK_LEN) % TRACK_LEN, d: g.d, v: 0, progress, lane: ((i * 37) % 7 - 3) * 0.55,
        skill: 1 - i * 0.012 + (i === 0 ? 0.008 : 0), reaction: 0.05 + ((i * 13) % 7) * 0.05, stun: 0, wobble: 0, boostT: 0, boostCd: 4 + i * 1.7,
        yaw: 0, dd: 0, ps: g.s, pd: g.d, spin: 0, finished: false, finishTime: null, lapStart: 0, best: null, lapsDone: 0,
        x: 0, y: 0, z: 0, h: 0, wasAhead: progress > 0,
      };
    });
    this.list.forEach((r) => { r.ps = r.s; this.worldPos(r); });
    this.setVisible(this.list.length > 0);
  }

  clear() { this.list = []; this.setVisible(false); }

  private worldPos(r: Rival) {
    const f = r.s / DS, i = Math.floor(f), t = f - i;
    const a = TR[idx(i)], b = TR[idx(i + 1)];
    r.x = lerp(a.p.x, b.p.x, t) + a.rx * r.d;
    r.z = lerp(a.p.z, b.p.z, t) + a.rz * r.d;
    r.y = lerp(a.p.y, b.p.y, t) + a.k * r.d;
    r.h = a.ang + wrapAngle(b.ang - a.ang) * t;
  }

  /** @param others the player's position in the same track space, so rivals steer around it */
  step(dt: number, time: number, player: { s: number; d: number; v: number; progress: number }, laps: number) {
    const T = this.tune;
    for (const r of this.list) {
      r.ps = r.s; r.pd = r.d;
      if (time < r.reaction) continue;
      const i = idx(Math.round(r.s / DS));
      r.stun = Math.max(0, r.stun - dt);
      r.wobble = Math.max(0, r.wobble - dt);
      r.boostT = Math.max(0, r.boostT - dt);
      r.boostCd -= dt;
      const gap = player.progress - r.progress; // positive: player is ahead
      const rubber = 1 + clamp(gap * 0.0007, -T.rubber * 0.8, T.rubber);
      let target = Math.min(this.profile[i] * (0.97 + 0.03 * r.skill), T.vmax * r.skill) * rubber;
      if (T.boost && r.boostCd <= 0 && Math.abs(TR[idx(i + 40)].curv) < 0.003) { r.boostT = 1.6; r.boostCd = 9 + Math.random() * 8; }
      if (r.boostT > 0) target *= 1.14;
      if (r.finished) target = 30;
      if (r.stun > 0) target *= 0.55;

      // choose a lane: racing line plus personal offset, then steer around anything slower just ahead
      let want = clamp(LINE[idx(i + 20)] + r.lane, -6, 6);
      let blockedV = Infinity;
      const avoid = (os: number, od: number, ov: number) => {
        let ds = os - r.s;
        if (ds > TRACK_LEN / 2) ds -= TRACK_LEN;
        if (ds < -TRACK_LEN / 2) ds += TRACK_LEN;
        if (ds > -3 && ds < 8 + Math.max(0, r.v - ov) * 0.7 && Math.abs(od - want) < 2.8) {
          let side = r.d >= od ? 1 : -1;
          if (Math.abs(od + side * 3.1) > 6.4) side = -side;
          want = od + side * 3.1;
          if (ds > 0 && ds < 7 && Math.abs(od - r.d) < 2.1) blockedV = Math.min(blockedV, ov + ds * 0.6);
        }
      };
      for (const o of this.list) if (o !== r) avoid(o.s, o.d, o.v);
      avoid(player.s, player.d, player.v);
      target = Math.min(target, blockedV);
      const rate = 3.5 + r.v * 0.07;
      const step = clamp((want - r.d) * 2.2, -rate, rate) * dt;
      r.d = clamp(r.d + step, -6.6, 6.6);
      r.dd = damp(r.dd, step / dt, 8, dt);

      if (r.v < target) r.v = Math.min(target, r.v + (T.accel + (r.boostT > 0 ? 14 : 0)) * Math.max(0.12, 1 - (r.v / (T.vmax * 1.3)) ** 2) * dt);
      else r.v = Math.max(target, r.v - 34 * dt);

      const adv = r.v * dt;
      r.s = (r.s + adv) % TRACK_LEN;
      const before = r.progress;
      r.progress += adv;
      const lapsNow = Math.floor(r.progress / TRACK_LEN);
      if (before < r.progress && lapsNow > r.lapsDone && lapsNow >= 1) {
        const lapT = time - r.lapStart;
        r.best = r.best === null ? lapT : Math.min(r.best, lapT);
        r.lapStart = time; r.lapsDone = lapsNow;
        if (lapsNow >= laps && !r.finished) { r.finished = true; r.finishTime = time; }
      }
    }
    // rivals never occupy the same space
    for (let a = 0; a < this.list.length; a++) for (let b = a + 1; b < this.list.length; b++) {
      const A = this.list[a], B = this.list[b];
      let ds = B.s - A.s;
      if (ds > TRACK_LEN / 2) ds -= TRACK_LEN;
      if (ds < -TRACK_LEN / 2) ds += TRACK_LEN;
      const dd = B.d - A.d;
      if (Math.abs(ds) < 4.7 && Math.abs(dd) < 2.3) {
        const push = (2.3 - Math.abs(dd)) * 0.5 * Math.min(1, dt * 12) * (dd >= 0 ? 1 : -1);
        A.d = clamp(A.d - push, -6.6, 6.6); B.d = clamp(B.d + push, -6.6, 6.6);
        const rear = ds > 0 ? A : B, front = ds > 0 ? B : A;
        if (Math.abs(dd) < 1.7 && rear.v > front.v) rear.v = damp(rear.v, front.v * 0.97, 9, dt);
      }
    }
    for (const r of this.list) this.worldPos(r);
  }

  private m = new THREE.Matrix4();
  private root = new THREE.Matrix4();
  private tmp = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private v = new THREE.Vector3();
  private f = new THREE.Vector3();
  private u = new THREE.Vector3();
  private l = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  /** write instance matrices, interpolating between the last two physics steps */
  draw(dt: number, alpha: number, time: number) {
    if (!this.list.length) return;
    this.list.forEach((r, n) => {
      let ds = r.s - r.ps;
      if (ds < -TRACK_LEN / 2) ds += TRACK_LEN;
      const s = r.ps + ds * alpha, d = lerp(r.pd, r.d, alpha);
      const i = Math.floor(s / DS), t = s / DS - i;
      surf(i, d, 0, this.a); surf(i + 1, d, 0, this.b);
      const o = TR[idx(i)];
      this.v.lerpVectors(this.a, this.b, t);
      const drift = clamp(-TR[idx(i + 6)].curv * r.v * 0.2, -0.22, 0.22);
      const wob = r.wobble > 0 ? Math.sin(time * 22) * r.wobble * 0.3 : 0;
      r.yaw = damp(r.yaw, clamp(-Math.atan2(r.dd, Math.max(r.v, 8)), -0.3, 0.3) - drift + wob, 8, dt);
      const h = o.ang + wrapAngle(TR[idx(i + 1)].ang - o.ang) * t + r.yaw;
      this.u.set(o.rx, o.k, o.rz).cross(this.f.set(o.t.x, o.t.y, o.t.z)).normalize();
      this.f.set(Math.sin(h), 0, Math.cos(h));
      this.f.addScaledVector(this.u, -this.f.dot(this.u)).normalize();
      this.l.crossVectors(this.u, this.f);
      this.root.makeBasis(this.l, this.u, this.f).setPosition(this.v);
      for (const body of this.bodies) body.setMatrixAt(n, this.root);
      this.blobs.setMatrixAt(n, this.m.copy(this.root).multiply(this.tmp.makeTranslation(0, 0.05, 0)));
      this.flames.setMatrixAt(n, r.boostT > 0 ? this.root : this.zero);
      r.spin = (r.spin + (r.v / 0.38) * dt) % (Math.PI * 2);
      const steer = clamp(TR[idx(i + 10)].curv * r.v * -0.35 + r.yaw * 0.6, -0.45, 0.45);
      for (let w = 0; w < 4; w++) {
        const front = w < 2, side = w % 2 ? -1 : 1;
        this.e.set(0, (front ? -steer : 0) + (side < 0 ? Math.PI : 0), 0);
        this.tmp.compose(this.a.set(side * (front ? 0.93 : 0.97), 0.38, front ? 1.45 : -1.4), this.q.setFromEuler(this.e), this.one);
        this.tmp.multiply(this.m.makeRotationX(r.spin * side));
        if (front) this.tmp.scale(this.sc.set(0.77, 1, 1));
        this.m.multiplyMatrices(this.root, this.tmp);
        for (const mesh of this.wheels) mesh.setMatrixAt(n * 4 + w, this.m);
      }
    });
    for (const m of [...this.bodies, ...this.wheels, this.flames, this.blobs]) m.instanceMatrix.needsUpdate = true;
  }
}
