// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { HW, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS } from './track';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
function clumpGeo(cards, radius, size, shape = null) {
  const pos = [], nor = [], uv = [], ind = [];
  const v = V3(), n = V3(), a = V3(), b = V3(), c = V3();
  for (let i = 0; i < cards; i++) {
    if (shape) shape(c, i, cards);
    else { do c.set(R(-1, 1), R(-1, 1), R(-1, 1)); while (c.lengthSq() > 1); c.multiplyScalar(radius); }
    n.set(R(-1, 1), R(-0.2, 1), R(-1, 1)).normalize();
    a.set(R(-1, 1), R(-1, 1), R(-1, 1)).cross(n).normalize();
    b.crossVectors(n, a);
    const s = size * R(0.7, 1.2) * 0.5, base = pos.length / 3;
    const soft = v.copy(c).normalize().multiplyScalar(0.8).add(V3(0, 0.75, 0)).normalize().clone();
    for (const [sa, sb, u, w] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      pos.push(c.x + a.x * s * sa + b.x * s * sb, c.y + a.y * s * sa + b.y * s * sb, c.z + a.z * s * sa + b.z * s * sb);
      nor.push(soft.x, soft.y, soft.z); uv.push(u, w);
    }
    ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ind);
  return g;
}
function foliageMat(tex, glow = 0.22, sway = 0.05) {
  const m = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x*0.37 + instanceMatrix[3].z*0.53;
        transformed.x += sin(uTime*1.7 + ph + position.y*2.0)*${sway.toFixed(3)};
        transformed.z += cos(uTime*1.3 + ph + position.x*2.0)*${sway.toFixed(3)};
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'fol' + sway;
  return m;
}
const bougMat = foliageMat(bougTex, 0.36);
const leafMat = foliageMat(greenTex, 0.16);
const goldMat = foliageMat(goldTex, 0.24, 0.04);

/* spatially chunked instancing so off screen parts are culled */
function scatter(items, geo, mat, { cast = false, receive = false, layer = 0, cell = 110 } = {}) {
  const map = new Map();
  for (const it of items) {
    const key = Math.floor(it.x / cell) + ':' + Math.floor(it.z / cell);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(it);
  }
  const d = new THREE.Object3D(), col = new THREE.Color(), out = [];
  for (const list of map.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      d.position.set(it.x, it.y, it.z);
      d.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      d.scale.set(it.sx || it.s || 1, it.sy || it.s || 1, it.sz || it.s || 1);
      d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      im.setColorAt(i, col.set(it.c === undefined ? 0xffffff : it.c));
    });
    im.castShadow = cast; im.receiveShadow = receive;
    if (layer) im.layers.set(layer);
    im.computeBoundingSphere();
    im.matrixAutoUpdate = false;
    scene.add(im); out.push(im);
  }
  return out;
}
const PINKS = [0xffffff, 0xffffff, 0xffd6f0, 0xe9b0d8, 0xff9ec8, 0xd9c0ff];
const GREENS = [0xffffff, 0xd8f0c0, 0xbfe0b0, 0xfff6c0, 0xa8c8a0];
const GOLDS = [0xffffff, 0xfff0b0, 0xffe08a, 0xffd070, 0xf6ffc0];

