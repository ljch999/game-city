import * as THREE from 'three';
import { WORLD, POND, VISTA } from './config.js';
import { fbm, smoothstep } from './noise.js';
import { bakeSurface } from './vendor/bake.js';
import { DIRT, LITTER, MACRO } from './vendor/groundTex.js';

// Terrain height is an analytic function so gameplay code (walking, swimming,
// planting) can sample it anywhere without raycasts.
export function heightAt(x, z) {
  const base =
    (fbm(x * 0.018 + 5, z * 0.018 + 5, 4) - 0.5) * 5.2 +
    (fbm(x * 0.09, z * 0.09, 2) - 0.5) * 0.9;
  const d = Math.hypot(x - POND.x, z - POND.z);
  const flatten = smoothstep(6, POND.rimR, d);
  let h = base * (0.25 + 0.75 * flatten);
  if (d < POND.r) {
    const t = d / POND.r;
    h -= POND.depth * (1 - t * t);
  }
  // Shoreline guarantee: inside the waterline the ground must sit below the
  // surface, whatever the terrain noise wants. Without this cap one high
  // stretch of bank let the flat water disc show above the ground when seen
  // edge-on. The cap only ever lowers ground, and releases over ~2 m so the
  // bank still rises naturally just past the water's edge.
  if (d < POND.r + 1.6) {
    h = Math.min(h, POND.waterY - 0.35 + 1.9 * smoothstep(POND.waterRadius + 0.3, POND.r + 1.6, d));
  }
  // And the complement: just outside the waterline the bank must clear the
  // surface, or the disc's rim floats over a hollow. A low feathered lip.
  const lip = smoothstep(POND.waterRadius + 0.05, POND.waterRadius + 0.5, d)
    * (1 - smoothstep(POND.r + 2, POND.r + 4, d));
  h = Math.max(h, POND.waterY + 0.16 - 3 * (1 - lip));
  const hd2 = (x - VISTA.x) ** 2 + (z - VISTA.z) ** 2;
  h += VISTA.height * Math.exp(-hd2 / (2 * VISTA.radius * VISTA.radius));
  return h;
}

export function waterDepthAt(x, z) {
  const d = Math.hypot(x - POND.x, z - POND.z);
  if (d > POND.r) return 0;
  return Math.max(0, POND.waterY - heightAt(x, z));
}

export function inVistaCorridor(x, z) {
  const inBand = Math.abs(z - POND.z - 2) < VISTA.corridorHalfWidth;
  return inBand && x > VISTA.x - VISTA.radius && x < POND.x;
}

export function inOpenArea(x, z, margin = 0) {
  if (Math.hypot(x - POND.x, z - POND.z) < POND.clearR + margin) return true;
  if (Math.hypot(x - VISTA.x, z - VISTA.z) < VISTA.radius + margin) return true;
  return inVistaCorridor(x, z);
}

// What the player is stepping on, for footstep audio.
export function surfaceAt(x, z, snowy) {
  const d = Math.hypot(x - POND.x, z - POND.z);
  if (d < POND.r && heightAt(x, z) < POND.waterY + 0.15) return 'water';
  if (snowy) return 'snow';
  if (d < POND.mudR) return 'mud';
  if (inOpenArea(x, z)) return 'grass';
  return fbm(x * 0.11 + 9, z * 0.11 + 9, 2) > 0.55 ? 'dirt' : 'leaves';
}

/* The ground material: baked leaf-litter and trail-dirt PBR sets blended by
 * analytic zone masks (mud ring and sandy bed around the pond, moss-green
 * lift in the light wells), with a macro map breaking the tile repeat. */
const GROUND_DECL = /* glsl */ `
uniform sampler2D uDirtMap;
uniform sampler2D uDirtOrm;
uniform sampler2D uMacroMap;
uniform vec2 uPondXZ;
uniform vec2 uVistaXZ;
uniform vec4 uPondP;    // r, mudR, clearR, waterY
uniform float uVistaR;
uniform vec4 uCorr;     // zCenter, halfWidth, x0, x1
uniform float uSnow;
varying vec3 vTerraWorld;
float tMudG = 0.0;
float tSandG = 0.0;
float sstep2(float e0, float e1, float x){
  float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
float openMask(vec2 w){
  float m = sstep2(uPondP.z + 4.0, uPondP.z - 4.0, distance(w, uPondXZ));
  m = max(m, sstep2(uVistaR + 4.0, uVistaR - 4.0, distance(w, uVistaXZ)));
  float band = sstep2(uCorr.y + 3.0, uCorr.y - 3.0, abs(w.y - uCorr.x));
  float xin = sstep2(uCorr.z - 4.0, uCorr.z + 4.0, w.x)
            * sstep2(uCorr.w + 4.0, uCorr.w - 4.0, w.x);
  return max(m, band * xin);
}
vec3 srgb2lin(vec3 c){ return pow(c, vec3(2.2)); }
`;

