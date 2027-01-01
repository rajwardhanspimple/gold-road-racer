/** Track furniture added for racing: boost pads, gold nitro cells, start gantry, corner chevrons and the ghost car. */
import * as THREE from 'three';
import { TR, TRACK_LEN, HW, idx, idxAt, surf, locate, sweep, addMesh, boxAt } from './world/track';
import { scene, timeU, lerp, wrapAngle } from './world/ctx';
import { canvasTex } from './world/textures';
import { buildCar } from './world/car';

const PAD_SPOTS: [number, number][] = [[104, -2.5], [0.2, 2.6], [0.43, -2], [0.58, 2], [0.905, -1]];
const CELL_SPOTS: [number, number][] = [[68, -3], [142, 3.2], [215, 0], [0.19, -3.5], [0.31, 0], [0.4, 3.5], [0.515, -2], [0.66, 3], [0.73, -3], [0.83, 0], [0.945, 2.5]];
const at = (v: number) => (v < 1 ? TRACK_LEN * v : v);

export interface Pad { s: number; d: number }
export interface Cell { s: number; d: number; pos: THREE.Vector3; respawn: number }

export class Items {
  pads: Pad[] = [];
  cells: Cell[] = [];
  private cellMesh!: THREE.InstancedMesh;
  private coreMesh!: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private group = new THREE.Group();

  constructor() {
    scene.add(this.group);
    this.buildPads();
    this.buildCells();
    this.buildStartLine();
    this.buildChevrons();
  }

