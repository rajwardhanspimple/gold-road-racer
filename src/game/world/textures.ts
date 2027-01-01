// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
function canvasTex(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = MAX_ANISO;
  return t;
}
function speckle(g, w, h, n, colors, s0 = 1, s1 = 3, a = 1) {
  g.globalAlpha = a;
  for (let i = 0; i < n; i++) {
    g.fillStyle = pick(colors);
    const s = R(s0, s1);
    g.fillRect(R(0, w), R(0, h), s, s);
  }
  g.globalAlpha = 1;
}
function blot(g, x, y, r, color, alpha) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${color},${alpha})`);
  gr.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/* road: u across the full width, v = 24 m of length */
const roadTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#53565d'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 26000, ['#4a4c52', '#777a7f', '#55575d', '#86888b'], 1, 3, 0.55);
  for (let i = 0; i < 40; i++) blot(g, R(0, w), R(60, h - 60), R(30, 60), '25,28,34', R(0.1, 0.3));
  for (let i = 0; i < 18; i++) blot(g, R(0, w), R(60, h - 60), R(20, 55), '170,165,150', R(0.05, 0.14));
  // tyre-polished lanes
  for (const u of [0.2, 0.32, 0.45, 0.55, 0.68, 0.8]) {
    const gr = g.createLinearGradient(u * w - 26, 0, u * w + 26, 0);
    gr.addColorStop(0, 'rgba(30,32,38,0)'); gr.addColorStop(0.5, 'rgba(30,32,38,.18)'); gr.addColorStop(1, 'rgba(30,32,38,0)');
    g.fillStyle = gr; g.fillRect(u * w - 26, 0, 52, h);
  }
  // cracks
  g.strokeStyle = 'rgba(20,20,24,.28)'; g.lineWidth = 1;
  for (let i = 0; i < 18; i++) {
    let x = R(0, w), y = R(80, h - 80);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 7; k++) { x += R(-18, 18); y += R(-10, 12); g.lineTo(x, y); }
    g.stroke();
  }
  // markings
  g.fillStyle = '#e8e8e2';
  g.fillRect(w * 0.055, 0, 12, h); g.fillRect(w * 0.945 - 12, 0, 12, h);
  for (const u of [0.36, 0.64]) { g.fillRect(u * w - 6, 40, 12, 250); g.fillRect(u * w - 6, 552, 12, 250); }
  speckle(g, w, h, 5000, ['#53565d'], 1, 4, 0.8);
  // dappled leaf shade drifting in from the verges
  for (let c = 0; c < 11; c++) {
    const cx = rnd() < 0.6 ? R(0, w * 0.35) : R(w * 0.65, w), cy = R(90, h - 90);
    for (let i = 0; i < 70; i++) blot(g, cx + R(-120, 120), cy + R(-70, 70), R(7, 22), '8,14,30', R(0.12, 0.34));
  }
  // fallen petals & leaves near the edges
  for (let i = 0; i < 420; i++) {
    const side = rnd() < 0.5;
    const x = side ? Math.pow(rnd(), 2.2) * 190 : w - Math.pow(rnd(), 2.2) * 190;
    g.fillStyle = pick(['#e0258a', '#ff4aa8', '#c4166f', '#e0258a', '#d9a82c']);
    g.save(); g.translate(x, R(0, h)); g.rotate(R(0, 6.3)); g.beginPath(); g.ellipse(0, 0, R(3, 7), R(2, 4), 0, 0, 6.3); g.fill(); g.restore();
  }
});
const roadRough = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = 'rgb(175,175,175)'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) blot(g, R(0, w), R(40, h - 40), R(16, 40), '40,40,40', R(0.5, 0.95));
  speckle(g, w, h, 6000, ['#999', '#ccc', '#777'], 1, 3, 0.5);
}, { srgb: false });

const concreteTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#b4b1a7'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 9000, ['#8d8b83', '#cbc8bd', '#a19e95'], 1, 3, 0.6);
  for (let i = 0; i < 70; i++) {
    const x = R(0, w), len = R(40, 260);
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, 'rgba(50,48,40,.38)'); gr.addColorStop(1, 'rgba(50,48,40,0)');
    g.save(); g.translate(x, R(0, h * 0.4)); g.fillStyle = gr; g.fillRect(0, 0, R(3, 12), len); g.restore();
  }
  for (let i = 0; i < 24; i++) blot(g, R(0, w), R(0, h), R(14, 50), '70,95,45', R(0.12, 0.3));
  g.fillStyle = 'rgba(60,60,55,.5)';
  for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 3, h);
});

/* foliage cards (transparent) */
function leafTex(colors, centers, n, rx, ry) {
  return canvasTex(256, 256, (g) => {
    for (let i = 0; i < n; i++) {
      const a = R(0, 6.28), d = Math.sqrt(rnd()) * 104;
      const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
      g.save(); g.translate(x, y); g.rotate(R(0, 6.3));
      g.fillStyle = pick(colors);
      g.beginPath(); g.ellipse(0, 0, R(rx * 0.7, rx * 1.25), R(ry * 0.7, ry * 1.2), 0, 0, 6.3); g.fill();
      g.strokeStyle = 'rgba(60,0,30,.28)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-rx * 0.8, 0); g.lineTo(rx * 0.8, 0); g.stroke();
      g.restore();
      if (centers && rnd() < 0.22) { g.fillStyle = centers; g.beginPath(); g.arc(x, y, 2.6, 0, 6.3); g.fill(); }
    }
  }, { repeat: false });
}
const bougTex = leafTex(['#f0128c', '#ff2f9f', '#d30a74', '#ff55b4', '#b80866', '#f5178f'], '#ffe9a0', 150, 15, 10);
const greenTex = leafTex(['#4f8a2c', '#6aa336', '#34691f', '#83b541', '#2a5a22'], null, 150, 16, 9);
const goldTex = leafTex(['#ffd21f', '#f7bd0c', '#ffe14d', '#e8a608', '#fbd030'], null, 170, 14, 11);

/* hedge backing: dense leaves with blossom drifts */
const hedgeTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#2c4f1e'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = pick(['#3d6b24', '#5a8c30', '#254618', '#6d9d38', '#1c3814']);
    g.save(); g.translate(R(0, w), R(0, h)); g.rotate(R(0, 6.3)); g.beginPath(); g.ellipse(0, 0, R(5, 11), R(3, 6), 0, 0, 6.3); g.fill(); g.restore();
  }
  for (let k = 0; k < 62; k++) {
    const cx = R(0, w), cy = R(0, h);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = pick(['#e3137f', '#ff339c', '#b90c68', '#ff5cb6']);
      g.beginPath(); g.ellipse(cx + R(-34, 34), cy + R(-26, 40), R(3, 7), R(2, 5), R(0, 3), 0, 6.3); g.fill();
    }
  }
});

/* granular puff sprite: a soft core broken up by hundreds of droplets */
const puffTex = canvasTex(128, 128, (g) => {
  blot(g, 64, 64, 56, '255,255,255', 0.26);
  for (let i = 0; i < 34; i++) {
    const a = R(0, 6.28), d = R(0, 40);
    blot(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, R(5, 17), '255,255,255', R(0.12, 0.5));
  }
  for (let i = 0; i < 420; i++) {
    const a = R(0, 6.28), d = Math.pow(rnd(), 0.7) * 58;
    g.fillStyle = `rgba(255,255,255,${R(0.25, 1) * (1 - d / 70)})`;
    g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, R(0.5, 2.1), 0, 6.3); g.fill();
  }
}, { repeat: false });
const flatPuffTex = canvasTex(128, 128, (g) => {
  blot(g, 64, 64, 60, '255,255,255', 0.5);
  for (let i = 0; i < 30; i++) { const a = R(0, 6.28), d = R(0, 36); blot(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, R(8, 24), '255,255,255', R(0.1, 0.35)); }
}, { repeat: false });
const dotTex = canvasTex(32, 32, (g) => { blot(g, 16, 16, 15, '255,255,255', 1); blot(g, 16, 16, 7, '255,255,255', 1); }, { repeat: false });

export { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex };
