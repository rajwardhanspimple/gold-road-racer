/** Three times of day for the same city. */
import * as THREE from 'three';
import { scene, sun, hemi, SUN_DIR, FOG_COLOR, renderer } from './world/ctx';
import { skyMat, buildSky } from './world/sky';
import { waterUniformsShared } from './world/water';
import { cityMats } from './world/city';
import { lanternMat, shafts } from './world/decor';
import { canvasTex } from './world/textures';
import { fx, C_SPRAY, C_MIST, C_SMOKE, C_DROP } from './world/fx';
import type { ThemeId } from './store';

interface Theme {
  sunDir: [number, number, number]; sun: number; sunI: number; hemiSky: number; hemiGround: number; hemiI: number;
  fog: number; fogD: number; zenith: number[]; horizon: number[]; cloudLit: number[]; cloudDark: number[]; skySun: number[];
  waterSky: number[]; waterSun: number[]; exposure: number; env: number; windows: number; lantern: number; shafts: boolean; stars: number; glow: number; bloom: number;
}

export const THEMES: Record<ThemeId, Theme> = {
  noon: {
    sunDir: [-0.42, 0.74, 0.5], sun: 0xffedcc, sunI: 4.1, hemiSky: 0xb0d0ff, hemiGround: 0x3c5848, hemiI: 0.85, fog: 0x8fb2c6, fogD: 0.00078,
    zenith: [0.055, 0.19, 0.5], horizon: [0.36, 0.57, 0.79], cloudLit: [1.18, 1.16, 1.12], cloudDark: [0.42, 0.5, 0.64], skySun: [1, 0.86, 0.62],
    waterSky: [0.09, 0.26, 0.55], waterSun: [1, 0.9, 0.7], exposure: 0.96, env: 0.66, windows: 0, lantern: 1, shafts: true, stars: 0, glow: 0.5, bloom: 0.32,
  },
  golden: {
    sunDir: [-0.62, 0.34, 0.6], sun: 0xffa552, sunI: 4.6, hemiSky: 0xffc7a8, hemiGround: 0x4a3a40, hemiI: 0.8, fog: 0xd9967a, fogD: 0.00095,
    zenith: [0.09, 0.12, 0.36], horizon: [1.0, 0.46, 0.22], cloudLit: [1.5, 0.82, 0.5], cloudDark: [0.36, 0.2, 0.34], skySun: [1.0, 0.55, 0.22],
    waterSky: [0.24, 0.16, 0.36], waterSun: [1.0, 0.6, 0.3], exposure: 1.0, env: 0.7, windows: 0.35, lantern: 2.2, shafts: false, stars: 0, glow: 0.8, bloom: 0.45,
  },
  dusk: {
    sunDir: [-0.42, 0.62, 0.5], sun: 0x8fa6ff, sunI: 1.5, hemiSky: 0x6a62c8, hemiGround: 0x241c3a, hemiI: 1.15, fog: 0x2e2a5a, fogD: 0.0012,
    zenith: [0.006, 0.008, 0.045], horizon: [0.3, 0.09, 0.36], cloudLit: [0.3, 0.16, 0.45], cloudDark: [0.03, 0.03, 0.1], skySun: [0.45, 0.5, 0.95],
    waterSky: [0.08, 0.05, 0.22], waterSun: [0.5, 0.6, 1.2], exposure: 1.12, env: 0.55, windows: 1.6, lantern: 6, shafts: false, stars: 1.6, glow: 0.16, bloom: 0.75,
  },
};

let windowTex: THREE.Texture[] | null = null;
function windows() {
  if (windowTex) return windowTex;
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  windowTex = [0, 1, 2, 3].map((kind) => canvasTex(512, 512, (g: CanvasRenderingContext2D) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    const cols = kind === 2 ? 16 : kind === 3 ? 10 : 8, cw = 512 / cols;
    for (let y = 0; y < 8; y++) for (let x = 0; x < cols; x++) {
      if (r() > 0.2) continue;
      g.fillStyle = ['#ffcf87', '#ffe9c0', '#7fe4ff', '#ff6fc0'][r() < 0.75 ? Math.floor(r() * 2) : 2 + Math.floor(r() * 2)];
      g.fillRect(x * cw + cw * 0.18, y * 64 + 14, cw * 0.6, 34);
    }
  }));
  return windowTex;
}

export let bloomStrength = 0.32;

export function applyTheme(id: ThemeId) {
  const t = THEMES[id];
  SUN_DIR.set(...t.sunDir).normalize();
  sun.color.setHex(t.sun); sun.intensity = t.sunI;
  hemi.color.setHex(t.hemiSky); hemi.groundColor.setHex(t.hemiGround); hemi.intensity = t.hemiI;
  FOG_COLOR.setHex(t.fog);
  scene.fog!.color.copy(FOG_COLOR);
  (scene.fog as THREE.FogExp2).density = t.fogD;
  waterUniformsShared.fogDen.value = t.fogD;
  const u = skyMat.uniforms;
  u.zenith.value.fromArray(t.zenith); u.horizon.value.fromArray(t.horizon); u.cloudLit.value.fromArray(t.cloudLit);
  u.cloudDark.value.fromArray(t.cloudDark); u.sunCol.value.fromArray(t.skySun); u.stars.value = t.stars;
  waterUniformsShared.skyTint.value.fromArray(t.waterSky);
  waterUniformsShared.sunTint.value.fromArray(t.waterSun);
  renderer.toneMappingExposure = t.exposure;
  buildSky();
  scene.environmentIntensity = t.env;
  cityMats.forEach((m: THREE.MeshStandardMaterial, i: number) => {
    const map = windows()[i < 4 ? i : (i - 4) % 4];
    if (!m.emissiveMap) { m.emissiveMap = map; m.needsUpdate = true; }
    m.emissive.setScalar(t.windows);
  });
  lanternMat.emissiveIntensity = t.lantern;
  for (const s of shafts as THREE.Mesh[]) s.visible = t.shafts;
  if (fx.sunGlow) { fx.sunGlow.material.opacity = t.glow; fx.sunGlow.material.color.setHex(id === 'dusk' ? 0x8090ff : 0xffffff); }
  // water and tyre smoke are unlit particles, so tint them to match the light
  const [r, g, b] = id === 'noon' ? [1, 1, 1] : id === 'golden' ? [1.02, 0.82, 0.68] : [0.34, 0.36, 0.62];
  C_SPRAY.setRGB(1.05 * r, 1.1 * g, 1.14 * b); C_MIST.setRGB(0.72 * r, 0.8 * g, 0.84 * b);
  C_SMOKE.setRGB(0.72 * r, 0.73 * g, 0.76 * b); C_DROP.setRGB(1.3 * r, 1.45 * g, 1.55 * b);
  bloomStrength = t.bloom;
}