function buildRoadside() {
  const boug = [], green = [], ground = [];
  const at = (arr, i, d, lift, s, c, extra = {}) => {
    const p = surf(i, d, lift);
    arr.push({ x: p.x + R(-0.3, 0.3), y: p.y, z: p.z + R(-0.3, 0.3), s, c, ry: R(0, 6.28), ...extra });
  };
  // tall wall: green mound with cascades of blossom
  const hedgeMat = new THREE.MeshLambertMaterial({ map: hedgeTex, emissive: 0xffffff, emissiveMap: hedgeTex, emissiveIntensity: 0.14, side: THREE.DoubleSide });
  for (const run of WALL_RUNS) {
    addMesh(sweep([[-HW - 3.4, 0], [-HW - 2.3, 4.6], [-HW - 1.25, 5.3], [-HW - 0.75, 3.6], [-HW - 0.45, 1.6]], run.i0, run.count, { vLen: 6, taper: 26 }), hedgeMat);
    for (let j = 0; j < run.count; j++) {
      const i = run.i0 + j;
      const fade = smooth(0, 26, Math.min(j, run.count - j));
      const wave = 0.5 + 0.5 * Math.sin(j * 0.11) * Math.sin(j * 0.047 + 2);
      for (let k = 0; k < 6; k++) {
        const h = lerp(R(0.9, 1.6), R(1.9, 3.6 + 2.6 * wave), fade);
        at(boug, i, -HW - R(0.3, 1.45) - h * 0.15, h, R(0.55, 1.05), pick(PINKS));
      }
      at(green, i, -HW - R(1.1, 2.4), R(3, 6) * fade + 0.5, R(0.8, 1.35), pick(GREENS));
      if (j % 3 === 0) at(green, i, -HW - R(0.55, 0.9), R(1.9, 3.2), R(0.55, 0.9), pick(GREENS));
      // hanging tendrils spilling over the retaining wall
      if (Math.sin(j * 0.23) + Math.sin(j * 0.077) > 0.65) {
        at(boug, i, -HW - 0.35, R(1.25, 1.95), R(0.45, 0.7), pick(PINKS));
        if (rnd() < 0.5) at(boug, i, -HW - 0.02, R(0.8, 1.4), R(0.28, 0.48), pick(PINKS));
      }
    }
  }
  // flower planters along every other edge
  for (let i = 0; i < N; i++) {
    for (const side of [-1, 1]) {
      if (side < 0 && leftWallAt(i)) continue;
      const elevated = TR[i].p.y > 2.5;
      at(boug, i, side * (HW + R(0.3, 0.95)), R(0.65, 1.15), R(0.55, 0.88), pick(PINKS));
      if (i % 2 === 0) at(boug, i, side * (HW + R(0.5, 1.0)), R(0.0, 0.55), R(0.55, 0.85), pick(PINKS));
      if (i % 3 === 0) at(green, i, side * (HW + R(0.7, 1.2)), R(0.2, 0.8), R(0.6, 0.95), pick(GREENS));
      if (!elevated && i % 5 === 0) at(green, i, side * (HW + R(2.4, 6)), R(-0.3, 0.6), R(1.2, 2.2), pick(GREENS));
    }
    // petal drifts on the asphalt edges
    for (let k = 0; k < 4; k++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const d = side * (HW - 0.15 - Math.pow(rnd(), 2.4) * 3.2);
      const p = surf(i, d, 0.055);
      const o = TR[i];
      ground.push({ x: p.x + R(-0.5, 0.5), y: p.y, z: p.z + R(-0.5, 0.5), ry: R(0, 6.28), s: R(0.6, 1.5), c: pick([0xff2f9f, 0xe0127e, 0xff6ac0, 0xc80f6e]), rz: Math.atan(o.k) * -o.hz, rx: Math.atan(o.k) * -o.hx });
    }
  }
  const clump = clumpGeo(15, 0.74, 0.72);
  scatter(boug, clump, bougMat, { cast: true, layer: 1, cell: 80 });
  scatter(green, clumpGeo(12, 0.8, 0.85), leafMat, { cell: 90 });
  const petal = new THREE.CircleGeometry(0.11, 5).rotateX(-Math.PI / 2).scale(1.35, 1, 0.8);
  scatter(ground, petal, new THREE.MeshLambertMaterial({ emissive: 0x3a0420, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), { layer: 1, cell: 80 });
}

/* ============================ trees + islands ============================ */
function treeGeo(kind) {
  const trunkH = kind === 'gold' ? 11 : 6;
  const trunk = new THREE.CylinderGeometry(0.12, 0.42, trunkH, 7).translate(0, trunkH / 2, 0);
  let leaves;
  if (kind === 'gold') {
    leaves = clumpGeo(230, 1, 1.35, (c, i, n) => {
      const h = Math.pow(rnd(), 0.95);
      const tier = 0.72 + 0.28 * Math.abs(Math.sin(h * 19));
      const r = ((1 - h) * 3.7 + 0.25) * tier * Math.sqrt(R(0.2, 1)), a = R(0, 6.28);
      c.set(Math.cos(a) * r, 2.4 + h * 11.6, Math.sin(a) * r);
    });
  } else {
    leaves = clumpGeo(120, 1, 1.6, (c) => {
      do c.set(R(-1, 1), R(-1, 1), R(-1, 1)); while (c.lengthSq() > 1);
      c.set(c.x * 3.6, 6.8 + c.y * 2.7, c.z * 3.6);
    });
  }
  return mergeGeometries([trunk, leaves], true);
}
const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5b4532 });
function buildTrees() {
  const gold = [], green = [], islands = [], under = [];
  const addIsland = (x, z, r) => {
    const g = new THREE.CylinderGeometry(r, r * 1.08, 1.6, 18).translate(x, -0.45, z);
    islands.push(g);
    for (let k = 0; k < 22; k++) { const a = R(0, 6.28), rr = r * R(0.82, 1.05), ix = x + Math.cos(a) * rr, iz = z + Math.sin(a) * rr; if (trackMinDist(ix, iz, 3) > HW + 3) under.push({ x: ix, y: R(0, 0.7), z: iz, s: R(1.1, 2.4), c: pick([...GREENS, 0xffc070]) }); }
  };
  const plant = (cx, cz, rad, count, goldRatio, s0, s1) => {
    let placed = 0;
    for (let tries = 0; tries < count * 5 && placed < count; tries++) {
      const a = R(0, 6.28), r = Math.sqrt(rnd()) * rad, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const s = R(s0, s1);
      const d = trackMinDist(x, z);
      if (d < HW + 4.5 * s + 0.5) continue;
      (rnd() < goldRatio ? gold : green).push({ x, y: 0.15, z, s, ry: R(0, 6.28), c: 0xffffff });
      if (placed % 3 === 0 && trackMinDist(x, z, 3) > HW + 13) addIsland(x, z, R(6, 10));
      if (trackMinDist(x, z, 3) > HW + 5) for (let k = 0; k < 2; k++) under.push({ x: x + R(-5, 5), y: R(0.2, 1.1), z: z + R(-5, 5), s: R(1.4, 3), c: pick([...GREENS, 0xffc070, 0xff9060]) });
      placed++;
    }
  };
  // golden avenue to the right of the start straight
  plant(34, -55, 20, 26, 0.95, 0.65, 1.0);
  plant(45, -150, 28, 22, 0.8, 0.8, 1.15);
  plant(42, 70, 26, 24, 0.85, 0.75, 1.1);
  plant(95, 0, 36, 24, 0.6, 0.8, 1.2);
  // golden park inside the expressway loop
  plant(248, -200, 58, 55, 0.82, 0.9, 1.35);
  plant(240, -40, 52, 55, 0.78, 0.9, 1.3);
  plant(248, 90, 58, 55, 0.85, 0.9, 1.35);
  plant(210, 200, 55, 50, 0.75, 0.85, 1.25);
  plant(110, 190, 45, 35, 0.55, 0.8, 1.2);
  plant(380, -210, 42, 26, 0.6, 0.9, 1.3);
  plant(385, 40, 40, 26, 0.7, 0.9, 1.3);
  plant(260, 345, 40, 22, 0.55, 0.9, 1.2);
  plant(200, -450, 45, 22, 0.55, 0.9, 1.3);
  plant(-52, -290, 30, 14, 0.4, 0.9, 1.2);
  // tall ginkgos brushing past the expressway, crowns just above the deck
  for (const [a, b, side] of [[0.345, 0.47, 1], [0.49, 0.55, -1], [0.70, 0.80, 1], [0.60, 0.66, -1]]) {
    for (let s = TRACK_LEN * a; s < TRACK_LEN * b; s += 9) {
      const p = surf(idxAt(s), side * (HW + R(8, 17)));
      const sc = clamp((p.y + R(1, 7)) / 14, 0.9, 1.65);
      if (trackMinDist(p.x, p.z) < HW + 4.5 * sc) continue;
      gold.push({ x: p.x, y: 0.15, z: p.z, s: sc, ry: R(0, 6.28), c: 0xffffff });
      if (rnd() < 0.4 && trackMinDist(p.x, p.z, 3) > HW + 11) addIsland(p.x, p.z, R(5, 8));
    }
  }
  // greenery crowding behind the blossom wall
  for (let z = -170; z < 150; z += 9) green.push({ x: -HW - R(9, 15), y: 0.1, z: z + R(-3, 3), s: R(0.8, 1.25), ry: R(0, 6.28) });
  // overgrown far shore
  for (let i = 0; i < 620; i++) {
    const a = R(0, 6.28), r = R(640, 830);
    const x = 150 + Math.cos(a) * r, z = -60 + Math.sin(a) * r;
    under.push({ x, y: R(0, 4), z, sx: R(9, 18), sy: R(5, 10), sz: R(9, 18), c: pick([0x9cc0a0, 0xc0d8a0, 0xe0c070, 0x88a890]) });
  }
  const gg = treeGeo('gold'), gr = treeGeo('green');
  scatter(gold.map((t) => ({ ...t, c: pick(GOLDS) })), gg, [trunkMat, goldMat], { cast: true, cell: 130 });
  scatter(green.map((t) => ({ ...t, c: pick(GREENS) })), gr, [trunkMat, leafMat], { cast: true, cell: 130 });
  scatter(under, clumpGeo(26, 1.1, 0.9), leafMat, { cell: 260 });
  addMesh(mergeGeometries(islands), new THREE.MeshLambertMaterial({ color: 0x4f7230 }), { receive: true });

  // leaning trees that throw dappled shade across the road
  const canopy = [], trunks = [];
  for (const [s, side] of [[38, 1], [52, 1], [125, 1], [TRACK_LEN - 75, 1], [TRACK_LEN * 0.4, -1], [TRACK_LEN * 0.56, 1], [TRACK_LEN * 0.82, -1]]) {
    const i = idxAt(s);
    const pts = [surf(i, side * (HW + 1.7), -1), surf(i, side * (HW + 1.3), 4), surf(i, side * (HW - 0.3), 7.6), surf(i, side * (HW - 2.6), 9)];
    trunks.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.17, 6));
    for (let k = 0; k < 24; k++) {
      const p = surf(i + Math.round(R(-4, 4)), side * (HW - R(-1, 4.6)), R(8, 10.4));
      canopy.push({ x: p.x, y: p.y, z: p.z, s: R(0.9, 1.5), c: pick(GREENS), ry: R(0, 6.28) });
    }
  }
  addMesh(mergeGeometries(trunks), trunkMat, { cast: true });
  scatter(canopy, clumpGeo(16, 0.9, 0.62), leafMat, { cast: true, cell: 90 });
}

export { clumpGeo, foliageMat, bougMat, leafMat, goldMat, scatter, PINKS, GREENS, GOLDS, buildRoadside, treeGeo, trunkMat, buildTrees };
