import * as THREE from 'three';

// Shared wind-sway vertex shader injection. Every foliage material registers
// here; main.js updates one set of values per frame (time, wind, player pos).
// Plants near the player get pushed aside, so walking visibly moves leaves.

const registry = [];

const DECLARATIONS = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec3 uPlayer;
uniform float uSway;
uniform float uMinY;
uniform float uSpanY;
uniform float uPushRadius;
uniform float uPushAmp;
#include <common>
`;

const VERTEX_CODE = /* glsl */ `
vec3 transformed = vec3(position);
vec3 fwWorld = transformed;
#ifdef USE_INSTANCING
fwWorld = (instanceMatrix * vec4(position, 1.0)).xyz;
#endif
float fwWeight = clamp((transformed.y - uMinY) / max(uSpanY, 0.001), 0.0, 1.0);
vec2 fwOff = vec2(
  sin(uTime * 1.35 + fwWorld.x * 0.35 + fwWorld.z * 0.45),
  cos(uTime * 1.05 + fwWorld.z * 0.5 + fwWorld.x * 0.3)
) * (uSway * (0.35 + 0.65 * uWind)) * fwWeight;
fwOff += vec2(sin(uTime * 3.7 + fwWorld.x * 1.7), cos(uTime * 3.1 + fwWorld.z * 1.9))
  * uSway * 0.18 * uWind * fwWeight;
if (uPushRadius > 0.0) {
  vec2 fwD = fwWorld.xz - uPlayer.xz;
  float fwDist = length(fwD);
  float fwP = max(0.0, 1.0 - fwDist / uPushRadius);
  fwP *= max(0.0, 1.0 - abs(uPlayer.y - 1.4 - fwWorld.y) / 2.5);
  fwOff += (fwD / max(fwDist, 0.001)) * fwP * uPushAmp;
}
transformed.xz += fwOff;
`;

export function swayify(material, { sway = 0.1, minY = 0, spanY = 1, pushRadius = 0, pushAmp = 0 } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.5 },
    uPlayer: { value: new THREE.Vector3() },
    uSway: { value: sway },
    uMinY: { value: minY },
    uSpanY: { value: spanY },
    uPushRadius: { value: pushRadius },
    uPushAmp: { value: pushAmp },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', DECLARATIONS)
      .replace('#include <begin_vertex>', VERTEX_CODE);
    // Foliage cards use up-pointing normals; keep them up on back faces too,
    // otherwise double-sided cards light as black when seen from behind.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, '')
    );
  };
  registry.push(uniforms);
  return material;
}

export function updateSway(time, wind, playerPos) {
  for (const u of registry) {
    u.uTime.value = time;
    u.uWind.value = wind;
    u.uPlayer.value.copy(playerPos);
  }
}
