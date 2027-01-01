// One-off porting tool: slices the original single-file game (gold-road-racer/index.html)
// into ES modules so the world/art code is carried over verbatim. Re-running overwrites src/game/world.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../gold-road-racer/index.html'), 'utf8').split('\n');
const L = (a, b) => src.slice(a - 1, b).join('\n');
const out = path.join(__dirname, '../src/game/world');
fs.mkdirSync(out, { recursive: true });

const HEAD = (imports) => `// @ts-nocheck\n/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */\nimport * as THREE from 'three';\n${imports}\n`;
const CTX = `import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';`;
const TEX = `import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';`;
const TRK = `import { HW, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS } from './track';`;
const FLORA = `import { clumpGeo, foliageMat, bougMat, leafMat, goldMat, scatter, PINKS, GREENS, GOLDS, trunkMat } from './flora';`;
const MERGE = `import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';`;

function emit(name, imports, body, exports) {
  fs.writeFileSync(path.join(out, name + '.ts'), HEAD(imports) + body + `\n\nexport { ${exports} };\n`);
}
const must = (text, from, to) => {
  if (!text.includes(from)) throw new Error('patch target missing: ' + from.slice(0, 70));
  return text.replace(from, () => to);
};

// ---- context -----------------------------------------------------------
let ctx = L(162, 218);
ctx = must(ctx, "window.__fail('WebGL 2 is not available in this browser or device. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');\n  throw err;",
  "throw new Error('WebGL 2 is not available in this browser or device. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');");
ctx = must(ctx, 'let renderer;', 'let renderer: THREE.WebGLRenderer;');
ctx = must(ctx, "const canvas = $('gl');", "const canvas = $('gl') as HTMLCanvasElement;");
emit('ctx', '', ctx, '$, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU');

emit('textures', CTX, L(221, 358), 'canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex');

// ---- sky (themeable) ---------------------------------------------------
let sky = L(361, 417);
sky = must(sky, 'uniforms: { sunDir: { value: SUN_DIR }, fogCol: { value: FOG_COLOR } },',
  `uniforms: { sunDir: { value: SUN_DIR }, fogCol: { value: FOG_COLOR },
    zenith: { value: new THREE.Vector3(0.055,0.19,0.50) }, horizon: { value: new THREE.Vector3(0.36,0.57,0.79) },
    cloudLit: { value: new THREE.Vector3(1.18,1.16,1.12) }, cloudDark: { value: new THREE.Vector3(0.42,0.50,0.64) },
    sunCol: { value: new THREE.Vector3(1.0,0.86,0.62) }, stars: { value: 0 } },`);
sky = must(sky, 'uniform vec3 sunDir; uniform vec3 fogCol; varying vec3 vD;', 'uniform vec3 sunDir, fogCol, zenith, horizon, cloudLit, cloudDark, sunCol; uniform float stars; varying vec3 vD;');
sky = must(sky, 'mix(vec3(0.36,0.57,0.79), vec3(0.055,0.19,0.50),', 'mix(horizon, zenith,');
sky = must(sky, 'mix(vec3(1.18,1.16,1.12), vec3(0.42,0.50,0.64),', 'mix(cloudLit, cloudDark,');
sky = must(sky, 'col = mix(col, cloud, cov*0.96);', 'col += stars * step(0.9965, h(floor(d*260.0))) * smoothstep(0.05,0.4,y);\n      col = mix(col, cloud, cov*0.96);');
sky = must(sky, 'col += vec3(1.0,0.86,0.62)*(', 'col += sunCol*(');
// rebuildable: cache render targets so themes can be switched at runtime
const a = sky.indexOf('function buildSky()');
sky = sky.slice(0, a) + `let cubeRT = null, envRT = null;
` + sky.slice(a);
sky = must(sky, 'const cubeRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });', 'if (!cubeRT) cubeRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });');
sky = must(sky, 'scene.environment = pmrem.fromScene(envScene, 0.02).texture;', 'if (envRT) envRT.dispose();\n  envRT = pmrem.fromScene(envScene, 0.02);\n  scene.environment = envRT.texture;');
emit('sky', CTX, sky, 'skyMat, buildSky');

emit('track', [CTX, TEX, MERGE].join('\n'), must(must(L(420, 643), 'k: 0, s: i * DS,', 'k: 0, curv: 0, s: i * DS,'), 'parent = scene, layer = 0', 'parent = scene as THREE.Object3D, layer = 0'), 'HW, CONTROL, curve, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS, buildTrack');

// ---- water (tintable) --------------------------------------------------
let water = L(646, 806);
water = must(water, 'useRefl: { value: 1 },', 'useRefl: { value: 1 },\n  skyTint: { value: new THREE.Vector3(0.09,0.26,0.55) },\n  sunTint: { value: new THREE.Vector3(1.0,0.9,0.7) },');
water = must(water, 'uniform float time, fogDen, useRefl; uniform vec3 sunDir, fogCol;', 'uniform float time, fogDen, useRefl; uniform vec3 sunDir, fogCol, skyTint, sunTint;');
water = must(water, 'mix(fogCol, vec3(0.09,0.26,0.55),', 'mix(fogCol, skyTint,');
water = water.split('vec3(1.0,0.9,0.7)*spec').join('sunTint*spec');
water = water.replace("sunTint: { value: sunTint*spec", "sunTint: { value: vec3(");
emit('water', [CTX, TEX, TRK].join('\n'), water, 'reflection, waterUniformsShared, waterMeshes, buildWater, renderReflection');

