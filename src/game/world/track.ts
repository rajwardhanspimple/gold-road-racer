// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const HW = 9.0; // half road width
const CONTROL = [
  [0, 0.55, 130], [0, 0.55, 10], [0, 0.55, -130], [10, 0.55, -255], [62, 0.55, -352], [155, 1.6, -396],
  [258, 7.4, -368], [328, 13.6, -288], [338, 15.5, -180], [296, 15.5, -76], [300, 15.5, 40], [354, 14.6, 142],
  [318, 14.4, 252], [214, 13.4, 298], [122, 9.0, 258], [62, 3.2, 262], [14, 0.8, 222],
].map((p) => V3(p[0], p[1], p[2]));

const curve = new THREE.CatmullRomCurve3(CONTROL, true, 'centripetal');
curve.arcLengthDivisions = 6000;
const TRACK_LEN = curve.getLength();
const N = Math.round(TRACK_LEN / 1.0);
const DS = TRACK_LEN / N;
let SAMPLES = curve.getSpacedPoints(N).slice(0, N);
{ // rotate so index 0 sits at the start line (near the origin)
  let best = 0, bd = 1e9;
  SAMPLES.forEach((p, i) => { const d = p.x * p.x + p.z * p.z; if (d < bd) { bd = d; best = i; } });
  SAMPLES = SAMPLES.slice(best).concat(SAMPLES.slice(0, best));
}
const TR = SAMPLES.map((p, i) => {
  const a = SAMPLES[(i - 1 + N) % N], b = SAMPLES[(i + 1) % N];
  const t = b.clone().sub(a).normalize();
  const h = Math.hypot(t.x, t.z);
  return { p, t, hx: t.x / h, hz: t.z / h, rx: -t.z / h, rz: t.x / h, k: 0, curv: 0, s: i * DS, ang: Math.atan2(t.x, t.z) };
});
{ // banking from smoothed curvature, only on the elevated expressway
  const curv = TR.map((o, i) => wrapAngle(TR[(i + 1) % N].ang - TR[(i - 1 + N) % N].ang) / (2 * DS));
  const W = 22;
  TR.forEach((o, i) => {
    let s = 0;
    for (let j = -W; j <= W; j++) s += curv[(i + j + N) % N];
    s /= 2 * W + 1;
    // right hand turns have negative curvature; the outer (left) edge is raised
    o.curv = s;
    o.k = clamp(s * 13, -0.15, 0.15) * smooth(1.2, 9, o.p.y);
  });
}
const idx = (i) => ((i % N) + N) % N;
const idxAt = (s) => idx(Math.round(s / DS));

/* world position of the road surface at sample i, lateral offset d (positive = right) */
function surf(i, d, lift = 0, out = V3()) {
  const o = TR[idx(i)];
  return out.set(o.p.x + o.rx * d, o.p.y + o.k * d + lift, o.p.z + o.rz * d);
}

