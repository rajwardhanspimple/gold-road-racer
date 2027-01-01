// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { HW, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS } from './track';
import { clumpGeo, foliageMat, bougMat, leafMat, goldMat, scatter, PINKS, GREENS, GOLDS, trunkMat } from './flora';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { emitShard } from './fx';
const shafts: any[] = [];
const lanternMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
const _dummy = new THREE.Object3D();
function buildUndercroft(mats) {
  const s0 = 188, s1 = 300, i0 = idxAt(s0), count = idxAt(s1) - i0, len = count * DS;
  const HALF = HW + 5;
  const holes = [[24, -2, 5.2], [58, 3.5, 4.4], [90, -3, 4.8]]; // [distance in, lateral, radius]
  const PX = 512, PY = 2048;
  const roofTex = canvasTex(PX, PY, (g) => {
    g.drawImage(concreteTex.image, 0, 0, PX, PY / 2); g.drawImage(concreteTex.image, 0, PY / 2, PX, PY / 2);
    g.fillStyle = 'rgba(30,34,30,.25)'; g.fillRect(0, 0, PX, PY);
    for (let y = 0; y < PY; y += 160) { g.fillStyle = 'rgba(25,25,22,.55)'; g.fillRect(0, y, PX, 26); }
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    for (const [a, d, r] of holes) { g.beginPath(); g.ellipse((d + HALF) / (2 * HALF) * PX, (1 - a / len) * PY, r / (2 * HALF) * PX, r / len * PY, 0, 0, 6.3); g.fill(); }
  }, { repeat: false });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, color: 0xbab8b0, emissive: 0x20221f });
  for (const h of [9.8, 11.2]) {
    const g = sweep([[-HALF, h], [HALF, h]], i0, count, { vLen: 1, step: 1 });
    const uv = g.attributes.uv;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, v % 2, clamp((uv.getY(v) - i0 * DS) / len, 0, 1));
    addMesh(g, roofMat, { cast: h > 10, receive: false });
  }
  addMesh(sweep([[HALF, 9.6], [HALF, 11.8], [HALF + 0.5, 11.8], [HALF + 0.5, 9.6], [HALF, 9.6]], i0, count), mats.concMat, { cast: true });
  addMesh(sweep([[-HALF - 0.5, 9.6], [-HALF - 0.5, 11.8], [-HALF, 11.8], [-HALF, 9.6], [-HALF - 0.5, 9.6]], i0, count), mats.concMat, { cast: true });
  const parts = [], vines = [], rims = [];
  for (let j = 4; j <= count; j += 15) {
    const i = i0 + j, o = TR[idx(i)], ry = Math.atan2(o.hx, o.hz);
    for (const side of [-1, 1]) {
      const p = surf(i, side * (HW + 2.3), 0);
      parts.push(boxAt(1.5, p.y + 13, 1.5, p.x, (p.y + 13) / 2 - 3, p.z, ry));
      parts.push(boxAt(2.4, 0.8, 2.4, p.x, p.y + 9.4, p.z, ry));
      for (let k = 0; k < 14; k++) { const q = surf(i + Math.round(R(-6, 6)), side * (HALF + R(0, 0.6)), R(7.4, 12)); vines.push({ x: q.x, y: q.y, z: q.z, s: R(0.6, 1.4), c: pick(GREENS) }); }
      for (let k = 0; k < 7; k++) vines.push({ x: p.x + R(-0.8, 0.8), y: p.y + R(0, 7), z: p.z + R(-0.8, 0.8), s: R(0.5, 1), c: pick(GREENS) });
    }
  }
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { time: timeU },
    vertexShader: `varying vec2 vU; varying vec3 vN; varying vec3 vV;
      void main(){ vU=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalMatrix*normal; vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float time; varying vec2 vU; varying vec3 vN; varying vec3 vV;
      void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float a = e * smoothstep(0.0,0.55,vU.y) * (0.75+0.25*sin(vU.x*44.0+time*0.6)) * 0.2 * smoothstep(3.0,16.0,length(vV));
        gl_FragColor = vec4(vec3(1.0,0.93,0.74)*a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  for (const [a, d, r] of holes) {
    const i = i0 + Math.round(a / DS);
    const top = surf(i, d, 11.2);
    for (const h of [9.8, 11.3]) rims.push(new THREE.TorusGeometry(r, 0.35, 6, 36).rotateX(Math.PI / 2).translate(top.x, top.y - 11.2 + h, top.z));
    for (let k = 0; k < 24; k++) { const an = R(0, 6.28); vines.push({ x: top.x + Math.cos(an) * r, y: top.y - R(1.2, 2.6), z: top.z + Math.sin(an) * r, s: R(0.35, 0.75), c: pick(GREENS) }); }
    const H = 12;
    const cyl = new THREE.CylinderGeometry(r * 0.85, r * 1.15, H, 24, 1, true);
    cyl.translate(0, -H / 2, 0);
    const P = cyl.attributes.position;
    for (let v = 0; v < P.count; v++) { // shear along the sun direction
      const depth = -P.getY(v);
      P.setXYZ(v, P.getX(v) - SUN_DIR.x / SUN_DIR.y * depth, P.getY(v), P.getZ(v) - SUN_DIR.z / SUN_DIR.y * depth);
    }
    cyl.computeVertexNormals(); cyl.translate(top.x, top.y, top.z);
    shafts.push(addMesh(cyl, shaftMat, { layer: 1 }));
  }
  addMesh(mergeGeometries(parts), mats.concMat, { cast: true, receive: true });
  addMesh(mergeGeometries(rims), mats.concMat);
  scatter(vines, clumpGeo(14, 0.8, 0.7), leafMat, { cell: 90 });
}

/* ============================ lantern strings ============================ */
let lanternMesh = null;
const lanternData = [];
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function buildLanterns(mats) {
  const spots = [26, 52, 80, 134, 164];
  for (let s = 196; s < 300; s += 17) spots.push(s);
  spots.push(326, 356, TRACK_LEN - 40, TRACK_LEN - 90, TRACK_LEN - 140, TRACK_LEN * 0.53, TRACK_LEN * 0.55);
  const wires = [], poles = [];
  for (const s of spots) {
    const i = idxAt(s), pts = [];
    for (let k = 0; k <= 12; k++) {
      const u = k / 12, d = lerp(-HW - 0.6, HW + 0.6, u);
      pts.push(surf(i, d, 8.5 - Math.sin(u * Math.PI) * 1.35));
    }
    const c = new THREE.CatmullRomCurve3(pts);
    wires.push(new THREE.TubeGeometry(c, 24, 0.025, 3));
    for (let k = 1; k < 10; k++) {
      const p = c.getPoint(k / 10);
      lanternData.push({ x: p.x, y: p.y, z: p.z, ph: R(0, 6.28), s: R(0.85, 1.15), ry: Math.atan2(TR[i].hx, TR[i].hz) });
    }
    for (const side of [-1, 1]) { const p = surf(i, side * (HW + 0.65), 0); poles.push(new THREE.CylinderGeometry(0.09, 0.13, 8.8, 6).translate(p.x, p.y + 4.3, p.z)); }
  }
  addMesh(mergeGeometries(wires), new THREE.MeshBasicMaterial({ color: 0x1d1a18 }), { layer: 1 });
  addMesh(mergeGeometries(poles), mats.metal);
  const geo = mergeGeometries([
    paint(new THREE.SphereGeometry(0.42, 14, 10).scale(1, 0.86, 1).translate(0, -0.55, 0), 0xf0201a),
    paint(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 10).translate(0, -0.17, 0), 0xe8a824),
    paint(new THREE.CylinderGeometry(0.22, 0.2, 0.12, 10).translate(0, -0.93, 0), 0xe8a824),
    paint(new THREE.CylinderGeometry(0.02, 0.07, 0.34, 5).translate(0, -1.15, 0), 0xffb830),
  ]);
  lanternMat.emissive.set(0x6a0c05);
  const mat = lanternMat;
  lanternMesh = new THREE.InstancedMesh(geo, mat, lanternData.length);
  lanternMesh.frustumCulled = false;
  scene.add(lanternMesh);
  updateLanterns(0);
}
function updateLanterns(t) {
  for (let i = 0; i < lanternData.length; i++) {
    const L = lanternData[i];
    _dummy.position.set(L.x, L.y, L.z);
    const sw = reducedMotion ? 0 : Math.sin(t * 1.8 + L.ph) * 0.14;
    _dummy.rotation.set(sw * Math.cos(L.ry), 0, sw * Math.sin(L.ry) + Math.sin(t * 1.1 + L.ph * 2) * 0.05);
    _dummy.scale.setScalar(L.s);
    _dummy.updateMatrix();
    lanternMesh.setMatrixAt(i, _dummy.matrix);
  }
  lanternMesh.instanceMatrix.needsUpdate = true;
}

/* ====================== market stalls and obstacles ====================== */
const props: any[] = [];
function addProp(obj, i, d, { r = 0.5, heavy = false, lift = 0, yaw = 0, debris = 0xc9a060 } = {}) {
  const p = surf(i, d, lift), o = TR[idx(i)];
  obj.position.copy(p);
  obj.rotation.set(0, Math.atan2(o.hx, o.hz) + yaw, 0);
  obj.traverse((o) => o.layers.set(1));
  scene.add(obj);
  props.push({ obj, r, heavy, lift, debris, hint: idx(i), home: p.clone(), homeRot: obj.rotation.clone(), vel: V3(), spin: V3(), flying: false, rest: false, cool: 0 });
}
function umbrellaTex(a, b) {
  return canvasTex(256, 16, (g) => { for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 256 / 12, 0, 256 / 12 + 1, 16); } });
}
function mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; return m; }
function buildProps() {
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
  const vc = std(0xffffff, { vertexColors: true });
  const coneGeo = mergeGeometries([
    paint(new THREE.BoxGeometry(0.62, 0.08, 0.62).translate(0, 0.04, 0), 0x22232a),
    paint(new THREE.CylinderGeometry(0.17, 0.25, 0.34, 12).translate(0, 0.25, 0), 0xff5a14),
    paint(new THREE.CylinderGeometry(0.115, 0.17, 0.24, 12).translate(0, 0.54, 0), 0xf4f4f0),
    paint(new THREE.CylinderGeometry(0.035, 0.115, 0.32, 12).translate(0, 0.82, 0), 0xff5a14),
  ]);
  const crateTex = canvasTex(128, 128, (g) => {
    g.fillStyle = '#b98a4e'; g.fillRect(0, 0, 128, 128);
    speckle(g, 128, 128, 500, ['#8b6432', '#d2a566'], 1, 3, 0.8);
    g.strokeStyle = '#6d4a22'; g.lineWidth = 10; g.strokeRect(5, 5, 118, 118);
    g.lineWidth = 7; g.beginPath(); g.moveTo(8, 8); g.lineTo(120, 120); g.stroke();
    g.fillStyle = 'rgba(70,45,20,.6)'; for (const y of [42, 84]) g.fillRect(0, y, 128, 3);
  });
  const crateGeo = new THREE.BoxGeometry(0.85, 0.85, 0.85).translate(0, 0.43, 0);
  const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.8 });
  const cone = () => mesh(coneGeo, vc);
  const crate = () => mesh(crateGeo, crateMat);
  const fruitPile = (col) => {
    const parts = [paint(new THREE.BoxGeometry(1.5, 0.35, 1.0).translate(0, 0.62, 0), 0x8a5c30)];
    for (const [x, z] of [[-0.65, -0.4], [0.65, -0.4], [-0.65, 0.4], [0.65, 0.4]]) parts.push(paint(new THREE.BoxGeometry(0.09, 0.5, 0.09).translate(x, 0.25, z), 0x5a3a1c));
    for (let layer = 0; layer < 3; layer++) for (let x = 0; x < 6 - layer * 2; x++) for (let z = 0; z < 4 - layer; z++)
      parts.push(paint(new THREE.IcosahedronGeometry(0.13, 1).translate((x - (5 - layer * 2) / 2) * 0.23, 0.88 + layer * 0.18, (z - (3 - layer) / 2) * 0.22), col));
    return mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), vc);
  };
  const umbMats = [['#f6c516', '#fbf7ea'], ['#e02a20', '#fbf7ea'], ['#1d62c8', '#e8332a'], ['#ff7a18', '#fbf7ea']]
    .map(([a, b]) => new THREE.MeshStandardMaterial({ map: umbrellaTex(a, b), side: THREE.DoubleSide, roughness: 0.75, emissive: 0x181408 }));
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.7, 6).translate(0, 1.35, 0);
  const canopyGeo = new THREE.ConeGeometry(1.65, 0.62, 12, 1, true).translate(0, 2.8, 0);
  const poleMat = std(0xd8d8d8, { metalness: 0.7, roughness: 0.3 });
  const umbrella = (k) => { const g = new THREE.Group(); g.add(mesh(poleGeo, poleMat), mesh(canopyGeo, umbMats[k % 4])); return g; };
  const barrierTex = canvasTex(128, 64, (g) => {
    g.fillStyle = '#f4f2ea'; g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#e8481c'; for (let x = -64; x < 160; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 20, 0); g.lineTo(x + 52, 64); g.lineTo(x + 32, 64); g.fill(); }
  });
  const barrier = () => mesh(new THREE.BoxGeometry(2.1, 0.75, 0.42).translate(0, 0.42, 0), new THREE.MeshStandardMaterial({ map: barrierTex, roughness: 0.6 }));

  const stall = (s, d, k, fruit) => {
    const i = idxAt(s);
    addProp(fruitPile(fruit), i, d, { r: 0.85, debris: fruit, yaw: Math.PI / 2 });
    addProp(umbrella(k), i + 1, d + Math.sign(d) * 0.75, { r: 0.35, debris: 0xfff0c0 });
    addProp(crate(), i + 3, d + R(-0.3, 0.3), { r: 0.52, yaw: R(-0.6, 0.6) });
  };
  stall(72, 7.1, 0, 0xff8a10); stall(92, 7.3, 1, 0xe02424); stall(150, -7.1, 2, 0x8cc820); stall(228, 7.0, 0, 0xffc010);
  stall(262, -7.0, 1, 0xff8a10); stall(330, 7.0, 2, 0xe02424); stall(TRACK_LEN - 115, -7.0, 0, 0xffc010); stall(TRACK_LEN * 0.53, 7.0, 3, 0x8cc820);
  stall(TRACK_LEN * 0.74, -7.0, 0, 0xff8a10);
  const coneRow = (s, d0, n, ds, dd) => { for (let k = 0; k < n; k++) addProp(cone(), idxAt(s + k * ds), d0 + k * dd, { r: 0.33, debris: 0xff6a20 }); };
  coneRow(44, 7.8, 5, 3, -0.3); coneRow(180, -6.6, 5, 3.4, -0.2); coneRow(TRACK_LEN * 0.36, 5.5, 8, 3.6, 0.22);
  coneRow(TRACK_LEN * 0.64, -5.6, 7, 3.6, -0.2); coneRow(TRACK_LEN - 190, 6.0, 6, 3.6, 0.2);
  const stack = (s, d) => {
    const i = idxAt(s);
    for (const [a, b, l] of [[0, 0, 0], [0, 0.95, 0], [1, 0.45, 0], [0, 0.45, 0.86]]) addProp(crate(), i + a, d + b, { r: 0.5, lift: l, yaw: R(-0.2, 0.2) });
  };
  stack(122, 5.6); stack(285, 5.2); stack(TRACK_LEN * 0.45, -6.4); stack(TRACK_LEN * 0.87, 3.6);
  for (const [s, d] of [[TRACK_LEN * 0.3, 7.4], [TRACK_LEN * 0.3 + 6, 7.4], [TRACK_LEN * 0.68, -7.4], [TRACK_LEN * 0.68 + 6, -7.4], [345, -7.4]])
    addProp(barrier(), idxAt(s), d, { r: 1.0, yaw: R(-0.25, 0.25), debris: 0xe8481c });

  // floating market platforms beyond the guard rail
  const deck = [];
  for (const [s, d] of [[60, 15], [84, 16.5], [130, 14.5], [240, 19], [TRACK_LEN - 60, 15], [TRACK_LEN - 150, -17], [340, 16]]) {
    const i = idxAt(s), p = surf(i, d), o = TR[i];
    deck.push(boxAt(6, 0.8, 8, p.x, 0.1, p.z, Math.atan2(o.hx, o.hz)));
    const u = umbrella(Math.floor(rnd() * 4)); u.position.set(p.x, 0.5, p.z); u.scale.setScalar(1.3); u.traverse((o) => o.layers.set(1)); scene.add(u);
    const f = fruitPile(pick([0xff8a10, 0xe02424, 0x8cc820])); f.position.set(p.x + 1.4, 0.5, p.z + 1); f.layers.set(1); scene.add(f);
    for (let k = 0; k < 5; k++) { const c = crate(); c.position.set(p.x + R(-2.4, 2.4), 0.5, p.z + R(-3, 3)); c.rotation.y = R(0, 3); c.layers.set(1); scene.add(c); }
  }
  addMesh(mergeGeometries(deck), new THREE.MeshStandardMaterial({ color: 0x7a5c3c, roughness: 0.9 }), { receive: true });
}

/* ============================ race gates ============================ */
const gates: any[] = [];
function textSprite(text, height) {
  const t = canvasTex(1024, 192, (g) => {
    g.font = '600 126px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = '14px';
    g.shadowColor = '#3fa0ff'; g.shadowBlur = 34; g.fillStyle = '#ffffff';
    g.fillText(text, 512, 100); g.shadowBlur = 8; g.fillText(text, 512, 100);
  }, { repeat: false });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(height * 1024 / 192, height, 1);
  s.layers.set(1);
  return s;
}
function buildGates() {
  const make = (s, label) => {
    const i = idxAt(s), g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 4), transparent: true, opacity: 0.9, depthWrite: false });
    for (const h of [0.12, 2.5]) {
      const c = new THREE.LineCurve3(surf(i, -HW, h), surf(i, HW, h));
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, 1, h < 1 ? 0.07 : 0.045, 5), mat); m.layers.set(1); g.add(m);
    }
    const sheet = sweep([[-HW, 0.1], [HW, 0.1]], i, 1, { step: 1 });
    const P = sheet.attributes.position;
    const a = surf(i, -HW, 0.1), b = surf(i, HW, 0.1), c2 = surf(i, -HW, 2.5), d = surf(i, HW, 2.5);
    P.setXYZ(0, a.x, a.y, a.z); P.setXYZ(1, b.x, b.y, b.z); P.setXYZ(2, c2.x, c2.y, c2.z); P.setXYZ(3, d.x, d.y, d.z);
    const sm = new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ color: 0x3f9dff, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    sm.layers.set(1); g.add(sm);
    const sp = textSprite(label, label === 'START' ? 1.7 : 0.9);
    sp.position.copy(surf(i, 0, 4.6)); g.add(sp);
    scene.add(g);
    gates.push(g);
  };
  make(14, 'START');
  make(14 + TRACK_LEN * 0.25, 'CHECKPOINT 1');
  make(14 + TRACK_LEN * 0.5, 'CHECKPOINT 2');
  make(14 + TRACK_LEN * 0.75, 'CHECKPOINT 3');
}

export { shafts, lanternMat, buildUndercroft, paint, buildLanterns, updateLanterns, props, buildProps, gates, buildGates, textSprite };
