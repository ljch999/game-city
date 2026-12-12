import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { WORLD, POND } from './config.js';
import { heightAt } from './terrain.js';
import { seededRandom } from './noise.js';
import { swayify } from './sway.js';
import { grassTuftTexture } from './textures.js';

// The pond: a reflective water surface (planar reflections + animated
// normal map), colorful underwater plants, and sunny light shafts.

const NORMALS_URL = 'https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/waternormals.jpg';

function buildSurface(scene, isMobile) {
  const geo = new THREE.CircleGeometry(POND.waterRadius, 48);
  const normals = new THREE.TextureLoader().load(NORMALS_URL, (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  });
  const water = new Water(geo, {
    textureWidth: isMobile ? 256 : 512,
    textureHeight: isMobile ? 256 : 512,
    waterNormals: normals,
    sunDirection: new THREE.Vector3(0.5, 0.8, -0.2),
    sunColor: 0xfff0d8,
    waterColor: 0x0d5548,
    distortionScale: 2.4,
    fog: true,
    alpha: 0.7,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(POND.x, POND.waterY, POND.z);
  scene.add(water);

  // Seen from below while diving: a soft teal ceiling.
  const under = new THREE.Mesh(
    new THREE.CircleGeometry(POND.waterRadius, 32),
    new THREE.MeshBasicMaterial({
      color: 0x2a7a80, transparent: true, opacity: 0.3,
      side: THREE.BackSide, depthWrite: false,
    })
  );
  under.rotation.x = -Math.PI / 2;
  under.position.set(POND.x, POND.waterY - 0.02, POND.z);
  scene.add(under);
  return water;
}

function buildWaterPlants(scene) {
  const rng = seededRandom(4242);
  const geo = new THREE.PlaneGeometry(0.7, 1.7);
  geo.translate(0, 0.8, 0);
  const mat = swayify(
    new THREE.MeshStandardMaterial({
      map: grassTuftTexture(),
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.5,
      emissive: new THREE.Color(0x184038),
      emissiveIntensity: 0.5,
    }),
    { sway: 0.16, minY: 0, spanY: 1.5 }
  );
  const plants = new THREE.InstancedMesh(geo, mat, WORLD.waterPlantCount * 2);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const color = new THREE.Color();
  const palette = [0xd857c0, 0x4fd8c8, 0xe8a13f, 0x9a6ae8, 0x57d868, 0xe85757, 0x57b8e8];

  let pi = 0;
  let attempts = 0;
  while (pi < WORLD.waterPlantCount * 2 - 1 && attempts < WORLD.waterPlantCount * 20) {
    attempts++;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * POND.r * 0.88;
    const x = POND.x + Math.cos(a) * r;
    const z = POND.z + Math.sin(a) * r;
    const y = heightAt(x, z);
    if (POND.waterY - y < 0.9) continue;
    const sc = 0.9 + rng() * 1.5;
    // Keep every plant fully submerged: cap its height below the surface.
    const maxH = (POND.waterY - 0.25 - y) / 1.7;
    const scY = Math.min(sc, maxH);
    const yaw = rng() * Math.PI;
    color.setHex(palette[Math.floor(rng() * palette.length)]).multiplyScalar(0.9 + rng() * 0.4);
    for (const dy of [0, Math.PI / 2]) {
      eul.set(0, yaw + dy, 0);
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(eul), new THREE.Vector3(sc, scY, sc));
      plants.setMatrixAt(pi, m);
      plants.setColorAt(pi, color);
      pi++;
    }
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = pi; i < plants.count; i++) plants.setMatrixAt(i, zero);
  scene.add(plants);
}

// Soft volumetric-looking shafts: the surface fades out where it is seen
// edge-on and toward both ends, so a beam has no hard silhouette lines,
// just a bright core that dissolves into the air around it.
function shaftMaterial(strength) {
  return new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      varying float vY;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        vY = position.y;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying vec3 vN;
      varying vec3 vV;
      varying float vY;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float core = facing * facing;
        float ends = smoothstep(-11.0, -4.0, vY) * (1.0 - smoothstep(2.0, 10.5, vY));
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.82), core * ends * uStrength);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function buildLightShafts(scene) {
  const rng = seededRandom(777);
  const group = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.9, 2.6, 22, 10, 1, true);
  const clearingMat = shaftMaterial(0.05);
  const forestMat = shaftMaterial(0.07);
  for (let i = 0; i < 12; i++) {
    const inClearing = i < 3;
    const shaft = new THREE.Mesh(geo, inClearing ? clearingMat : forestMat);
    const a = rng() * Math.PI * 2;
    const r = inClearing ? rng() * POND.clearR * 0.8 : POND.clearR + 10 + rng() * 50;
    shaft.position.set(POND.x + Math.cos(a) * r, 9, POND.z + Math.sin(a) * r);
    shaft.rotation.z = 0.28;
    shaft.rotation.y = rng() * Math.PI;
    group.add(shaft);
  }
  scene.add(group);
  return group;
}

// Lily pads floating near the pond edge. Reeds are now real tussock plants
// grown by the foliage system, so only the pads live here.
function buildShoreline(scene) {
  const rng = seededRandom(3131);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  const padGeo = new THREE.CircleGeometry(0.42, 9);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.MeshStandardMaterial({ color: 0x2e5c30, roughness: 0.55 });
  const pads = new THREE.InstancedMesh(padGeo, padMat, 14);
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2;
    const r = POND.r * (0.45 + rng() * 0.45);
    m.makeScale(0.5 + rng() * 0.6, 1, 0.5 + rng() * 0.6);
    m.setPosition(POND.x + Math.cos(a) * r, POND.waterY + 0.03, POND.z + Math.sin(a) * r);
    pads.setMatrixAt(i, m);
    pads.setColorAt(i, color.setHex(0x3e7a38).multiplyScalar(0.8 + rng() * 0.5));
  }
  scene.add(pads);
}

export function createWater(scene, isMobile) {
  const water = buildSurface(scene, isMobile);
  buildWaterPlants(scene);
  buildShoreline(scene);
  const shafts = buildLightShafts(scene);
  return {
    surface: water,
    shafts,
    setSun(direction, color) {
      water.material.uniforms.sunDirection.value.copy(direction).normalize();
      water.material.uniforms.sunColor.value.set(color);
    },
    update(dt) {
      water.material.uniforms.time.value += dt * 0.5;
    },
  };
}
