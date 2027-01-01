// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
import { canvasTex, speckle, blot, roadTex, roadRough, concreteTex, leafTex, bougTex, greenTex, goldTex, hedgeTex, puffTex, flatPuffTex, dotTex } from './textures';
import { HW, TRACK_LEN, N, DS, TR, idx, idxAt, surf, locate, trackMinDist, sweep, addMesh, boxAt, sNorm, floodAt, leftWallAt, WALL_RUNS } from './track';
const waterNormalTex = (() => {
  const S = 256, waves = [];
  for (let i = 0; i < 28; i++) {
    const fx = Math.round(R(-9, 9)) || 1, fy = Math.round(R(-9, 9)) || 2;
    waves.push([fx, fy, R(0, 6.28), 1 / Math.pow(Math.hypot(fx, fy), 1.35)]);
  }
  return canvasTex(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let dx = 0, dy = 0;
      for (const [fx, fy, ph, a] of waves) {
        const c = Math.cos((x * fx + y * fy) / S * 6.28318 + ph) * a;
        dx += c * fx; dy += c * fy;
      }
      const o = (y * S + x) * 4;
      img.data[o] = clamp(128 + dx * 34, 0, 255);
      img.data[o + 1] = clamp(128 + dy * 34, 0, 255);
      img.data[o + 2] = 255; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { srgb: false });
})();

