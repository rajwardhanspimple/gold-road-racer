/** Bloom + tone mapping + a final grade with speed blur, boost aberration, speed lines and damage vignette. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { renderer, scene, camera, timeU } from './world/ctx';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uBoost: { value: 0 }, uDamage: { value: 0 }, uFlash: { value: 0 },
    uSun: { value: new THREE.Vector2(0.5, 1.2) }, uAspect: { value: 1.7 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSpeed, uBoost, uDamage, uFlash, uTime, uAspect; uniform vec2 uSun; varying vec2 vUv;
    float hash(float n){ return fract(sin(n)*43758.5453); }
    void main(){
      vec2 uv = vUv;
      vec2 dir = uv - vec2(0.5,0.52);
      float edge = smoothstep(0.2,0.72,length(dir*vec2(1.0,0.85)));
      float amt = (uSpeed*0.075 + uBoost*0.03) * edge;
      vec3 col = vec3(0.0);
      if(amt > 0.0005){
        float jit = fract(sin(dot(uv, vec2(12.9898,78.233)))*43758.5453);
        for(int i=0;i<8;i++){ col += texture2D(tDiffuse, uv - dir*amt*((float(i)+jit)/8.0)).rgb; }
        col /= 8.0;
      } else col = texture2D(tDiffuse, uv).rgb;
      if(uBoost > 0.01){
        vec2 ab = dir * 0.012 * uBoost * edge;
        col.r = mix(col.r, texture2D(tDiffuse, uv - ab - dir*amt*0.5).r, 0.75);
        col.b = mix(col.b, texture2D(tDiffuse, uv + ab - dir*amt*0.5).b, 0.75);
      }
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(vec3(l), col, 1.14);
      col = mix(col, col*col*(3.0-2.0*col), 0.2);
      col += vec3(-0.008,0.006,0.012)*(1.0-l);
      float sd = distance(vec2(vUv.x*1.7, vUv.y), vec2(uSun.x*1.7, uSun.y));
      col += vec3(1.0,0.86,0.62) * exp(-sd*2.6) * 0.16 * (1.0 - col);
      // radial speed streaks
      vec2 p = vec2((vUv.x-0.5)*uAspect, vUv.y-0.52);
      float r = length(p), a = atan(p.y,p.x);
      float cell = floor(a*38.0);
      float streak = step(0.9, hash(cell + floor(uTime*18.0)*7.13)) * smoothstep(0.42,0.95,r) * (1.0 - abs(fract(a*38.0)-0.5)*2.0);
      col += vec3(0.75,0.9,1.0) * streak * (uBoost*0.55 + max(uSpeed-0.6,0.0)*0.3);
      vec2 q = vUv - 0.5;
      col *= 1.0 - dot(q,q)*0.42;
      col = mix(col, vec3(0.85,0.02,0.05), clamp(uDamage * smoothstep(0.14,0.5,dot(q,q)), 0.0, 0.65));
      col = mix(col, vec3(1.0), uFlash);
      gl_FragColor = vec4(col,1.0);
    }`,
};

export class Post {
  ok = false;
  composer!: EffectComposer;
  bloom!: UnrealBloomPass;
  grade!: ShaderPass;

  constructor() {
    try {
      const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(renderer, rt);
      this.composer.addPass(new RenderPass(scene, camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.32, 0.5, 1.15);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      this.composer.addPass(this.grade);
      this.ok = true;
    } catch (e) {
      console.warn('Post processing unavailable, rendering directly.', e);
    }
  }

  get uniforms() {
    this.grade.uniforms.uTime.value = timeU.value;
    return this.grade.uniforms;
  }
}
