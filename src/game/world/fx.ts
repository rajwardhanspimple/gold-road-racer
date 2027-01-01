// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { HW, TRACK_LEN, TR, idxAt, surf } from './track';
const _dummy = new THREE.Object3D();
class Particles {
  constructor(max, { tex, gravity = 0, drag = 0, additive = false, grow = 0, opacity = 1, fadeNear = [1.5, 6] } = {}) {
    this.max = max; this.head = 0; this.dirtyFrom = -1; this.dirtyCount = 0;
    const g = new THREE.BufferGeometry();
    const mk = (n) => { const a = new THREE.BufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.pos = mk(3); this.vel = mk(3); this.par = mk(4); this.col = mk(3);
    for (let i = 0; i < max; i++) this.par.array[i * 4] = -1e4;
    g.setAttribute('position', this.pos); g.setAttribute('aVel', this.vel); g.setAttribute('aPar', this.par); g.setAttribute('aCol', this.col);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { time: timeU, tex: { value: tex }, scale: { value: 500 }, gravity: { value: gravity }, drag: { value: drag }, grow: { value: grow }, opacity: { value: opacity }, fadeNear: { value: new THREE.Vector2(...fadeNear) } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute vec3 aVel; attribute vec4 aPar; attribute vec3 aCol;
        uniform float time, scale, gravity, drag, grow; uniform vec2 fadeNear;
        varying float vA; varying vec3 vC; varying float vR;
        void main(){
          float t = time - aPar.x;
          if(t < 0.0 || t > aPar.y){ gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; vA = 0.0; return; }
          float u = t / aPar.y;
          float k = max(drag, 0.001);
          vec3 p = position + aVel * (1.0 - exp(-k*t)) / k;
          p.y = position.y + aVel.y * t - 0.5 * gravity * t * t;
          p.y = max(p.y, position.y - 0.6);
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          float size = aPar.z * (1.0 + grow * sqrt(u));
          gl_PointSize = min(size * scale / max(-mv.z, 0.1), 420.0);
          vA = smoothstep(0.0, 0.08, u) * (1.0 - u) * smoothstep(fadeNear.x, fadeNear.y, -mv.z);
          vC = aCol; vR = aPar.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D tex; uniform float opacity; varying float vA; varying vec3 vC; varying float vR;
        void main(){
          vec2 c = gl_PointCoord - 0.5; float s = sin(vR), co = cos(vR);
          c = mat2(co,-s,s,co)*c + 0.5;
          float a = texture2D(tex, c).a * vA * opacity;
          if(a < 0.004) discard;
          gl_FragColor = vec4(vC, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.layers.set(1);
    this.points.renderOrder = 3;
    scene.add(this.points);
  }
  emit(p, vx, vy, vz, life, size, color) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.pos.array.set([p.x, p.y, p.z], i * 3);
    this.vel.array.set([vx, vy, vz], i * 3);
    this.par.array.set([timeU.value, life, size, Math.random() * 6.28], i * 4);
    this.col.array.set([color.r, color.g, color.b], i * 3);
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyCount++;
  }
  flush() {
    if (this.dirtyFrom < 0) return;
    for (const a of [this.pos, this.vel, this.par, this.col]) {
      a.clearUpdateRanges();
      const n = a.itemSize;
      if (this.dirtyCount >= this.max || this.dirtyFrom + this.dirtyCount > this.max) {
        a.addUpdateRange(0, this.max * n);
      } else a.addUpdateRange(this.dirtyFrom * n, this.dirtyCount * n);
      a.needsUpdate = true;
    }
    this.dirtyFrom = -1; this.dirtyCount = 0;
  }
  clear() {
    for (let i = 0; i < this.max; i++) this.par.array[i * 4] = -1e4;
    this.dirtyFrom = 0; this.dirtyCount = this.max;
  }
}

const fx: any = {};
const C_SPRAY = new THREE.Color(1.05, 1.1, 1.14);
const C_MIST = new THREE.Color(0.72, 0.8, 0.84);
const C_SMOKE = new THREE.Color(0.72, 0.73, 0.76);
const C_DROP = new THREE.Color(1.3, 1.45, 1.55);
const C_SPARK = new THREE.Color(8, 3.4, 0.7);

/* ---- tyre trails: foam wake on water, rubber on dry road ---- */
class Trail {
  constructor(max, color, opacity, streak = 0) {
    this.max = max; this.head = 0; this.last = [null, null];
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.al = new THREE.BufferAttribute(new Float32Array(max * 4), 1).setUsage(THREE.DynamicDrawUsage);
    const uvs = new Float32Array(max * 4);
    for (let i = 0; i < max; i++) uvs.set([0, 1, 0, 1], i * 4);
    g.setAttribute('position', this.pos); g.setAttribute('aA', this.al); g.setAttribute('aU', new THREE.BufferAttribute(uvs, 1));
    const ind = [];
    for (let i = 0; i < max; i++) { const b = i * 4; ind.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    g.setIndex(ind);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color(color) }, op: { value: opacity }, streak: { value: streak } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      vertexShader: `attribute float aA, aU; varying float vA, vU; varying vec3 vW; void main(){ vA=aA; vU=aU; vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 col; uniform float op, streak; varying float vA, vU; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float edge = pow(sin(clamp(vU,0.0,1.0)*3.14159), 1.3);
        float foam = mix(1.0, smoothstep(0.3, 0.75, n(vW.xz*4.0)*0.65 + n(vW.xz*11.0)*0.35), streak);
        gl_FragColor=vec4(col, vA*op*edge*foam);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.layers.set(1); this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }
  add(w, p, rx, rz, width, alpha) {
    if (alpha <= 0.02) { this.last[w] = null; return; }
    const L = this.last[w];
    const cur = [p.x - rx * width, p.y, p.z - rz * width, p.x + rx * width, p.y, p.z + rz * width, alpha];
    if (!L) { this.last[w] = cur; return; }
    const dist = Math.hypot(p.x - (L[0] + L[3]) / 2, p.z - (L[2] + L[5]) / 2);
    if (dist < 0.6) return;
    if (dist < 6) {
      const i = this.head; this.head = (this.head + 1) % this.max;
      this.pos.array.set([L[0], L[1], L[2], L[3], L[4], L[5], cur[0], cur[1], cur[2], cur[3], cur[4], cur[5]], i * 12);
      this.al.array.set([L[6], L[6], alpha, alpha], i * 4);
      this.pos.needsUpdate = true; this.al.needsUpdate = true;
      // fade the oldest segments ahead of the write head
      for (let k = 1; k < 60; k++) { const j = ((i + k) % this.max) * 4; for (let v = 0; v < 4; v++) this.al.array[j + v] *= 0.93; }
    }
    this.last[w] = cur;
  }
  clear() { this.al.array.fill(0); this.al.needsUpdate = true; this.last = [null, null]; }
}

/* ---- tumbling splinters from smashed stalls, crates and cones ---- */
const shards = { n: 280, head: 0, list: [], mesh: null };
function buildShards() {
  shards.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.04, 0.075), new THREE.MeshStandardMaterial({ roughness: 0.7 }), shards.n);
  const c = new THREE.Color(0xffffff);
  for (let i = 0; i < shards.n; i++) {
    shards.list.push({ p: V3(), v: V3(), r: V3(), w: V3(), life: 0, floor: 0, s: 1 });
    shards.mesh.setColorAt(i, c);
  }
  shards.mesh.frustumCulled = false; shards.mesh.layers.set(1);
  scene.add(shards.mesh);
  clearShards();
}
function emitShard(p, vx, vy, vz, color, floor) {
  const i = shards.head; shards.head = (i + 1) % shards.n;
  const q = shards.list[i];
  q.p.copy(p); q.v.set(vx, vy, vz); q.floor = floor; q.life = 2.4 + Math.random(); q.s = 0.5 + Math.random() * 1.1;
  q.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
  q.w.set(Math.random() * 16 - 8, Math.random() * 16 - 8, Math.random() * 16 - 8);
  shards.mesh.setColorAt(i, color);
  shards.mesh.instanceColor.needsUpdate = true;
}
function updateShards(dt) {
  let dirty = false;
  for (let i = 0; i < shards.n; i++) {
    const q = shards.list[i];
    if (q.life <= 0) continue;
    dirty = true;
    q.life -= dt;
    q.v.y -= 18 * dt;
    q.p.addScaledVector(q.v, dt);
    q.r.addScaledVector(q.w, dt);
    if (q.p.y < q.floor) { q.p.y = q.floor; q.v.y = Math.abs(q.v.y) * 0.3; q.v.x *= 0.7; q.v.z *= 0.7; q.w.multiplyScalar(0.6); }
    _dummy.position.copy(q.p);
    _dummy.rotation.set(q.r.x, q.r.y, q.r.z);
    _dummy.scale.setScalar(q.life > 0 ? q.s * Math.min(1, q.life * 2) : 0);
    _dummy.updateMatrix();
    shards.mesh.setMatrixAt(i, _dummy.matrix);
  }
  if (dirty) shards.mesh.instanceMatrix.needsUpdate = true;
}
function clearShards() {
  _dummy.scale.setScalar(0); _dummy.position.set(0, -50, 0); _dummy.updateMatrix();
  for (let i = 0; i < shards.n; i++) { shards.list[i].life = 0; shards.mesh.setMatrixAt(i, _dummy.matrix); }
  shards.mesh.instanceMatrix.needsUpdate = true;
}

/* ---- drifting petals around the camera ---- */
const petals = { n: 700, data: [], mesh: null };
function buildPetals() {
  const geo = new THREE.CircleGeometry(0.075, 5).scale(1.3, 0.85, 1);
  petals.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), petals.n);
  const c = new THREE.Color();
  for (let i = 0; i < petals.n; i++) {
    petals.data.push({ x: R(-30, 30), y: R(0, 11), z: R(-30, 30), vx: R(-0.5, 0.8), vy: R(-0.9, -0.3), vz: R(-0.4, 0.4), a: R(0, 6.28), sp: R(1, 5), kick: V3(), base: 0 });
    petals.mesh.setColorAt(i, c.set(pick([0xff2f9f, 0xe0127e, 0xff6ac0, 0xf01a8a, 0xff8ac8, 0xffc930])));
  }
  petals.mesh.frustumCulled = false; petals.mesh.layers.set(1);
  scene.add(petals.mesh);
}
function updatePetals(dt, center, carPos, carVel, speed) {
  const D = petals.data;
  for (let i = 0; i < petals.n; i++) {
    const p = D[i];
    p.x += (p.vx + p.kick.x) * dt; p.y += (p.vy + p.kick.y) * dt; p.z += (p.vz + p.kick.z) * dt;
    p.kick.multiplyScalar(Math.exp(-2.2 * dt));
    p.a += p.sp * dt;
    // wake of the car throws petals up
    const dx = p.x - carPos.x, dz = p.z - carPos.z;
    if (speed > 8 && dx * dx + dz * dz < 9 && Math.abs(p.y - carPos.y) < 1.5) {
      p.kick.set(carVel.x * 0.35 + R(-4, 4), R(2, 6), carVel.z * 0.35 + R(-4, 4));
    }
    // wrap into a box around the camera focus
    let moved = false;
    if (p.x - center.x > 32) { p.x -= 64; moved = true; } else if (p.x - center.x < -32) { p.x += 64; moved = true; }
    if (p.z - center.z > 32) { p.z -= 64; moved = true; } else if (p.z - center.z < -32) { p.z += 64; moved = true; }
    if (moved || p.y < center.y - 0.9 || p.y > center.y + 14) p.y = center.y + (moved ? R(0, 9) : R(6, 11));
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(p.a, p.a * 0.7, p.a * 0.4);
    _dummy.scale.setScalar(smooth(1.5, 7, _dummy.position.distanceTo(camera.position))); // never fill the lens
    _dummy.updateMatrix();
    petals.mesh.setMatrixAt(i, _dummy.matrix);
  }
  petals.mesh.instanceMatrix.needsUpdate = true;
}

/* ---- white birds that burst out of the blossom ---- */
const birds = { flocks: [], mesh: null, per: 16 };
function birdGeo() {
  const v = [
    // left wing, right wing, body
    0, 0, 0.18, 0.85, 0.02, -0.06, 0, 0, -0.16,
    0, 0, 0.18, 0, 0, -0.16, -0.85, 0.02, -0.06,
    0, 0.07, 0.38, 0.08, 0, -0.04, -0.08, 0, -0.04,
    0.08, 0, -0.04, 0, 0.02, -0.42, -0.08, 0, -0.04,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
function buildBirds() {
  const spots = [62, 165, 285, TRACK_LEN * 0.33, TRACK_LEN * 0.48, TRACK_LEN * 0.62, TRACK_LEN * 0.78, TRACK_LEN - 70];
  const geo = birdGeo();
  const count = spots.length * birds.per;
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) phase[i] = R(0, 6.28);
  geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(phase, 1));
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x777a80, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime; attribute float aPh;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += sin(uTime*13.0 + aPh) * abs(position.x) * 0.75;`);
  };
  birds.mesh = new THREE.InstancedMesh(geo, mat, count);
  birds.mesh.frustumCulled = false; birds.mesh.layers.set(1);
  scene.add(birds.mesh);
  spots.forEach((s, f) => {
    const flock = { s, i: idxAt(s), side: f % 2 ? 1 : -1, state: 0, t: 0, list: [] };
    for (let k = 0; k < birds.per; k++) flock.list.push({ p: V3(), v: V3() });
    resetFlock(flock);
    birds.flocks.push(flock);
  });
}
function resetFlock(f) {
  f.state = 0; f.t = 0;
  for (const b of f.list) {
    const p = surf(f.i + Math.round(R(-7, 7)), f.side * (HW + R(-0.6, 1.4)), R(1.2, 2.0));
    b.p.copy(p); b.v.set(0, 0, 0);
  }
}
function updateBirds(dt, carPos) {
  let n = 0;
  for (const f of birds.flocks) {
    const c = TR[f.i].p;
    const d2 = (carPos.x - c.x) ** 2 + (carPos.z - c.z) ** 2;
    if (f.state === 0 && d2 < 58 * 58 && Math.abs(carPos.y - c.y) < 8) {
      f.state = 1; f.t = 0;
      const o = TR[f.i];
      for (const b of f.list) b.v.set(o.rx * f.side * R(-7, 9) + o.hx * R(2, 13), R(4, 10), o.rz * f.side * R(-7, 9) + o.hz * R(2, 13));
    }
    if (f.state === 1) {
      f.t += dt;
      if (f.t > 9 && d2 > 120 * 120) resetFlock(f);
    }
    for (const b of f.list) {
      if (f.state === 1) {
        b.p.addScaledVector(b.v, dt);
        b.v.y = damp(b.v.y, 1.6, 0.7, dt);
      }
      _dummy.position.copy(b.p);
      _dummy.rotation.set(0, f.state === 1 ? Math.atan2(b.v.x, b.v.z) : n * 2.1, 0);
      _dummy.scale.setScalar(f.state === 1 ? (f.t > 9 ? Math.max(0, 1 - (f.t - 9) * 0.5) : 0.62) : 0.38);
      _dummy.updateMatrix();
      birds.mesh.setMatrixAt(n++, _dummy.matrix);
    }
  }
  birds.mesh.instanceMatrix.needsUpdate = true;
}
/* a few gulls always wheeling over the lake */
const gulls = { mesh: null, list: [] };
function buildGulls() {
  const g = birdGeo();
  const ph = new Float32Array(40);
  for (let i = 0; i < 40; i++) ph[i] = R(0, 6.28);
  g.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 1));
  gulls.mesh = new THREE.InstancedMesh(g, birds.mesh.material, 40);
  for (let i = 0; i < 40; i++) gulls.list.push({ cx: pick([20, 90, 330, -40]), cz: pick([-420, -250, 40, 300]), r: R(14, 55), y: R(16, 48), a: R(0, 6.28), w: R(0.12, 0.3) });
  gulls.mesh.frustumCulled = false; gulls.mesh.layers.set(1);
  scene.add(gulls.mesh);
}
function updateGulls(t) {
  for (let i = 0; i < 40; i++) {
    const q = gulls.list[i], a = q.a + t * q.w;
    _dummy.position.set(q.cx + Math.cos(a) * q.r, q.y + Math.sin(a * 2) * 2, q.cz + Math.sin(a) * q.r);
    _dummy.rotation.set(0, -a, 0.25);
    _dummy.scale.setScalar(1.3);
    _dummy.updateMatrix();
    gulls.mesh.setMatrixAt(i, _dummy.matrix);
  }
  gulls.mesh.instanceMatrix.needsUpdate = true;
}

function buildFx() {
  fx.spray = new Particles(7000, { tex: puffTex, gravity: 7.5, drag: 0.55, grow: 2.4, opacity: 0.8, fadeNear: [1.8, 6.5] });
  fx.mist = new Particles(2200, { tex: flatPuffTex, gravity: -0.12, drag: 1.8, grow: 3.2, opacity: 0.3, fadeNear: [6, 18] });
  fx.drops = new Particles(2600, { tex: dotTex, gravity: 13, drag: 0.25, opacity: 0.85, fadeNear: [1, 4] });
  fx.sparks = new Particles(600, { tex: dotTex, gravity: 14, drag: 1.2, additive: true, fadeNear: [0.5, 1] });
  fx.smoke = new Particles(500, { tex: flatPuffTex, gravity: -1.6, drag: 1.4, grow: 2.2, opacity: 1, fadeNear: [1.5, 4] });
  fx.debris = new Particles(900, { tex: dotTex, gravity: 14, drag: 0.8, fadeNear: [1, 3] });
  fx.foam = new Trail(700, 0xe6f4f4, 0.5, 1);
  fx.rubber = new Trail(700, 0x0a0b0e, 0.55);
  buildPetals(); buildBirds(); buildGulls(); buildShards();
  const glowTex = canvasTex(256, 256, (g) => {
    blot(g, 128, 128, 128, '255,236,200', 0.55); blot(g, 128, 128, 52, '255,246,225', 0.8);
  }, { repeat: false });
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.5 }));
  sunGlow.scale.setScalar(1500); sunGlow.layers.set(1);
  fx.sunGlow = sunGlow; scene.add(sunGlow);
}

export { Particles, fx, C_SPRAY, C_MIST, C_SMOKE, C_DROP, C_SPARK, Trail, shards, emitShard, updateShards, clearShards, petals, updatePetals, birds, resetFlock, updateBirds, updateGulls, buildFx };
