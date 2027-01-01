// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hullAt, halfSection, loftBody, cabinAt, loftCabin, tube, rod } from './carGeo';
function buildCar(color = 0x0d2da8, slices = 130) {
  const car = { root: new THREE.Group(), body: new THREE.Group(), wheels: [] as any[], tailMat: null as any, headMat: null as any, paintMat: null as any, flames: [] as any[], blob: null as any };
  const paintMat = new THREE.MeshPhysicalMaterial({ color, metalness: 0.78, roughness: 0.27, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.7, side: THREE.DoubleSide });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x0b0d11, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x050609, metalness: 0.3, roughness: 0.6, side: THREE.DoubleSide });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x05080d, metalness: 0.9, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6, side: THREE.DoubleSide });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xcfd6dc, metalness: 1, roughness: 0.18 });
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.12, 0.28) });
  const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.6, 4) });
  car.tailMat = tail; car.headMat = head; car.paintMat = paintMat;
  const B = car.body;
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = false; B.add(m); return m; };
  const merged = (list, mat) => add(mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; })), mat);

  add(loftBody(slices), [paintMat, carbon, dark]);
  add(loftCabin(), glass);

  // blue window frames, roof spine and dorsal fin
  const frames = [], spine = [];
  for (const sx of [-1, 1]) {
    const belt = [], roof = [];
    for (let z = -1.2; z <= 1.16; z += 0.2) {
      const { w, top } = cabinAt(z);
      belt.push([sx * w * 0.99, Math.max(hullAt(z).yt + 0.01, 0.6 + (top - 0.6) * 0.2), z]);
      const th = 1.0, x = Math.pow(Math.cos(th), 0.72) * w;
      roof.push([sx * x, 0.6 + Math.pow(Math.sin(th), 0.82) * (top - 0.6) + 0.005, z]);
    }
    frames.push(tube(belt, 0.022), tube(roof, 0.012));
  }
  const finPts = [];
  for (let z = 0.95; z >= -2.2; z -= 0.21) finPts.push([0, Math.max(z > -1.25 ? cabinAt(z).top : 0, hullAt(z).yt) + 0.012, z]);
  spine.push(tube(finPts, 0.022, 60));
  merged(frames.concat(spine), paintMat);

  // headlight slashes, front horseshoe grille and splitter
  const lights = [];
  for (const sx of [-1, 1]) {
    const pts = [[2.27, 17], [2.14, 18], [1.98, 19], [1.8, 19]].map(([z, k]) => { const p = halfSection(z)[k]; return [sx * (p.x + 0.008), p.y + 0.014, z]; });
    lights.push(tube(pts, 0.026, 16));
    lights.push(tube([[sx * 0.56, 0.27, 2.33], [sx * 0.8, 0.22, 2.24]], 0.017, 4));
  }
  merged(lights, head);
  add(new THREE.TorusGeometry(0.13, 0.018, 8, 28, Math.PI * 1.62).rotateZ(-Math.PI * 0.31).scale(0.82, 0.86, 1).translate(0, 0.29, 2.348), chrome);
  add(new THREE.CircleGeometry(0.125, 20).scale(0.82, 0.86, 1).translate(0, 0.29, 2.343), dark);
  const grille = [];
  for (let k = -1; k <= 1; k++) grille.push(new THREE.BoxGeometry(0.19 - Math.abs(k) * 0.03, 0.009, 0.008).translate(0, 0.29 + k * 0.047, 2.349));
  for (const sx of [-1, 1]) {
    grille.push(rod([sx * 0.2, 0.25, 2.34], [sx * 0.5, 0.26, 2.335], 0.012));
    add(new THREE.BoxGeometry(0.34, 0.09, 0.05).rotateY(sx * 0.18).translate(sx * 0.37, 0.21, 2.315), dark);
  }
  merged(grille, chrome);
  add(new THREE.BoxGeometry(1.7, 0.045, 0.45).translate(0, 0.14, 2.12), carbon);

  // tail: light bar, lip spoiler, exhausts, suspension and diffuser
  add(tube([[-1.04, 0.74, -2.2], [-0.86, 0.815, -2.268], [-0.4, 0.835, -2.29], [0, 0.838, -2.295], [0.4, 0.835, -2.29], [0.86, 0.815, -2.268], [1.04, 0.74, -2.2]], 0.026, 40), tail);
  add(new THREE.BoxGeometry(1.95, 0.035, 0.3).rotateX(-0.12).translate(0, 0.885, -2.2), paintMat);
  const pipes = [], holes = [], arms = [], fins = [];
  for (const sx of [-1, 1]) {
    pipes.push(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 18, 1, true).rotateX(Math.PI / 2).translate(sx * 0.11, 0.56, -2.34));
    pipes.push(new THREE.TorusGeometry(0.085, 0.015, 8, 20).translate(sx * 0.11, 0.56, -2.46));
    holes.push(new THREE.CircleGeometry(0.092, 16).rotateY(Math.PI).translate(sx * 0.11, 0.56, -2.36));
    arms.push(rod([sx * 0.2, 0.6, -2.29], [sx * 0.82, 0.48, -2.05], 0.028), rod([sx * 0.2, 0.42, -2.29], [sx * 0.82, 0.34, -2.05], 0.028), rod([sx * 0.45, 0.66, -2.28], [sx * 0.72, 0.37, -2.2], 0.022));
  }
  for (let k = 0; k < 5; k++) fins.push(new THREE.BoxGeometry(0.03, 0.13, 0.46).translate((k - 2) * 0.3, 0.25, -2.06));
  fins.push(new THREE.BoxGeometry(1.5, 0.2, 0.3).translate(0, 0.36, -2.08), new THREE.BoxGeometry(1.62, 0.035, 0.55).translate(0, 0.18, -1.98));
  fins.push(new THREE.BoxGeometry(1.7, 0.04, 0.7).rotateX(0.28).translate(0, 0.31, -1.98));
  for (let k = 0; k < 4; k++) fins.push(new THREE.BoxGeometry(1.5 - k * 0.1, 0.018, 0.04).translate(0, 0.65 + k * 0.04, -2.258));
  merged(pipes, chrome); merged(holes, dark); merged(arms, chrome); merged(fins, carbon);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.9, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.45), flameMat);
    f.position.set(sx * 0.11, 0.56, -2.46); f.visible = false; f.layers.set(1); B.add(f); car.flames.push(f);
  }

  // mirrors, side blades and the shoulder highlight
  const mirrorP = [], mirrorC = [], blades = [];
  for (const sx of [-1, 1]) {
    mirrorP.push(new THREE.SphereGeometry(0.13, 16, 10).scale(1.25, 0.62, 0.9).translate(sx * 0.99, 0.93, 0.66));
    mirrorC.push(rod([sx * 0.66, 0.74, 0.74], [sx * 0.93, 0.9, 0.67], 0.022));
    blades.push(tube([-1.0, -0.6, -0.2, 0.3, 0.9].map((z) => { const p = halfSection(z)[18]; return [sx * (p.x + 0.006), p.y, z]; }), 0.011, 30));
    mirrorC.push(new THREE.BoxGeometry(0.07, 0.09, 2.0).translate(sx * 0.95, 0.17, 0.0));
  }
  merged(mirrorP, paintMat); merged(mirrorC, carbon); merged(blades, chrome);

  // wheels
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.82 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x8b939e, metalness: 0.95, roughness: 0.26 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x8f969c, metalness: 0.9, roughness: 0.45 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xd11a20, roughness: 0.4, metalness: 0.3 });
  const clean = (l) => mergeGeometries(l.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));
  for (const [x, z, width, front] of [[0.93, 1.45, 0.34, true], [-0.93, 1.45, 0.34, true], [0.97, -1.4, 0.44, false], [-0.97, -1.4, 0.44, false]]) {
    const side = Math.sign(x), W = width / 2;
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.set(x, 0.38, z);
    const prof = [[0.27, -W], [0.34, -W], [0.372, -W + 0.035], [0.382, -W + 0.09], [0.382, W - 0.09], [0.372, W - 0.035], [0.34, W], [0.27, W]].map((p) => new THREE.Vector2(p[0], p[1]));
    const tire = new THREE.Mesh(new THREE.LatheGeometry(prof, 32).rotateZ(-Math.PI / 2), rubber);
    tire.castShadow = true; spin.add(tire);
    const rim = [new THREE.CylinderGeometry(0.275, 0.275, width * 0.9, 28, 1, true).rotateZ(Math.PI / 2)];
    const face = side * (W - 0.035);
    rim.push(new THREE.TorusGeometry(0.265, 0.018, 8, 32).rotateY(Math.PI / 2).translate(face, 0, 0));
    for (let k = 0; k < 5; k++) for (const off of [-0.13, 0.13]) {
      const a = k / 5 * Math.PI * 2;
      rim.push(new THREE.BoxGeometry(0.035, 0.25, 0.032).translate(0, 0.14, 0).rotateX(a + off).translate(face, 0, 0));
    }
    rim.push(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 16).rotateZ(Math.PI / 2).translate(face, 0, 0));
    spin.add(new THREE.Mesh(clean(rim), rimMat));
    spin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.035, 28).rotateZ(Math.PI / 2).translate(side * (W - 0.14), 0, 0), discMat));
    spin.add(new THREE.Mesh(new THREE.CircleGeometry(0.27, 24).rotateY(side * Math.PI / 2).translate(side * (W - 0.2), 0, 0), dark));
    const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.22).translate(side * (W - 0.11), 0.16, -0.04), caliperMat);
    steer.add(spin, cal);
    car.root.add(steer);
    car.wheels.push({ steer, spin, front });
  }

  // soft contact shadow
  const blobTex = canvasTex(128, 256, (g) => {
    g.save(); g.translate(64, 128); g.scale(1, 2.05);
    blot(g, 0, 0, 62, '0,0,0', 0.9); blot(g, 0, 0, 44, '0,0,0', 0.8);
    g.restore();
  }, { repeat: false });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 5.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
  blob.position.y = 0.05; blob.renderOrder = 2;
  car.root.add(blob, car.body);
  car.blob = blob;
  scene.add(car.root);
  return car;
}

export { buildCar };