emit('flora', [CTX, TEX, TRK, MERGE].join('\n'), L(809, 1029), 'clumpGeo, foliageMat, bougMat, leafMat, goldMat, scatter, PINKS, GREENS, GOLDS, buildRoadside, treeGeo, trunkMat, buildTrees');

let city = L(1032, 1258);
city = must(city, "const groups = [[], [], [], []], ledges", "cityMats.push(...facades);\n  const groups = [[], [], [], []], ledges");
city = must(city, 'far.forEach((list, k) => addMesh(mergeGeometries(list), new THREE.MeshLambertMaterial({ map: facades[k].map, color: k ? 0xc8d4dc : 0xaab4b8 })));',
  'far.forEach((list, k) => { const fm = new THREE.MeshLambertMaterial({ map: facades[k].map, color: k ? 0xc8d4dc : 0xaab4b8 }); cityMats.push(fm); addMesh(mergeGeometries(list), fm); });');
city = must(city, 'const buildingFootprints = [];', 'const buildingFootprints: any[] = [];');
emit('city', [CTX, TEX, TRK, FLORA, MERGE].join('\n'), 'const cityMats: any[] = [];\n' + city, 'cityMats, buildingFootprints, buildCity, buildMountains, buildStructures');

// ---- undercroft, lanterns, props, gates ---------------------------------
let decor = L(1261, 1506);
decor = must(decor, 'addMesh(cyl, shaftMat, { layer: 1 });', 'shafts.push(addMesh(cyl, shaftMat, { layer: 1 }));');
decor = must(decor, 'const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: 0x6a0c05 });', 'lanternMat.emissive.set(0x6a0c05);\n  const mat = lanternMat;');
decor = must(decor, 'const props = [];', 'const props: any[] = [];');
decor = must(decor, 'const gates = [];', 'const gates: any[] = [];');
for (const q of ['0.25', '0.5', '0.75']) decor = must(decor, `make(TRACK_LEN * ${q}, 'CHECKPOINT`, `make(14 + TRACK_LEN * ${q}, 'CHECKPOINT`);
emit('decor', [CTX, TEX, TRK, FLORA, MERGE, `import { emitShard } from './fx';`].join('\n'),
  'const shafts: any[] = [];\nconst lanternMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });\nconst _dummy = new THREE.Object3D();\n' + decor.replace('const _dummy = new THREE.Object3D();\n', ''),
  'shafts, lanternMat, buildUndercroft, paint, buildLanterns, updateLanterns, props, buildProps, gates, buildGates, textSprite');

// ---- car hull geometry ---------------------------------------------------
let hull = L(1509, 1630);
hull = must(hull, 'function loftBody() {', 'function loftBody(slices = 130) {');
hull = must(hull, 'for (let i = 0; i <= 130; i++) zs.push(lerp(-2.25, 2.34, i / 130));', 'for (let i = 0; i <= slices; i++) zs.push(lerp(-2.25, 2.34, i / slices));');
emit('carGeo', [CTX, TEX, MERGE].join('\n'), hull, 'hullAt, halfSection, loftBody, cabinAt, loftCabin, tube, rod');

let car = L(1633, 1756);
car = must(car, 'function buildCar() {', 'function buildCar(color = 0x0d2da8, slices = 130) {\n  const car = { root: new THREE.Group(), body: new THREE.Group(), wheels: [] as any[], tailMat: null as any, headMat: null as any, paintMat: null as any, flames: [] as any[], blob: null as any };');
car = must(car, 'color: 0x0d2da8,', 'color,');
car = must(car, 'add(loftBody(), [paintMat, carbon, dark]);', 'add(loftBody(slices), [paintMat, carbon, dark]);');
car = must(car, 'car.tailMat = tail; car.headMat = head;', 'car.tailMat = tail; car.headMat = head; car.paintMat = paintMat;');
car = must(car, 'car.root.add(blob, car.body);\n  scene.add(car.root);', 'car.root.add(blob, car.body);\n  car.blob = blob;\n  scene.add(car.root);\n  return car;');
emit('car', [CTX, TEX, MERGE, `import { hullAt, halfSection, loftBody, cabinAt, loftCabin, tube, rod } from './carGeo';`].join('\n'), car, 'buildCar');

// ---- particles, trails, ambient life ------------------------------------
let fx = must(L(1759, 2092), 'const fx = {};', 'const fx: any = {};');
fx = must(fx, 'fx.debris = new Particles(900,', 'fx.smoke = new Particles(500, { tex: flatPuffTex, gravity: -1.6, drag: 1.4, grow: 2.2, opacity: 1, fadeNear: [1.5, 4] });\n  fx.debris = new Particles(900,');
emit('fx', [CTX, TEX, `import { HW, TRACK_LEN, TR, idxAt, surf } from './track';`].join('\n'),
  'const _dummy = new THREE.Object3D();\n' + fx,
  'Particles, fx, C_SPRAY, C_MIST, C_SMOKE, C_DROP, C_SPARK, Trail, shards, emitShard, updateShards, clearShards, petals, updatePetals, birds, resetFlock, updateBirds, updateGulls, buildFx');
console.log('ported');
