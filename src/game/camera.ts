/** Chase / far / hood / cinema / aerial cameras, plus attract-mode, countdown sweep and impact kick. */
import * as THREE from 'three';
import { TR, TRACK_LEN, DS, HW, idx, surf, locate } from './world/track';
import { camera, clamp, lerp, smooth, damp, wrapAngle } from './world/ctx';

export const CAMS = ['CHASE', 'FAR', 'HOOD', 'CINEMA', 'AERIAL'];

export interface CamTarget {
  x: number; y: number; z: number; h: number; vx: number; vz: number; speed: number; vf: number;
  slip: number; boosting: boolean; drifting: boolean; i: number; s: number;
}

const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3();
const _loc = { i: 0, s: 0, d: 0, y: 0, k: 0 };

export class CameraRig {
  mode = 0;
  yaw = 0;
  shake = 0;
  private kick = new THREE.Vector3();
  private kickV = new THREE.Vector3();
  private roll = 0;
  private cine = { t: 0, shot: 0, fresh: true, fixed: new THREE.Vector3(), side: 1 };
  private aerialOff = new THREE.Vector3(-13, 33, -40);
  private aerialLook = new THREE.Vector3(0, 0, 24);
  private intro: THREE.CatmullRomCurve3;
  private introLook: THREE.CatmullRomCurve3;
  private t!: CamTarget;

  constructor() {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    this.intro = new THREE.CatmullRomCurve3([V(-8, 11, 24), V(-7, 7, 8), V(-4.5, 4.8, -4), V(-1.8, 3.1, -8), V(-0.75, 2.4, -6.5)], false, 'centripetal');
    this.introLook = new THREE.CatmullRomCurve3([V(0, 0.5, 6), V(0, 0.8, 1), V(0, 0.8, 1), V(0, 0.9, 4), V(-0.34, 0.95, 5)], false, 'centripetal');
  }

  cycle() { this.mode = (this.mode + 1) % CAMS.length; this.reset(); }
  reset() { this.cine.t = 0; this.cine.shot = 0; this.cine.fresh = true; }
  snap(h: number) { this.yaw = h; this.kick.set(0, 0, 0); this.kickV.set(0, 0, 0); this.shake = 0; this.reset(); }

  /** push the camera along the direction of an impact; it springs back */
  impact(dx: number, dz: number, strength: number) {
    this.kickV.x += dx * strength * 7;
    this.kickV.z += dz * strength * 7;
    this.kickV.y += strength * 1.5;
    this.shake = Math.max(this.shake, Math.min(0.9, strength));
  }

  private local(x: number, y: number, z: number, out: THREE.Vector3) {
    const s = Math.sin(this.t.h), c = Math.cos(this.t.h);
    return out.set(this.t.x + x * c + z * s, this.t.y + y, this.t.z - x * s + z * c);
  }

  private underRoof(s: number) { return s > 180 && s < 306; }

  private keepInRoad(p: THREE.Vector3, margin: number) {
    locate(p.x, p.z, this.t.i, _loc);
    const lim = HW - margin;
    if (Math.abs(_loc.d) > lim) {
      const o = TR[_loc.i], push = _loc.d - Math.sign(_loc.d) * lim;
      p.x -= o.rx * push; p.z -= o.rz * push;
    }
    p.y = Math.max(p.y, _loc.y + 0.75);
    if (this.underRoof(_loc.s)) p.y = Math.min(p.y, _loc.y + 8.2);
  }

  private chase(dt: number, far: boolean, lookBack: boolean) {
    const t = this.t;
    let target = t.h;
    if (t.speed > 8 && t.vf > 0) target = t.h + wrapAngle(Math.atan2(t.vx, t.vz) - t.h) * (t.drifting ? 0.58 : 0.72);
    this.yaw += wrapAngle(target - this.yaw) * (1 - Math.exp(-5.5 * dt));
    const yaw = lookBack ? this.yaw + Math.PI : this.yaw;
    const s = Math.sin(yaw), c = Math.cos(yaw), rx = -c, rz = s;
    const portrait = Math.max(0, 1 - camera.aspect);
    const dist = (far ? 9.6 : 6.5) + t.speed * 0.008 + (t.boosting ? 0.8 : 0) + portrait * 4;
    const off = 0.75 * (1 - portrait) * (far ? 0.3 : 1) + (t.drifting ? clamp(-t.slip * 2.2, -1.2, 1.2) : 0);
    _p.set(t.x - s * dist + rx * off, t.y + (far ? 3.8 : 2.35) + portrait * 1.6, t.z - c * dist + rz * off);
    const back = TR[idx(t.i - Math.round(dist / DS) * (lookBack ? -1 : 1))];
    const along = Math.abs(Math.cos(wrapAngle(this.yaw - TR[t.i].ang)));
    _p.y += (back.p.y - TR[t.i].p.y) * along * 0.75;
    this.keepInRoad(_p, 0.7);
    _l.set(t.x + s * 5 + rx * off * 0.45, t.y + 0.95, t.z + c * 5 + rz * off * 0.45);
  }

