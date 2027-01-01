// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { HW, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS } from './track';
import { clumpGeo, foliageMat, bougMat, leafMat, goldMat, scatter, PINKS, GREENS, GOLDS, trunkMat } from './flora';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const cityMats: any[] = [];
function facadeTex(kind) {
  return canvasTex(512, 512, (g, w, h) => {
    if (kind === 0 || kind === 1) { // weathered concrete grid
      g.fillStyle = kind === 0 ? '#a9a79e' : '#938f86'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        g.fillStyle = pick(['#1c262d', '#263540', '#111a20', '#3c4f5c', '#202b30', '#6f8798']);
        g.fillRect(x * 64 + 10, y * 64 + 14, kind ? 48 : 40, 36);
        g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x * 64 + 8, y * 64 + 50, kind ? 52 : 44, 4);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x * 64 + 29, y * 64 + 14, 3, 36);
      }
      g.fillStyle = 'rgba(60,56,48,.55)'; for (let y = 0; y < 8; y++) g.fillRect(0, y * 64, w, 5);
    } else if (kind === 2) { // open balcony floors
      g.fillStyle = '#20272a'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 16; x++) { g.fillStyle = pick(['#2d3a40', '#141b1e', '#45525a', '#1f2a24']); g.fillRect(x * 32 + 3, y * 64 + 4, 26, 44); }
        g.fillStyle = '#b6b2a6'; g.fillRect(0, y * 64 + 46, w, 18);
        g.fillStyle = '#8c887e'; for (let x = 0; x < w; x += 128) g.fillRect(x, y * 64, 14, 64);
        for (let i = 0; i < 60; i++) { g.fillStyle = pick(['#3f6a28', '#5b8a34', '#2c4c1d']); g.beginPath(); g.arc(R(0, w), y * 64 + 47 + R(-4, 7), R(3, 9), 0, 6.3); if (rnd() < 0.6) g.fill(); }
      }
    } else { // tired glass curtain wall
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#486a7e'); gr.addColorStop(0.5, '#2b4656'); gr.addColorStop(1, '#3b5a66');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) if (rnd() < 0.3) { g.fillStyle = pick(['rgba(10,16,20,.7)', 'rgba(150,190,210,.35)', 'rgba(90,100,90,.5)']); g.fillRect(x * 51.2, y * 64, 51, 64); }
      g.fillStyle = '#9aa4a8'; for (let y = 0; y < 8; y++) g.fillRect(0, y * 64, w, 6); for (let x = 0; x < 10; x++) g.fillRect(x * 51.2, 0, 3, h);
    }
    // streaks, grime and creeping vines
    for (let i = 0; i < 46; i++) {
      const x = R(0, w), y = R(0, h), len = R(50, 180);
      const gr = g.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, 'rgba(48,40,28,.38)'); gr.addColorStop(1, 'rgba(48,40,28,0)');
      g.fillStyle = gr; g.fillRect(x, y, R(3, 12), len);
    }
    for (let v = 0; v < 9; v++) {
      let x = R(20, w - 20), y = R(0, h);
      for (let i = 0; i < 90; i++) {
        x = clamp(x + R(-8, 8), 6, w - 6); y += R(-2, 6);
        for (let k = 0; k < 3; k++) { g.fillStyle = pick(['#38601f', '#4f7c2c', '#6a9438', '#284818']); g.beginPath(); g.arc(x + R(-13, 13), y + R(-8, 8), R(2, 5.5), 0, 6.3); g.fill(); }
      }
    }
  });
}
function towerBox(w, h, d, x, y, z, ry) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const widths = [d, d, w, w, w, w];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    if (f === 2 || f === 3) uv.setXY(i, uv.getX(i) * 0.02, uv.getY(i) * 0.02);
    else uv.setXY(i, uv.getX(i) * widths[f] / 26, uv.getY(i) * h / 28);
  }
  g.rotateY(ry); g.translate(x, y + h / 2, z);
  return g;
}
const buildingFootprints: any[] = [];
function buildCity(mats) {
  const facades = [0, 1, 2, 3].map((k) => new THREE.MeshStandardMaterial({ map: facadeTex(k), roughness: k === 3 ? 0.3 : 0.85, metalness: k === 3 ? 0.55 : 0.02, envMapIntensity: k === 3 ? 1.2 : 0.7 }));
  cityMats.push(...facades);
  const groups = [[], [], [], []], ledges = [], vines = [], roofs = [];
  const tower = (x, z, w, d, h, kind, ry = 0, ledge = true) => {
    buildingFootprints.push([x, z, Math.max(w, d)]);
    groups[kind].push(towerBox(w, h, d, x, -3, z, ry));
    let top = h - 3;
    if (rnd() < 0.55) { const h2 = R(6, 22); groups[kind].push(towerBox(w * 0.66, h2, d * 0.66, x, top, z, ry)); roofs.push([x, top + h2, z, w * 0.66]); top += h2; }
    roofs.push([x, h - 3, z, w]);
    if (ledge) for (let y = 7; y < h - 3; y += 14) ledges.push(boxAt(w + 1.4, 0.55, d + 1.4, x, y, z, ry));
    ledges.push(boxAt(w * 0.3, 2.5, d * 0.3, x + R(-2, 2), top + 1.2, z + R(-2, 2), ry), boxAt(0.3, R(6, 14), 0.3, x, top + 4, z));
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let patchN = 0; patchN < 7; patchN++) {
      const face = Math.floor(rnd() * 4), along = R(-0.45, 0.45), y0 = R(2, h - 8);
      for (let k = 0; k < 16; k++) {
        const u = along * (face < 2 ? w : d) + R(-2.6, 2.6);
        const lx = face === 0 ? u : face === 1 ? u : face === 2 ? w / 2 : -w / 2;
        const lz = face === 0 ? d / 2 : face === 1 ? -d / 2 : u;
        vines.push({ x: x + lx * c + lz * s, y: y0 + R(-4, 4) - k * 0.2, z: z - lx * s + lz * c, s: R(1, 2.1), c: pick(GREENS) });
      }
    }
  };
  // blocks looming behind the start wall
  tower(-44, 70, 18, 22, 46, 0, 0.1); tower(-40, -8, 17, 18, 66, 2, -0.05); tower(-52, -92, 20, 20, 52, 1, 0.12); tower(-46, -188, 16, 24, 74, 0, -0.1);
  tower(-95, -30, 24, 24, 96, 3, 0.3); tower(-100, -150, 22, 26, 84, 1, 0); tower(-80, 160, 26, 20, 70, 2, 0.4);
  // landmarks straight down the first straight
  tower(14, -545, 26, 26, 178, 2, 0.15); tower(-42, -440, 22, 22, 96, 0, -0.2); tower(-96, -360, 24, 20, 72, 1, 0.5);
  tower(118, -585, 24, 24, 112, 3, 0); tower(-150, -520, 30, 26, 130, 1, 0.2); tower(92, -215, 16, 18, 32, 2, 0.3);
  tower(188, -250, 16, 16, 40, 0, -0.3); tower(150, -40, 20, 18, 30, 2, 0.2); tower(92, 120, 18, 22, 44, 1, -0.4);
  tower(420, -300, 26, 26, 92, 0, 0.4); tower(430, 210, 24, 30, 76, 2, -0.2); tower(245, -525, 28, 24, 104, 1, 0.1);
  let placed = 0;
  for (let tries = 0; tries < 900 && placed < 64; tries++) {
    const x = R(-420, 640), z = R(-760, 620);
    if (x > -75 && x < 150 && z > -330 && z < 200) continue;
    if (x > 120 && x < 420 && z > -380 && z < 330) continue;
    const w = R(16, 30), d = R(16, 30);
    if (trackMinDist(x, z) < Math.max(w, d) + HW + 16) continue;
    if (buildingFootprints.some(([a, b, s]) => Math.hypot(a - x, b - z) < s + Math.max(w, d))) continue;
    tower(x, z, w, d, R(30, 125) * (rnd() < 0.15 ? 1.4 : 1), Math.floor(rnd() * 4), R(-0.5, 0.5), placed % 2 === 0);
    placed++;
  }
  groups.forEach((list, k) => addMesh(mergeGeometries(list), facades[k], { cast: true }));

  // far skyline, two hazy layers
  const far = [[], []];
  for (let i = 0; i < 260; i++) {
    const a = R(0, 6.28), r = R(760, 1350), x = 150 + Math.cos(a) * r, z = -60 + Math.sin(a) * r;
    const h = R(30, 150) * (rnd() < 0.1 ? 1.7 : 1), w = R(18, 40);
    far[i % 2].push(towerBox(w, h, R(18, 36), x, -3, z, R(0, 3)));
    if (rnd() < 0.5) far[i % 2].push(towerBox(w * 0.5, h * 0.2, w * 0.5, x, h - 3, z, 0));
  }
  far.forEach((list, k) => { const fm = new THREE.MeshLambertMaterial({ map: facades[k].map, color: k ? 0xc8d4dc : 0xaab4b8 }); cityMats.push(fm); addMesh(mergeGeometries(list), fm); });

  addMesh(mergeGeometries(ledges), mats.concMat, { cast: true });
  for (const [x, y, z, w] of roofs) for (let k = 0; k < 9; k++) vines.push({ x: x + R(-w, w) * 0.48, y: y + R(0, 1.2), z: z + R(-w, w) * 0.48, s: R(1.4, 3), c: pick(GREENS) });
  scatter(vines, clumpGeo(13, 1, 0.9), leafMat, { cell: 240 });
  buildCapsuleTowers(mats);
}
function buildCapsuleTowers(mats) {
  const capTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#c3c0b4'; g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 1500, ['#8f8c82', '#ddd9cc', '#a7a398'], 1, 4, 0.7);
    g.strokeStyle = '#6c6a62'; g.lineWidth = 12; g.strokeRect(6, 6, 244, 244);
    g.fillStyle = '#8b887e'; g.beginPath(); g.arc(128, 128, 84, 0, 6.3); g.fill();
    g.fillStyle = '#17222a'; g.beginPath(); g.arc(128, 128, 68, 0, 6.3); g.fill();
    g.fillStyle = 'rgba(140,190,220,.4)'; g.beginPath(); g.arc(108, 106, 30, 0, 6.3); g.fill();
    g.fillStyle = '#6c6a62'; g.fillRect(124, 60, 6, 136);
    for (let i = 0; i < 6; i++) blot(g, R(20, 236), R(20, 236), R(20, 46), '60,52,34', 0.35);
  });
  const items = [], cores = [], greenery = [];
  const capGeo = new THREE.BoxGeometry(3.5, 3.3, 2.2);
  const towerAt = (x, z, rows, cols, ry) => {
    const size = cols * 3.7, h = rows * 3.5;
    buildingFootprints.push([x, z, size]);
    cores.push(boxAt(size - 1, h + 3, size - 1, x, (h + 3) / 2 - 3, z, ry));
    const gap = [Math.floor(R(1, cols - 1)), Math.floor(rows * R(0.5, 0.8))];
    for (let f = 0; f < 4; f++) {
      const a = ry + f * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
        if ((f === 0 && Math.abs(k - gap[0]) < 2 && Math.abs(r - gap[1]) < 3 && rnd() < 0.8) || rnd() < 0.02) continue;
        const lx = (k - (cols - 1) / 2) * 3.6, lz = size / 2 - 0.4 + R(-0.15, 0.55);
        items.push({ x: x + lx * c + lz * s, y: 1.6 + r * 3.5, z: z - lx * s + lz * c, ry: a, s: 1, c: pick([0xffffff, 0xe4e0d4, 0xc8c8c0, 0xfff4e0]) });
      }
    }
    for (let k = 0; k < 40; k++) greenery.push({ x: x + R(-size, size) * 0.5, y: h + R(-0.5, 2), z: z + R(-size, size) * 0.5, s: R(1.5, 3), c: pick(GREENS) });
    for (let k = 0; k < 90; k++) {
      const a = ry + Math.floor(rnd() * 4) * Math.PI / 2;
      greenery.push({ x: x + Math.sin(a) * (size / 2 + 0.8) + Math.cos(a) * R(-size, size) * 0.5, y: Math.pow(rnd(), 2) * h * 0.5, z: z + Math.cos(a) * (size / 2 + 0.8) - Math.sin(a) * R(-size, size) * 0.5, s: R(0.8, 2), c: pick(GREENS) });
    }
  };
  towerAt(-64, -255, 27, 4, 0.5);
  towerAt(62, -500, 36, 5, 0.2);
  towerAt(150, -150, 20, 4, -0.3);
  towerAt(435, -60, 30, 5, 0.1);
  addMesh(mergeGeometries(cores), new THREE.MeshStandardMaterial({ color: 0x2a3034, roughness: 0.9 }), { cast: true });
  scatter(items, capGeo, new THREE.MeshStandardMaterial({ map: capTex, roughness: 0.8 }), { cell: 200 });
  scatter(greenery, clumpGeo(14, 1, 0.9), leafMat, { cell: 200 });
}

