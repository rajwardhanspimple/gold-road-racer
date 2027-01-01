// @ts-nocheck
/* Ported verbatim from the original Gold Road index.html (see scripts/port-world.cjs). */
import * as THREE from 'three';
import { $, V3, clamp, lerp, smooth, damp, wrapAngle, UP, mulberry, rnd, R, pick, reducedMotion, isTouch, canvas, renderer, MAX_ANISO, scene, FOG_COLOR, camera, SUN_DIR, sun, hemi, timeU } from './ctx';
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sunDir: { value: SUN_DIR }, fogCol: { value: FOG_COLOR },
    zenith: { value: new THREE.Vector3(0.055,0.19,0.50) }, horizon: { value: new THREE.Vector3(0.36,0.57,0.79) },
    cloudLit: { value: new THREE.Vector3(1.18,1.16,1.12) }, cloudDark: { value: new THREE.Vector3(0.42,0.50,0.64) },
    sunCol: { value: new THREE.Vector3(1.0,0.86,0.62) }, stars: { value: 0 } },
  vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform vec3 sunDir, fogCol, zenith, horizon, cloudLit, cloudDark, sunCol; uniform float stars; varying vec3 vD;
    float h(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
    float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.07+vec3(1.7,9.2,3.1); a*=0.52; } return s; }
    void main(){
      vec3 d = normalize(vD);
      float y = max(d.y, 0.0);
      vec3 col = mix(horizon, zenith, smoothstep(0.02,0.62,y));
      col = mix(fogCol*1.08, col, smoothstep(0.0,0.17,y));
      vec3 p = d / (y*0.9+0.22); p.y *= 1.6;
      float c = fbm(p*2.1);
      float cov = smoothstep(0.50,0.72,c) * smoothstep(0.015,0.09,y);
      float lit = fbm(p*2.1 + sunDir*0.16);
      vec3 cloud = mix(cloudLit, cloudDark, smoothstep(0.48,0.74,lit));
      col += stars * step(0.9965, h(floor(d*260.0))) * smoothstep(0.05,0.4,y);
      col = mix(col, cloud, cov*0.96);
      float s = max(dot(d,sunDir),0.0);
      col += sunCol*(pow(s,8.0)*0.18 + pow(s,160.0)*0.7) + vec3(1.0,0.95,0.85)*smoothstep(0.9993,0.9998,s)*14.0;
      if(d.y<0.0) col = mix(fogCol, vec3(0.03,0.16,0.14), smoothstep(0.0,-0.12,d.y));
      gl_FragColor = vec4(col,1.0);
    }`,
});
let cubeRT = null, envRT = null;
function buildSky() {
  const skyScene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), skyMat);
  skyScene.add(dome);
  if (!cubeRT) cubeRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(1, 500, cubeRT);
  cubeCam.update(renderer, skyScene);
  scene.background = cubeRT.texture;
  // environment for reflections: sky plus a ring of city blocks, greenery and blossom
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), skyMat));
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cols = [0x6b7076, 0x44505a, 0x8a8a84, 0x2f4a2a, 0xc01670, 0xd9a010];
  for (let i = 0; i < 70; i++) {
    const a = R(0, 6.28), d = R(30, 60);
    const col = cols[i % cols.length];
    const tall = i % 6 < 3;
    const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: col }));
    m.scale.set(R(4, 10), tall ? R(8, 26) : R(2, 6), R(4, 10));
    m.position.set(Math.cos(a) * d, m.scale.y / 2 - 4, Math.sin(a) * d);
    envScene.add(m);
  }
  const card = new THREE.Mesh(new THREE.PlaneGeometry(50, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5.4), side: THREE.DoubleSide }));
  card.position.set(0, 45, 0); card.rotation.x = Math.PI / 2; envScene.add(card);
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.66;
  pmrem.dispose();
}

export { skyMat, buildSky };