  private buildPads() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
      uniforms: { time: timeU },
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float time; varying vec2 vU;
        void main(){
          float x = abs(vU.x-0.5)*2.0;
          float c = step(0.55, fract(vU.y*4.0 + x*0.9 - time*2.6));
          float edge = smoothstep(1.0,0.82,x) * smoothstep(0.0,0.08,vU.y) * smoothstep(1.0,0.92,vU.y);
          vec3 col = mix(vec3(0.05,0.35,0.9), vec3(0.5,2.6,3.4), c);
          gl_FragColor = vec4(col, (0.45 + 0.5*c) * edge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    for (const [sv, d] of PAD_SPOTS) {
      const s = at(sv), i = idxAt(s), count = 9;
      const pos: number[] = [], uv: number[] = [], ind: number[] = [];
      const v = new THREE.Vector3();
      for (let r = 0; r <= count; r++) {
        for (const [k, side] of [-1.7, 1.7].entries()) { surf(i + r, d + side, 0.07, v); pos.push(v.x, v.y, v.z); uv.push(k, r / count); }
        if (r < count) { const a = r * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(ind);
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = 2; m.layers.set(1); m.frustumCulled = true;
      this.group.add(m);
      this.pads.push({ s, d });
    }
  }

  private buildCells() {
    for (const [sv, d] of CELL_SPOTS) {
      const s = at(sv);
      this.cells.push({ s, d, pos: surf(idxAt(s), d, 0.95).clone(), respawn: 0 });
    }
    this.cellMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.62, 0.11, 8, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 0.25) }), this.cells.length);
    this.coreMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.34), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.8, 1.2) }), this.cells.length);
    for (const m of [this.cellMesh, this.coreMesh]) { m.frustumCulled = false; m.layers.set(1); this.group.add(m); }
  }

  /** chequered line, finish gantry and grid boxes at the start */
  private buildStartLine() {
    const checker = canvasTex(256, 32, (g: CanvasRenderingContext2D) => {
      for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f2f2ee'; g.fillRect(x * 8, y * 8, 8, 8); }
    }, { repeat: false });
    const i = idxAt(14);
    const line = sweep([[-HW, 0.06], [HW, 0.06]], i - 1, 3, { step: 1 });
    const uv = line.attributes.uv as THREE.BufferAttribute;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, v % 2, Math.floor(v / 2) / 3);
    addMesh(line, new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }), { parent: this.group, receive: true });
    const o = TR[i], ry = Math.atan2(o.hx, o.hz);
    const steel = new THREE.MeshStandardMaterial({ color: 0x1b222c, metalness: 0.8, roughness: 0.35 });
    for (const side of [-1, 1]) {
      const p = surf(i, side * (HW + 0.75));
      addMesh(boxAt(0.55, 7.2, 0.55, p.x, p.y + 3.4, p.z, ry), steel, { parent: this.group, cast: true });
    }
    const c = surf(i, 0, 7);
    addMesh(boxAt(HW * 2 + 2.2, 1.5, 0.5, c.x, c.y, c.z, ry), steel, { parent: this.group, cast: true });
    const banner = canvasTex(1024, 80, (g: CanvasRenderingContext2D) => {
      g.fillStyle = '#10151d'; g.fillRect(0, 0, 1024, 80);
      for (let x = 0; x < 6; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#eee'; g.fillRect(x * 20, y * 20, 20, 20); g.fillRect(904 + x * 20, y * 20, 20, 20); }
      g.fillStyle = '#ffcf33'; g.font = 'italic 800 58px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('G O L D   R O A D   ·   G R A N D   P R I X', 512, 43);
    }, { repeat: false });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 + 2, 1.4), new THREE.MeshBasicMaterial({ map: banner }));
    face.position.set(c.x - o.hx * 0.27, c.y, c.z - o.hz * 0.27);
    face.rotation.y = ry + Math.PI;
    this.group.add(face);
  }

  /** arrow boards on the outside of the tight corners, so the driver can read them early */
  private buildChevrons() {
    const tex = canvasTex(128, 128, (g: CanvasRenderingContext2D) => {
      g.fillStyle = '#11151c'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#ffcf33'; g.beginPath(); g.moveTo(24, 14); g.lineTo(72, 14); g.lineTo(112, 64); g.lineTo(72, 114); g.lineTo(24, 114); g.lineTo(64, 64); g.fill();
    }, { repeat: false });
    const mats = [-1, 1].map((dir) => {
      const t = tex.clone(); t.needsUpdate = true;
      if (dir < 0) { t.repeat.x = -1; t.offset.x = 1; t.wrapS = THREE.RepeatWrapping; }
      return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.5, 1.5, 1.5) });
    });
    let lastS = -100;
    for (let i = 0; i < TR.length; i += 3) {
      const k = TR[idx(i + 14)].curv;
      if (Math.abs(k) < 0.0072 || i - lastS < 13) continue;
      lastS = i;
      const right = k < 0; // outside of a right hander is on the left
      const p = surf(i, (right ? -1 : 1) * (HW + 0.3), 2.45);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), mats[right ? 1 : 0]);
      sign.position.copy(p);
      sign.rotation.y = Math.atan2(-TR[i].hx, -TR[i].hz) + (right ? -0.45 : 0.45);
      this.group.add(sign);
    }
  }

  reset() { for (const c of this.cells) c.respawn = 0; }

  /** returns what the player touched this step */
  check(s: number, d: number, y: number, dt: number): { pad: boolean; cell: Cell | null } {
    let pad = false, got: Cell | null = null;
    const near = (a: number, b: number) => { let x = a - b; if (x > TRACK_LEN / 2) x -= TRACK_LEN; if (x < -TRACK_LEN / 2) x += TRACK_LEN; return x; };
    for (const p of this.pads) { const ds = near(s, p.s); if (ds > -1 && ds < 9.5 && Math.abs(d - p.d) < 2.6) pad = true; }
    for (const c of this.cells) {
      if (c.respawn > 0) { c.respawn -= dt; continue; }
      if (Math.abs(near(s, c.s)) < 2.4 && Math.abs(d - c.d) < 2 && Math.abs(y - (c.pos.y - 0.95)) < 2) { c.respawn = 7; got = c; }
    }
    return { pad, cell: got };
  }

  draw(time: number, camPos: THREE.Vector3) {
    this.cells.forEach((c, i) => {
      const show = c.respawn <= 0 && c.pos.distanceToSquared(camPos) > 9;
      this.dummy.position.copy(c.pos);
      this.dummy.position.y += Math.sin(time * 3 + i) * 0.16;
      this.dummy.rotation.set(0, time * 2.4 + i, 0);
      this.dummy.scale.setScalar(show ? 1 : 0);
      this.dummy.updateMatrix();
      this.cellMesh.setMatrixAt(i, this.dummy.matrix);
      this.dummy.rotation.set(time * 3, time * 1.6, 0);
      this.dummy.updateMatrix();
      this.coreMesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.cellMesh.instanceMatrix.needsUpdate = true;
    this.coreMesh.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------- ghost car ------------------------------- */
export type GhostFrame = [number, number, number, number]; // x, y, z, heading
export const GHOST_HZ = 20;

export class Ghost {
  private root: THREE.Group;
  data: GhostFrame[] | null = null;
  time = Infinity; // lap time of the stored ghost
  private rec: GhostFrame[] = [];
  private recT = 0;
  private hint = 0;
  private loc = { i: 0, s: 0, d: 0, y: 0, k: 0 };

  constructor() {
    const car = buildCar(0xffffff, 56);
    const mat = new THREE.MeshBasicMaterial({ color: 0x5fd8ff, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
    car.blob.visible = false;
    car.root.traverse((o: THREE.Object3D) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = mat; m.castShadow = false; m.layers.set(1); } });
    this.root = car.root;
    this.root.visible = false;
    try {
      const raw = localStorage.getItem('goldroad.ghost');
      if (raw) {
        const v = JSON.parse(raw);
        if (v && Array.isArray(v.frames) && v.frames.length > 20 && v.time > 0) { this.data = v.frames; this.time = v.time; }
      }
    } catch { /* ignore */ }
  }

  startLap() { this.rec = []; this.recT = 0; this.hint = -1; }

  record(dt: number, x: number, y: number, z: number, h: number) {
    this.recT += dt;
    while (this.recT >= this.rec.length / GHOST_HZ && this.rec.length < 20 * 240) this.rec.push([+x.toFixed(2), +y.toFixed(2), +z.toFixed(2), +h.toFixed(3)]);
  }

  /** keep the lap just driven as the new ghost */
  commit(time: number) {
    if (this.rec.length < 40 || time >= this.time) return;
    this.data = this.rec.slice();
    this.time = time;
    try { localStorage.setItem('goldroad.ghost', JSON.stringify({ time, frames: this.data })); } catch { /* quota or blocked */ }
  }

  show(lapTime: number | null) {
    const d = this.data;
    if (lapTime === null || !d) { this.root.visible = false; return; }
    const f = lapTime * GHOST_HZ, i = Math.floor(f);
    if (i < 0 || i >= d.length - 1) { this.root.visible = false; return; }
    const a = d[i], b = d[i + 1], t = f - i;
    this.root.visible = true;
    this.root.position.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
    locate(this.root.position.x, this.root.position.z, this.hint, this.loc);
    this.hint = this.loc.i;
    this.root.rotation.set(0, a[3] + wrapAngle(b[3] - a[3]) * t, 0);
    this.root.updateMatrixWorld(true);
  }
}