/* project a world position back onto the track */
function locate(x, z, hint, out) {
  let best = hint, bd = 1e18;
  const scan = hint < 0 ? N : 40;
  for (let j = hint < 0 ? 0 : -scan; j <= scan; j++) {
    const i = hint < 0 ? idx(j) : idx(hint + j);
    const o = TR[i], dx = x - o.p.x, dz = z - o.p.z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  const o = TR[best], dx = x - o.p.x, dz = z - o.p.z;
  const along = clamp((dx * o.hx + dz * o.hz) / DS, -1, 1);
  const nb = TR[idx(best + (along >= 0 ? 1 : -1))], f = Math.abs(along);
  out.i = best;
  out.s = (best * DS + along * DS + TRACK_LEN) % TRACK_LEN;
  out.d = dx * o.rx + dz * o.rz;
  out.k = lerp(o.k, nb.k, f);
  out.y = lerp(o.p.y, nb.p.y, f) + out.k * out.d;
  return out;
}
const trackMinDist = (x, z, maxY = 1e9) => {
  let m = 1e18;
  for (let i = 0; i < N; i += 4) {
    const o = TR[i];
    if (o.p.y > maxY) continue;
    const d = (x - o.p.x) ** 2 + (z - o.p.z) ** 2;
    if (d < m) m = d;
  }
  return Math.sqrt(m);
};

/* sweep a cross-section [[d, dy], ...] along the samples i0..i0+count */
function sweep(profile, i0, count, { vLen = 8, uFromD = false, step = 2, taper = 0 } = {}) {
  const pos = [], uv = [], ind = [];
  const rows = Math.ceil(count / step);
  const tmp = V3();
  let ulen = 0;
  for (let k = 0; k < profile.length - 1; k++) {
    const [d0, y0] = profile[k], [d1, y1] = profile[k + 1];
    const len = Math.hypot(d1 - d0, y1 - y0);
    const base = pos.length / 3;
    const u0 = uFromD ? (d0 + HW) / (2 * HW) : ulen / 4;
    const u1 = uFromD ? (d1 + HW) / (2 * HW) : (ulen + len) / 4;
    ulen += len;
    for (let r = 0; r <= rows; r++) {
      const off = Math.min(r * step, count), i = i0 + off, v = (i0 + off) * DS / vLen;
      const fade = taper ? smooth(0, taper, Math.min(off, count - off)) : 1;
      surf(i, d0, y0 * fade, tmp); pos.push(tmp.x, tmp.y, tmp.z); uv.push(u0, v);
      surf(i, d1, y1 * fade, tmp); pos.push(tmp.x, tmp.y, tmp.z); uv.push(u1, v);
      if (r < rows) {
        const a = base + r * 2, b = a + 1, c = a + 2, d = a + 3;
        ind.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ind);
  g.computeVertexNormals();
  return g;
}
function addMesh(geo, mat, { cast = false, receive = false, parent = scene as THREE.Object3D, layer = 0 } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = receive;
  if (layer) m.layers.set(layer);
  m.matrixAutoUpdate = false; m.updateMatrix();
  parent.add(m);
  return m;
}
function boxAt(w, h, d, x, y, z, ry = 0, rz = 0, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/* which stretches are flooded / get the tall blossom wall */
const sNorm = (s) => (s > TRACK_LEN / 2 ? s - TRACK_LEN : s); // signed distance from the start line
const floodAt = (i) => 1 - smooth(0.75, 1.7, TR[idx(i)].p.y);
function leftWallAt(i) {
  const s = TR[idx(i)].s, sn = sNorm(s);
  return (sn > -190 && sn < 175) || (s > TRACK_LEN * 0.245 && s < TRACK_LEN * 0.31) || (s > TRACK_LEN * 0.66 && s < TRACK_LEN * 0.72);
}
const WALL_RUNS = [];
{
  let run = null;
  const start = idxAt(TRACK_LEN / 2);
  for (let j = 0; j < N; j++) {
    const i = idx(start + j);
    if (leftWallAt(i)) { if (!run) run = { i0: start + j, count: 0 }; run.count++; }
    else if (run) { WALL_RUNS.push(run); run = null; }
  }
  if (run) WALL_RUNS.push(run);
}

function buildTrack() {
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughnessMap: roadRough, roughness: 0.9, metalness: 0.04, envMapIntensity: 1.0 });
  const concMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.85, color: 0xe8e6de });
  const darkConc = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.95, color: 0x8b8a84, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa4ab, metalness: 0.85, roughness: 0.35 });
  const chunk = Math.ceil(N / 12);
  for (let c = 0; c < N; c += chunk) {
    const n = Math.min(chunk, N - c);
    addMesh(sweep([[-HW, 0], [-HW / 2, 0], [0, 0], [HW / 2, 0], [HW, 0]], c, n, { vLen: 24, uFromD: true, step: 1 }), roadMat, { receive: true });
    addMesh(sweep([[HW + 0.45, -0.6], [HW - 1.6, -1.5], [-HW + 1.6, -1.5], [-HW - 0.45, -0.6]], c, n), darkConc);
    addMesh(sweep([[HW, -0.05], [HW, 0.85], [HW + 0.45, 0.85], [HW + 0.45, -0.6]], c, n), concMat, { receive: true, cast: true });
    addMesh(sweep([[-HW - 0.45, -0.6], [-HW - 0.45, 0.85], [-HW, 0.85], [-HW, -0.05]], c, n), concMat, { receive: true, cast: true });
  }
  // tall white retaining wall that carries the blossom hedge
  for (const run of WALL_RUNS) addMesh(sweep([[-HW - 0.7, 0.8], [-HW - 0.55, 1.75], [-HW - 0.02, 1.75], [-HW + 0.02, 0]], run.i0, run.count, { taper: 12 }), concMat, { receive: true });

  // steel guard rails + posts
  const posts = [];
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i < N; i += 3) {
      const tall = side < 0 && leftWallAt(i);
      pts.push(surf(i, side * (HW + 0.2), tall ? 2.15 : 1.32));
    }
    const rc = new THREE.CatmullRomCurve3(pts, true);
    const tg = new THREE.TubeGeometry(rc, pts.length, 0.075, 5, true);
    addMesh(tg, metal, { cast: false });
    for (let i = 0; i < N; i += 4) {
      const tall = side < 0 && leftWallAt(i);
      const p = surf(i, side * (HW + 0.2), tall ? 1.9 : 1.07);
      posts.push(boxAt(0.08, 0.52, 0.08, p.x, p.y, p.z));
    }
  }
  addMesh(mergeGeometries(posts), metal);

  // pillars + capitals under the expressway
  const pil = [];
  for (let i = 0; i < N; i += 26) {
    const o = TR[i];
    if (o.p.y < 2.6) continue;
    const ry = Math.atan2(o.hx, o.hz), top = o.p.y - 1.4, h = top + 4;
    for (const d of [-4.6, 4.6]) {
      const g = new THREE.CylinderGeometry(1.05, 1.25, h, 10);
      g.translate(o.p.x + o.rx * d, top - h / 2, o.p.z + o.rz * d);
      pil.push(g);
    }
    pil.push(boxAt(15, 1.1, 2.6, o.p.x, top - 0.35, o.p.z, ry, 0));
  }
  addMesh(mergeGeometries(pil), concMat, { cast: true });
  // causeway footings for the low flooded street
  const foot = [];
  for (let i = 0; i < N; i += 14) {
    const o = TR[i];
    if (o.p.y >= 2.6) continue;
    foot.push(boxAt(HW * 1.8, o.p.y + 3, 3, o.p.x, (o.p.y - 3) / 2 - 1.3, o.p.z, Math.atan2(o.hx, o.hz)));
  }
  addMesh(mergeGeometries(foot), darkConc);

  // lane arrows and worn stripes
  const arrowTex = canvasTex(64, 256, (g) => {
    g.fillStyle = 'rgba(236,236,228,.92)';
    g.fillRect(26, 70, 12, 180);
    g.beginPath(); g.moveTo(32, 6); g.lineTo(56, 86); g.lineTo(8, 86); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-out';
    speckle(g, 64, 256, 300, ['#000'], 1, 3, 0.7);
  }, { repeat: false });
  const arrowMat = new THREE.MeshStandardMaterial({ map: arrowTex, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const arrows = [];
  for (let s = 55; s < TRACK_LEN - 20; s += 118) {
    const i = idxAt(s), o = TR[i], d = (Math.floor(s / 118) % 2 ? 1 : -1) * 4.9;
    const g = new THREE.PlaneGeometry(1.05, 4.2);
    g.rotateX(-Math.PI / 2); g.rotateY(Math.atan2(-o.t.x, -o.t.z));
    const P = g.attributes.position;
    for (let v = 0; v < P.count; v++) { // drape exactly on the surface
      const tmp = locate(o.p.x + o.rx * d + P.getX(v), o.p.z + o.rz * d + P.getZ(v), i, {});
      P.setXYZ(v, o.p.x + o.rx * d + P.getX(v), tmp.y + 0.025, o.p.z + o.rz * d + P.getZ(v));
    }
    arrows.push(g);
  }
  addMesh(mergeGeometries(arrows), arrowMat, { receive: true });
  return { concMat, darkConc, metal, roadMat };
}

export { HW, CONTROL, curve, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS, buildTrack };