const reflection = {
  rt: new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType }),
  cam: new THREE.PerspectiveCamera(),
  matrix: new THREE.Matrix4(),
  planeY: 0.35,
  enabled: true,
};
const waterUniformsShared = {
  tRefl: { value: reflection.rt.texture },
  tNormal: { value: waterNormalTex },
  texMat: { value: reflection.matrix },
  time: timeU,
  sunDir: { value: SUN_DIR },
  fogCol: { value: FOG_COLOR },
  fogDen: { value: 0.00078 },
  useRefl: { value: 1 },
  skyTint: { value: new THREE.Vector3(0.09,0.26,0.55) },
  sunTint: { value: new THREE.Vector3(1.0,0.9,0.7) },
};
function makeWaterMat(overlay) {
  return new THREE.ShaderMaterial({
    uniforms: { ...waterUniformsShared },
    transparent: overlay, depthWrite: !overlay,
    polygonOffset: overlay, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    defines: overlay ? { OVERLAY: 1 } : {},
    vertexShader: `
      uniform mat4 texMat; varying vec3 vW; varying vec4 vR;
      #ifdef OVERLAY
        attribute float aFlood; varying float vF;
      #endif
      void main(){
        vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vR = texMat * w;
        #ifdef OVERLAY
          vF = aFlood;
        #endif
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform sampler2D tRefl, tNormal; uniform float time, fogDen, useRefl; uniform vec3 sunDir, fogCol, skyTint, sunTint;
      varying vec3 vW; varying vec4 vR;
      #ifdef OVERLAY
        varying float vF;
      #endif
      void main(){
        vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam/dist;
        vec2 p = vW.xz;
        vec2 n1 = texture2D(tNormal, p*0.045 + vec2(time*0.018, time*0.011)).xy*2.0-1.0;
        vec2 n2 = texture2D(tNormal, p*0.13 - vec2(time*0.031, -time*0.022)).xy*2.0-1.0;
        vec2 n3 = texture2D(tNormal, p*0.008 + vec2(time*0.004, 0.0)).xy*2.0-1.0;
        vec2 nn = n1*0.55 + n2*0.4 + n3*0.5;
        float flat_ = 1.0/(1.0 + dist*0.006);
        vec3 N = normalize(vec3(nn.x*0.22*flat_, 1.0, nn.y*0.22*flat_));
        vec3 Rd = reflect(-V, N); Rd.y = abs(Rd.y);
        vec3 skyCol = mix(fogCol, skyTint, smoothstep(0.0,0.5,Rd.y));
        vec3 refl = skyCol;
        if(useRefl > 0.5){
          vec2 uv = vR.xy/vR.w + nn*0.018*(0.35+flat_);
          refl = texture2D(tRefl, clamp(uv, 0.002, 0.998)).rgb;
        }
        float fres = 0.04 + 0.96*pow(1.0 - max(dot(V,N),0.0), 4.0);
        float spec = pow(max(dot(reflect(-sunDir,N),V),0.0), 260.0);
        #ifdef OVERLAY
          float patchy = smoothstep(-0.25, 0.45, n3.x + n3.y*0.6 + n1.x*0.18);
          vec3 body = vec3(0.022,0.085,0.078);
          float a = clamp(0.16 + fres*0.95 + patchy*0.3, 0.0, 0.9) * vF;
          vec3 col = mix(body, refl*vec3(0.9,1.0,0.98), clamp(fres*1.3 + patchy*0.38, 0.0, 1.0));
          col += sunTint*spec*2.5;
        #else
          vec3 body = vec3(0.004,0.095,0.066) * (0.85 + 0.3*n3.x);
          vec3 col = mix(body, refl*vec3(0.62,0.95,0.82), clamp(fres*1.25+0.14, 0.0, 0.92));
          col += sunTint*spec*3.5;
          float a = 1.0;
        #endif
        float f = 1.0 - exp(-fogDen*fogDen*dist*dist);
        col = mix(col, fogCol, f);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const waterMeshes = [];
function buildWater() {
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), makeWaterMat(false));
  scene.add(lake); waterMeshes.push(lake);
  // shallow flood sheet lying on the road itself
  const floodMat = makeWaterMat(true);
  const runs = [];
  let run = null;
  const start = idxAt(TRACK_LEN / 2);
  for (let j = 0; j <= N; j++) {
    const i = start + j;
    if (j < N && floodAt(i) > 0.001) { if (!run) run = { i0: i, count: 0 }; run.count++; }
    else if (run) { runs.push(run); run = null; }
  }
  for (const r of runs) {
    const g = sweep([[-HW, 0.035], [-3, 0.035], [3, 0.035], [HW, 0.035]], r.i0, r.count, { step: 1 });
    const P = g.attributes.position, fl = new Float32Array(P.count), rows = Math.ceil(r.count);
    for (let k = 0; k < 3; k++) for (let row = 0; row <= rows; row++) {
      const base = k * (rows + 1) * 2 + row * 2;
      const f = floodAt(r.i0 + Math.min(row, r.count));
      fl[base] = f; fl[base + 1] = f;
    }
    g.setAttribute('aFlood', new THREE.BufferAttribute(fl, 1));
    const m = addMesh(g, floodMat);
    m.renderOrder = 1; waterMeshes.push(m);
  }
}
const _rp = V3(), _rn = V3(0, 1, 0), _fw = V3(), _tg = V3(), _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4();
function renderReflection() {
  const h = reflection.planeY, vc = reflection.cam;
  camera.updateMatrixWorld();
  if (camera.position.y <= h + 0.05) return;
  camera.getWorldDirection(_fw);
  vc.position.set(camera.position.x, 2 * h - camera.position.y, camera.position.z);
  vc.up.set(0, 1, 0).applyQuaternion(camera.quaternion); vc.up.y *= -1;
  _tg.copy(camera.position).add(_fw); _tg.y = 2 * h - _tg.y;
  vc.lookAt(_tg);
  vc.far = camera.far; vc.updateMatrixWorld();
  vc.projectionMatrix.copy(camera.projectionMatrix);
  reflection.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  reflection.matrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
  // oblique near plane so nothing under the water leaks into the mirror
  _rp.set(0, h, 0);
  _plane.setFromNormalAndCoplanarPoint(_rn, _rp).applyMatrix4(vc.matrixWorldInverse);
  _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const e = vc.projectionMatrix.elements;
  _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _clip.multiplyScalar(2 / _clip.dot(_q));
  e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1 - 0.003; e[14] = _clip.w;
  for (const m of waterMeshes) m.visible = false;
  const prevShadow = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(reflection.rt);
  renderer.clear();
  renderer.render(scene, vc);
  renderer.setRenderTarget(null);
  renderer.shadowMap.autoUpdate = prevShadow;
  for (const m of waterMeshes) m.visible = true;
}

export { reflection, waterUniformsShared, waterMeshes, buildWater, renderReflection };