function buildMountains() {
  const layer = (radius, hMin, hMax, color, seed) => {
    const seg = 220, pos = [], col = [], ind = [];
    const top = new THREE.Color(color), base = FOG_COLOR.clone();
    const r2 = mulberry(seed);
    const ph = [r2() * 9, r2() * 9, r2() * 9];
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2;
      const nz = 0.5 + 0.28 * Math.sin(a * 5 + ph[0]) + 0.16 * Math.sin(a * 13 + ph[1]) + 0.07 * Math.sin(a * 37 + ph[2]);
      const h = lerp(hMin, hMax, clamp(nz, 0, 1));
      const x = 150 + Math.cos(a) * radius, z = -60 + Math.sin(a) * radius;
      pos.push(x, -20, z, x, h * 0.45, z, x, h, z);
      col.push(base.r, base.g, base.b, lerp(base.r, top.r, 0.8), lerp(base.g, top.g, 0.8), lerp(base.b, top.b, 0.8), top.r, top.g, top.b);
      if (i < seg) for (let k = 0; k < 2; k++) { const q = i * 3 + k; ind.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(ind);
    addMesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  };
  layer(2100, 120, 360, 0x6f919e, 5);
  layer(1600, 40, 215, 0x55796f, 11);
}

function buildStructures(mats) {
  const conc = [], rust = [], dark = [];
  // distant causeways crossing the lake
  const bridge = (x0, z0, x1, z1, y) => {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), ry = Math.atan2(dx, dz);
    conc.push(boxAt(10, 1.4, len, (x0 + x1) / 2, y, (z0 + z1) / 2, ry));
    for (const d of [-4.6, 4.6]) conc.push(boxAt(0.4, 1.1, len, (x0 + x1) / 2 + Math.cos(ry) * d, y + 1.1, (z0 + z1) / 2 - Math.sin(ry) * d, ry));
    for (let t = 15; t < len; t += 34) conc.push(boxAt(2.4, y + 3, 2.4, x0 + dx * t / len, (y - 3) / 2, z0 + dz * t / len, ry));
  };
  bridge(-500, -395, -60, -620, 9); bridge(-60, -620, 560, -650, 9);
  bridge(-240, 520, 520, 430, 12); bridge(520, 430, 620, -500, 14); bridge(-200, -300, -230, 400, 8);
  // overpasses above the circuit
  for (const [s, h] of [[172, 16], [TRACK_LEN * 0.47, 12], [TRACK_LEN * 0.77, 11.5]]) {
    const i = idxAt(s), o = TR[i], ry = Math.atan2(o.hx, o.hz), y = o.p.y + h;
    conc.push(boxAt(62, 1.8, 9, o.p.x, y, o.p.z, ry));
    for (const d of [-4.4, 4.4]) conc.push(boxAt(62, 1.2, 0.45, o.p.x + o.hx * d, y + 1.45, o.p.z + o.hz * d, ry));
    for (const d of [-(HW + 5.5), HW + 5.5, -29, 29]) conc.push(boxAt(2.4, y + 3, 3.2, o.p.x + o.rx * d, (y - 3) / 2 - 0.5, o.p.z + o.rz * d, ry));
  }
  // rusty lattice cranes standing in the flood
  const beam = (a, b, t) => {
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(t, t, len);
    const m = new THREE.Matrix4().lookAt(a, b, Math.abs(b.y - a.y) / len > 0.99 ? V3(1, 0, 0) : UP);
    g.applyMatrix4(m); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    rust.push(g);
  };
  const crane = (cx, cz, H, jib, heading) => {
    const w = (y) => lerp(7, 2.6, y / H);
    const corner = (k, y) => V3(cx + (k === 0 || k === 3 ? -1 : 1) * w(y), y, cz + (k < 2 ? -1 : 1) * w(y));
    for (let y = -3; y < H - 1; y += 7) for (let k = 0; k < 4; k++) {
      const y2 = Math.min(H, y + 7);
      beam(corner(k, y), corner(k, y2), 0.75); beam(corner(k, y), corner((k + 1) % 4, y2), 0.35); beam(corner(k, y2), corner((k + 1) % 4, y2), 0.4);
    }
    rust.push(boxAt(9, 5, 9, cx, H + 2.5, cz, heading), boxAt(5, 3.5, 5, cx, H + 6.5, cz, heading));
    const tip = V3(cx + Math.sin(heading) * jib, H + jib * 0.55, cz + Math.cos(heading) * jib);
    const base = V3(cx, H + 5, cz);
    for (const off of [-1.4, 1.4]) beam(base.clone().add(V3(Math.cos(heading) * off, 0, -Math.sin(heading) * off)), tip, 0.6);
    for (let t = 0.1; t < 1; t += 0.11) { const p = base.clone().lerp(tip, t); beam(p.clone().add(V3(0, -0.8, 0)), base.clone().lerp(tip, t + 0.08).add(V3(0, 0.8, 0)), 0.3); }
    const mast = V3(cx, H + 20, cz);
    beam(base, mast, 0.6); beam(mast, tip, 0.18); beam(mast, V3(cx - Math.sin(heading) * 9, H + 4, cz - Math.cos(heading) * 9), 0.3);
    beam(tip, V3(tip.x, tip.y - 22, tip.z), 0.14);
  };
  crane(52, -425, 38, 34, 0.9);
  crane(392, -105, 34, 28, -2.2);
  crane(-180, -200, 44, 36, 1.7);
  addMesh(mergeGeometries(conc), mats.concMat, { cast: true, receive: true });
  addMesh(mergeGeometries(rust), new THREE.MeshStandardMaterial({ color: 0x9a4a22, roughness: 0.75, metalness: 0.35 }), { cast: true });
}

export { cityMats, buildingFootprints, buildCity, buildMountains, buildStructures };
