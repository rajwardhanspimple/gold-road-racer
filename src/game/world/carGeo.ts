// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
/* local space: +Z forward, +X left, y = 0 is the road */
//         z     halfW  floor  crest  centre
const HULL = [
  [-2.25, 1.02, 0.40, 0.87, 0.80],
  [-1.95, 1.13, 0.27, 0.95, 0.83],
  [-1.40, 1.18, 0.16, 1.02, 0.82],
  [-0.90, 1.11, 0.14, 0.93, 0.79],
  [-0.40, 0.98, 0.14, 0.75, 0.72],
  [0.30, 0.95, 0.14, 0.69, 0.69],
  [0.95, 1.04, 0.14, 0.81, 0.68],
  [1.45, 1.10, 0.14, 0.88, 0.59],
  [1.90, 1.03, 0.15, 0.73, 0.50],
  [2.20, 0.87, 0.17, 0.52, 0.42],
  [2.34, 0.56, 0.23, 0.36, 0.34],
];
function hullAt(z) {
  let i = 0;
  while (i < HULL.length - 2 && z > HULL[i + 1][0]) i++;
  const p0 = HULL[Math.max(0, i - 1)], p1 = HULL[i], p2 = HULL[i + 1], p3 = HULL[Math.min(HULL.length - 1, i + 2)];
  const t = clamp((z - p1[0]) / (p2[0] - p1[0]), 0, 1), t2 = t * t, t3 = t2 * t;
  const f = (k) => {
    const m1 = (p2[k] - p0[k]) / (p2[0] - p0[0]) * (p2[0] - p1[0]);
    const m2 = (p3[k] - p1[k]) / (p3[0] - p1[0]) * (p2[0] - p1[0]);
    return (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * m2;
  };
  return { w: f(1), yb: f(2), yf: f(3), yt: f(4) };
}
const HALF_PTS = 26;
function halfSection(z) {
  const { w, yb, yf, yt } = hullAt(z);
  const intake = smooth(-1.05, -0.75, z) * (1 - smooth(-0.15, 0.35, z)) * 0.19;
  const H = yf - yb;
  const ctrl = [
    [0, yb], [w * 0.8, yb], [w * 0.95, yb + 0.035], [w * 0.995 - intake * 0.7, yb + H * 0.3],
    [w * 0.965 - intake, yb + H * 0.6], [w * 1.0, yf - H * 0.14], [w * 0.9, yf], [w * 0.68, lerp(yf, yt, 0.55) + 0.005],
    [w * 0.42, yt - 0.015], [0, yt],
  ].map((p) => V3(p[0], p[1], 0));
  const pts = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.35).getPoints(HALF_PTS);
  pts.forEach((p, j) => {
    for (const wz of [1.45, -1.4]) {
      const dz = z - wz, r = 0.47;
      if (Math.abs(dz) < r && p.x > 0.66) {
        const arch = Math.min(0.38 + Math.sqrt(r * r - dz * dz), yf - 0.05) - (j < 6 ? 0.03 : 0); // wheel well sits under the fender
        if (p.y < arch) p.y = arch;
      }
    }
    p.z = z;
  });
  return pts;
}
function loftBody(slices = 130) {
  const zs = [];
  for (let i = 0; i <= slices; i++) zs.push(lerp(-2.25, 2.34, i / slices));
  const cols = HALF_PTS * 2 + 1;
  const pos = [], paintI = [], carbonI = [], darkI = [];
  for (const z of zs) {
    const h = halfSection(z);
    for (let c = 0; c < cols; c++) {
      const p = c <= HALF_PTS ? h[c] : h[2 * HALF_PTS - c];
      pos.push(c <= HALF_PTS ? p.x : -p.x, p.y, z);
    }
  }
  for (let r = 0; r < zs.length - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
    const col = c < HALF_PTS ? c : 2 * HALF_PTS - 1 - c;
    const z = (zs[r] + zs[r + 1]) / 2;
    const isIntake = z > -0.82 && z < -0.12 && col >= 6 && col <= 13;
    const archLiner = col < 6;
    (isIntake || archLiner ? carbonI : paintI).push(a, b, cc, b, d, cc);
  }
  const cap = (r, list, flip) => {
    const base = r * cols, z = zs[r], h = hullAt(z);
    const ci = pos.length / 3; pos.push(0, (h.yb + h.yt) / 2, z);
    for (let c = 0; c < cols - 1; c++) list.push(ci, base + c + (flip ? 1 : 0), base + c + (flip ? 0 : 1));
  };
  cap(0, darkI, true);
  cap(zs.length - 1, paintI, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(paintI.concat(carbonI, darkI));
  g.addGroup(0, paintI.length, 0);
  g.addGroup(paintI.length, carbonI.length, 1);
  g.addGroup(paintI.length + carbonI.length, darkI.length, 2);
  g.computeVertexNormals();
  return g;
}
//           z    halfW  top
const CABIN = [[-1.25, 0.20, 0.80], [-0.85, 0.42, 0.98], [-0.40, 0.56, 1.13], [0.05, 0.63, 1.17], [0.50, 0.63, 1.03], [0.90, 0.55, 0.82], [1.18, 0.42, 0.63]];
function cabinAt(z) {
  let i = 0;
  while (i < CABIN.length - 2 && z > CABIN[i + 1][0]) i++;
  const a = CABIN[i], b = CABIN[i + 1], t = clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
  return { w: lerp(a[1], b[1], t), top: lerp(a[2], b[2], t) };
}
function loftCabin() {
  const rows = 48, ring = 24, pos = [], ind = [];
  for (let r = 0; r <= rows; r++) {
    const z = lerp(-1.25, 1.18, r / rows), { w, top } = cabinAt(z), base = 0.6;
    for (let c = 0; c <= ring; c++) {
      const th = c / ring * Math.PI;
      const cx = Math.cos(th), sy = Math.sin(th);
      pos.push(Math.sign(cx) * Math.pow(Math.abs(cx), 0.72) * w, base + Math.pow(sy, 0.82) * (top - base), z);
    }
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < ring; c++) {
    const a = r * (ring + 1) + c, b = a + 1, cc = a + ring + 1, d = cc + 1;
    ind.push(a, b, cc, b, d, cc);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(ind);
  g.computeVertexNormals();
  return g;
}
const tube = (pts, r, seg = 24) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V3(p[0], p[1], p[2]))), seg, r, 6);
function rod(a, b, r) {
  const va = V3(...a), vb = V3(...b), len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r, r, len, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, vb.clone().sub(va).normalize()));
  g.translate((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2);
  return g;
}

export { hullAt, halfSection, loftBody, cabinAt, loftCabin, tube, rod };