  update(dt: number, t: CamTarget, o: {
    view: 'attract' | 'intro' | 'race' | 'finish'; introU: number; lookBack: boolean; reduced: boolean; shakeOn: boolean;
    hood?: (p: THREE.Vector3, l: THREE.Vector3) => void; time: number;
  }) {
    this.t = t;
    let fov = 60;
    const portrait = Math.max(0, 1 - camera.aspect);
    const mode = o.view === 'finish' ? 3 : this.mode;
    if (o.view === 'attract') {
      const time = o.reduced ? 0 : o.time;
      // on wide screens the menu fills the left side, so aim left of the car to frame it on the right
      const side = camera.aspect > 1.2 ? 1 : 0;
      this.local(-1.4 + side * 1.2 + Math.sin(time * 0.21) * 1.0 + portrait, 2.2 + Math.sin(time * 0.31) * 0.3 + portrait * 2, -7.6 - portrait * 5, camPos);
      this.local(0.3 + side * 4.4, 1.0 - portrait * 0.4 - (1 - side) * 1.2, 6, camLook);
      this.keepInRoad(camPos, 0.5);
      this.yaw = t.h;
    } else if (o.view === 'intro' && !o.reduced) {
      const u = clamp(o.introU, 0, 1), e = u * u * (3 - 2 * u);
      const p = this.intro.getPoint(e), l = this.introLook.getPoint(e);
      this.local(p.x, p.y, p.z, camPos);
      this.local(l.x, l.y, l.z, camLook);
      this.keepInRoad(camPos, 0.5);
      this.yaw = t.h;
      fov = 58;
    } else if (mode === 0 || mode === 1 || o.view === 'intro') {
      this.chase(dt, mode === 1, o.lookBack);
      camPos.copy(_p); camLook.copy(_l);
      fov = o.reduced ? 62 : 58 + smooth(5, 75, t.speed) * 15 + (t.boosting ? 10 : 0);
    } else if (mode === 2 && o.hood) {
      o.hood(camPos, camLook);
      if (o.lookBack) { camLook.sub(camPos).multiplyScalar(-1).add(camPos); camPos.y += 0.4; }
      fov = o.reduced ? 68 : 66 + smooth(5, 75, t.speed) * 14 + (t.boosting ? 7 : 0);
    } else if (mode === 3) {
      const C = this.cine;
      C.t += dt;
      if (C.t > 4.6) { C.t = 0; C.shot = (C.shot + 1) % 5; C.fresh = true; }
      const u = C.t / 4.6;
      if (C.fresh) {
        C.fresh = false; C.side = Math.random() < 0.5 ? -1 : 1;
        surf(t.i + Math.round(clamp(t.speed * 2.1, 22, 110) / DS), C.side * (HW - 0.9), 1.3, C.fixed);
      }
      const sd = C.side;
      if (C.shot === 0) { this.local(sd * 6.4, 0.85, lerp(2.5, -2.5, u), camPos); this.local(0, 0.7, 0.4, camLook); this.keepInRoad(camPos, 0.5); fov = 48; }
      else if (C.shot === 1) { this.local(sd * lerp(4.6, 2.6, u), 1.15, lerp(8.5, 6.5, u), camPos); this.local(0, 0.65, 0, camLook); this.keepInRoad(camPos, 0.5); fov = 46; }
      else if (C.shot === 2) { this.local(sd * 9.5, 9.5, lerp(-9, -3, u), camPos); this.local(0, 0.4, 3, camLook); fov = 52; if (this.underRoof(t.s)) this.keepInRoad(camPos, 0.6); }
      else if (C.shot === 3) { camPos.copy(C.fixed); camLook.set(t.x, t.y + 0.7, t.z); fov = clamp(70 - camPos.distanceTo(camLook) * 0.5, 30, 62); }
      else { this.local(Math.sin(u * 2.4 + 0.5) * 7.5 * sd, 2.4, -Math.cos(u * 2.4 + 0.5) * 7.5, camPos); this.local(0, 0.8, 0.5, camLook); this.keepInRoad(camPos, 0.5); fov = 54; }
    } else {
      const roof = this.underRoof(t.s) || this.underRoof((t.s - 30 + TRACK_LEN) % TRACK_LEN);
      if (roof) { this.local(-2, 6.8, -15, _p); this.local(0, 0.5, 12, _l); this.keepInRoad(_p, 1); }
      else { this.local(-13, 33, -40, _p); this.local(0, 0, 24, _l); }
      const k = this.cine.fresh ? 1 : 1 - Math.exp(-3.2 * dt);
      this.cine.fresh = false;
      _p.x -= t.x; _p.y -= t.y; _p.z -= t.z; _l.x -= t.x; _l.y -= t.y; _l.z -= t.z;
      this.aerialOff.lerp(_p, k); this.aerialLook.lerp(_l, k);
      camPos.set(t.x, t.y, t.z).add(this.aerialOff);
      camLook.set(t.x, t.y, t.z).add(this.aerialLook);
      fov = 55;
    }

    // damped spring for impact kick
    this.kickV.addScaledVector(this.kick, -90 * dt).multiplyScalar(Math.exp(-9 * dt));
    this.kick.addScaledVector(this.kickV, dt);
    camera.position.copy(camPos);
    const shakeOn = o.shakeOn && !o.reduced;
    if (shakeOn) {
      camera.position.add(this.kick);
      const hum = o.view === 'race' && mode !== 4 ? Math.max(0, t.speed - 45) * 0.0009 + (t.boosting ? 0.04 : 0) : 0;
      const amp = this.shake + hum;
      if (amp > 0.001) {
        camera.position.x += (Math.random() - 0.5) * amp * 0.45;
        camera.position.y += (Math.random() - 0.5) * amp * 0.35;
        camera.position.z += (Math.random() - 0.5) * amp * 0.45;
      }
    }
    this.shake *= Math.exp(-6 * dt);
    camera.lookAt(camLook);
    this.roll = damp(this.roll, shakeOn && o.view === 'race' && mode < 3 ? clamp(t.slip * 0.09, -0.055, 0.055) : 0, 5, dt);
    camera.rotateZ(this.roll);
    fov += portrait * 24;
    camera.fov = damp(camera.fov, fov, 6, dt);
    camera.updateProjectionMatrix();
  }
}