const GROUND_MAP = /* glsl */ `
{
  vec2 wxz = vTerraWorld.xz;
  float pondD = distance(wxz, uPondXZ);
  tMudG = sstep2(uPondP.y + 2.0, uPondP.x + 1.0, pondD);
  tSandG = sstep2(uPondP.x + 1.2, uPondP.x - 1.8, pondD)
         * sstep2(uPondP.w + 0.7, uPondP.w + 0.15, vTerraWorld.y);
  tMudG = max(tMudG, tSandG);
  vec4 lit = texture2D(map, vMapUv);
  lit.rgb *= 0.56;
  vec3 dirt = srgb2lin(texture2D(uDirtMap, vMapUv).rgb);
  vec3 alb = mix(lit.rgb, dirt, tMudG);
  float sandLum = dot(dirt, vec3(0.4, 0.4, 0.2));
  alb = mix(alb, vec3(0.310, 0.262, 0.168) * (0.5 + 1.6 * sandLum), tSandG);
  float openM = openMask(wxz);
  alb = mix(alb, alb * vec3(0.80, 1.07, 0.58), openM * 0.35);
  vec3 mac = texture2D(uMacroMap, wxz / 170.0).rgb;
  alb *= 0.85 + 0.30 * mac.r;
  alb = mix(alb, vec3(0.780, 0.805, 0.840), uSnow * (1.0 - tSandG));
  diffuseColor = vec4(alb, 1.0);
}
`;

export function createTerrain(scene, renderer) {
  const geo = new THREE.PlaneGeometry(WORLD.size, WORLD.size, WORLD.segments, WORLD.segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  }
  geo.computeVertexNormals();

  const repeat = WORLD.size / 3.2; // 3.2 m litter tiles: hand-sized leaves
  const litter = bakeSurface(renderer, LITTER, { size: 1024, repeat, normalStrength: 2.4 });
  const dirt = bakeSurface(renderer, DIRT, { size: 1024, repeat, normalStrength: 2.2 });
  const macro = bakeSurface(renderer, MACRO, { size: 512, normal: false, orm: false });
  macro.map.wrapS = macro.map.wrapT = THREE.RepeatWrapping;

  const uniforms = {
    uDirtMap: { value: dirt.map },
    uDirtOrm: { value: dirt.ormMap },
    uMacroMap: { value: macro.map },
    uPondXZ: { value: new THREE.Vector2(POND.x, POND.z) },
    uVistaXZ: { value: new THREE.Vector2(VISTA.x, VISTA.z) },
    uPondP: { value: new THREE.Vector4(POND.r, POND.mudR, POND.clearR, POND.waterY) },
    uVistaR: { value: VISTA.radius },
    uCorr: { value: new THREE.Vector4(POND.z + 2, VISTA.corridorHalfWidth, VISTA.x - VISTA.radius, POND.x) },
    uSnow: { value: 0 },
  };

  const mat = new THREE.MeshStandardMaterial({
    map: litter.map,
    normalMap: litter.normalMap,
    roughnessMap: litter.ormMap,
    aoMap: litter.ormMap,
    aoMapIntensity: 0.85,
    roughness: 1,
    metalness: 0,
    normalScale: new THREE.Vector2(1.45, 1.45),
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vTerraWorld;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvTerraWorld = position;'
    );
    shader.fragmentShader = GROUND_DECL + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', GROUND_MAP)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 ormBlend = mix(texture2D(roughnessMap, vRoughnessMapUv),
                              texture2D(uDirtOrm, vRoughnessMapUv), tMudG);
          roughnessFactor *= ormBlend.g;
          roughnessFactor = mix(roughnessFactor, 0.92, uSnow);
        #endif
      `);
  };
  mat.customProgramCacheKey = () => 'forest-ground';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);

  return {
    mesh,
    setSnowAmount(a) { uniforms.uSnow.value = Math.min(1, Math.max(0, a)); },
  };
}
