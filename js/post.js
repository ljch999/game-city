import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Post chain: subtle bloom (skipped on touch devices for performance) and a
// grade pass with gentle contrast, saturation, and vignette. The grade runs
// before OutputPass so it operates on linear HDR values.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.13 },
    uSaturation: { value: 1.07 },
    uContrast: { value: 1.045 },
    uLift: { value: new THREE.Vector3(0.010, 0.014, 0.010) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uSaturation;
    uniform float uContrast;
    uniform vec3 uLift;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = (c.rgb - 0.5 * vec3(0.18)) * uContrast + 0.5 * vec3(0.18) + uLift;
      float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(luma), c.rgb, uSaturation);
      float r = distance(vUv, vec2(0.5)) * 1.414;
      c.rgb *= 1.0 - uVignette * smoothstep(0.72, 1.18, r);
      gl_FragColor = c;
    }
  `,
};

export function createPost(renderer, scene, camera, isTouch) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  let bloom = null;
  if (!isTouch) {
    bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight), 0.16, 0.7, 0.86);
    composer.addPass(bloom);
  }
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());

  return {
    composer,
    grade,
    bloom,
    render() { composer.render(); },
    setSize(w, h) {
      composer.setSize(w, h);
      if (bloom) bloom.setSize(w, h);
    },
  };
}
