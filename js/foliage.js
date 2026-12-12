/* Vegetation for the forest walk: materials, placement and instancing.
 *
 * The material system (wind, leaf transmission, senescence, abaxial tint,
 * LOD damping) and the plant geometry builders are ported from Prasenjit's
 * MIT-licensed jungle-trail (github.com/StarKnightt/jungle-trail), adapted
 * to this project's pond-and-clearing world. See js/vendor/LICENSE-jungle-trail.
 */
import * as THREE from 'three';
import { bakeImage, bakeSurface } from './vendor/bake.js';
import { LEAF_FRAG, BARK } from './vendor/plantTex.js';
import {
  makeRng, fern, broadleaf, palm, sprig, tussock, vine, tree, canopyPatch,
  thicket, sapling, log, deadVine, litterMat,
} from './vendor/plants.js';
import { WORLD, POND, VISTA } from './config.js';
import { heightAt, inOpenArea } from './terrain.js';

const ATLAS_PX = 2048;

/* Per-species bucket size, cull radius, casting, and variant count.
 * Same trade-offs as the source project: tiles small enough to cull, cull
 * radii set to what the fog lets through, shadows only where identifiable. */
const SPECIES_LOD = {
  tree:      { tile: 64, cull: 110, cast: true,  v: 4 },
  canopy:    { tile: 48, cull: 72,  cast: false, v: 3 },
  canopy2:   { tile: 48, cull: 82,  cast: false, v: 3 },
  subcanopy: { tile: 48, cull: 64,  cast: false, v: 3 },
  vine:      { tile: 64, cull: 70,  cast: false, v: 3 },
  palm:      { tile: 40, cull: 74,  cast: true,  v: 4, near: 26 },
  broadleaf: { tile: 28, cull: 54,  cast: true,  v: 5, near: 24 },
  fern:      { tile: 26, cull: 50,  cast: true,  v: 5, near: 24 },
  tussock:   { tile: 40, cull: 38,  cast: false, v: 4 },
  sprig:     { tile: 40, cull: 32,  cast: false, v: 3 },
  thicket:   { tile: 64, cull: 130, cast: false, v: 3, shade: 0.74 },
  sapling:   { tile: 32, cull: 58,  cast: true,  v: 4, near: 26 },
  litterMat: { tile: 24, cull: 34,  cast: false, v: 4, near: 17 },
  log:       { tile: 32, cull: 48,  cast: true,  v: 4, near: 26 },
  deadVine:  { tile: 64, cull: 66,  cast: false, v: 3 },
};

/* Vertex-stage wind plus the thin-geometry width floor. World-space so a
 * gust visibly travels; amplitude goes as flex squared like a cantilever. */
const WIND_GLSL = /* glsl */ `
attribute float aFlex;
attribute float aDead;
attribute vec3 aRib;
attribute vec2 aSurf;
varying float vDead;
varying vec2 vSurf;
varying vec3 vFwWorld;
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
uniform float uRibMin;
uniform float uProj;

vec3 windOffset(vec3 wp, float flex){
  float ph = wp.x * 0.24 + wp.z * 0.31;
  float gust = 0.5 + 0.5 * sin(uTime * 0.21 - wp.x * 0.030 - wp.z * 0.024);
  gust *= gust;
  float sway = sin(uTime * 0.95 + ph) * 0.60
             + sin(uTime * 2.13 + ph * 1.7) * 0.26
             + sin(uTime * 4.60 + ph * 3.1) * 0.11;
  float amp = flex * flex * uWind * (0.22 + 0.90 * gust);
  vec3 o = vec3(uWindDir.x, 0.0, uWindDir.y) * sway * amp;
  o.y -= abs(sway) * amp * 0.30;
  return o;
}

vec3 widenThin(vec3 wp, vec3 rib){
  if(uRibMin <= 0.0) return wp;
  vec3 off = wp - rib;
  float w = length(off);
  if(w < 1e-5) return wp;
  float need = uRibMin * distance(cameraPosition, rib) / uProj;
  return rib + off * clamp(need / w, 1.0, 2.4);
}
`;

const PROJECT_WIND = /* glsl */ `
vDead = aDead;
vSurf = aSurf;
vec4 mvPosition = vec4( transformed, 1.0 );
vec4 ribPosition = vec4( aRib, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  ribPosition = instanceMatrix * ribPosition;
#endif
vec4 wPos = modelMatrix * mvPosition;
wPos.xyz = widenThin( wPos.xyz, ( modelMatrix * ribPosition ).xyz );
wPos.xyz += windOffset( wPos.xyz, aFlex );
vFwWorld = wPos.xyz;
mvPosition = viewMatrix * wPos;
gl_Position = projectionMatrix * mvPosition;
`;

const TRANS_GLSL = /* glsl */ `
uniform vec3 uSunView;
uniform vec3 uSunColor;
uniform float uTrans;
uniform vec3 uSkyColor;
uniform float uAtlasPx;
varying float vDead;
varying vec2 vSurf;
varying vec3 vFwWorld;
`;

/* Senescence ramp: green, dusty ochre, tan, near-black. */
const DEAD_APPLY = /* glsl */ `
if( vDead > 0.001 ){
  float d = clamp( vDead, 0.0, 1.0 );
  float lum = dot( diffuseColor.rgb, vec3( 0.35, 0.5, 0.15 ) );
  vec3 yellow = vec3( 0.278, 0.240, 0.112 ) * ( 0.55 + 1.05 * lum );
  vec3 tan    = vec3( 0.178, 0.132, 0.078 ) * ( 0.55 + 1.05 * lum );
  vec3 rot    = vec3( 0.092, 0.076, 0.054 ) * ( 0.55 + 1.05 * lum );
  vec3 dcol = d < 0.45 ? mix( diffuseColor.rgb, yellow, d / 0.45 )
            : d < 0.78 ? mix( yellow, tan, ( d - 0.45 ) / 0.33 )
                       : mix( tan, rot, ( d - 0.78 ) / 0.22 );
  diffuseColor.rgb = dcol;
}
diffuseColor.rgb *= mix( 1.0, vSurf.x, 0.45 );
`;

/* Leaf undersides: glaucous bloom, pale green, or rufous felt, per leaf. */
const ABAXIAL = /* glsl */ `
if( !gl_FrontFacing ){
  float lid = vSurf.y;
  float alum = dot( diffuseColor.rgb, vec3( 0.34, 0.50, 0.16 ) );
  vec3 glaucous = vec3( 0.112, 0.142, 0.118 );
  vec3 paleGreen = vec3( 0.144, 0.166, 0.086 );
  vec3 rufous = vec3( 0.132, 0.090, 0.056 );
  vec3 ab = lid < 0.44 ? mix( glaucous, paleGreen, lid / 0.44 )
          : lid < 0.78 ? paleGreen
                       : mix( paleGreen, rufous, ( lid - 0.78 ) / 0.22 );
  float abK = ( 0.52 + 0.30 * sin( lid * 17.3 ) * sin( lid * 4.1 ) )
            * ( 1.0 - clamp( vDead * 1.6, 0.0, 1.0 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, ab * ( 0.60 + 1.05 * alum ), abK );
}
`;

/* Mip-driven damping: dilate alpha, flatten normals, raise roughness with
 * minification so the mid distance stays a surface instead of a sparkle. */
const LOD_DAMP = /* glsl */ `
vec2 fw = fwidth( vMapUv ) * uAtlasPx;
vFar = clamp( ( log2( max( max( fw.x, fw.y ), 1.0 ) ) - 0.8 ) / 2.4, 0.0, 1.0 );
diffuseColor.a = mix( diffuseColor.a,
                      smoothstep( 0.06, 0.26, diffuseColor.a ), vFar );
`;

/* Subsurface transmission, gated on an analytic canopy-gap mask so backlit
 * leaves glow under holes in the roof and stay dark under closed crown.
 * The gap phase matches the canopy placement below, so the glow and the
 * actual holes in the roof roughly agree. */
const TRANS_APPLY = /* glsl */ `
{
  vec3 Nv = normalize( normal );
  vec3 Vv = normalize( vViewPosition );
  vec3 Hs = normalize( uSunView + Nv * 0.60 );
  float I = pow( clamp( dot( Vv, -Hs ), 0.0, 1.0 ), 3.2 );
  float fwGap = abs( sin( vFwWorld.x * 0.058 ) * cos( vFwWorld.z * 0.046 )
              + 0.55 * sin( vFwWorld.x * 0.023 + vFwWorld.z * 0.019 ) );
  float fwMask = smoothstep( 0.35, 0.95, fwGap );
  vec3 through = uSunColor * I * uTrans * mix( 0.22, 1.0, fwMask );
  through += uSkyColor * 0.25;
  vec3 lam = diffuseColor.rgb;
  vec3 filt = lam * lam / max( dot( lam, vec3( 0.34, 0.50, 0.16 ) ), 1e-3 );
  reflectedLight.indirectDiffuse += through * vLeafTrans * filt * 2.0;
}
`;

/* Bark extras that depend on where you are on the tree: moss low down,
 * pale sapwood where bark is lost, contact occlusion at the litter line. */
const WOOD_APPLY = /* glsl */ `
{
  float lum = dot( diffuseColor.rgb, vec3( 0.34, 0.50, 0.16 ) );
  float moss = max( 0.0, vSurf.y );
  float rot  = max( 0.0, -vSurf.y );
  diffuseColor.rgb = mix( diffuseColor.rgb,
                          vec3( 0.150, 0.208, 0.086 ) * ( 0.80 + 1.1 * lum ),
                          moss * 0.62 );
  diffuseColor.rgb = mix( diffuseColor.rgb,
                          vec3( 0.186, 0.150, 0.100 ) * ( 0.60 + 1.5 * lum ),
                          rot * 0.85 );
  diffuseColor.rgb *= mix( 1.0, vSurf.x, 0.28 );
}
`;

function patchWind(mat, uniforms, { transmission = false, wood = false } = {}) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = WIND_GLSL + shader.vertexShader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <project_vertex>', PROJECT_WIND)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = wPos;');

    if (transmission) {
      shader.fragmentShader = TRANS_GLSL
        + 'float vLeafTrans = 0.0;\nfloat vFar = 0.0;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>',
                 '#include <map_fragment>\n' + LOD_DAMP + DEAD_APPLY + ABAXIAL)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          float roughnessFactor = roughness;
          #ifdef USE_ROUGHNESSMAP
            vec4 auxTexel = texture2D( roughnessMap, vRoughnessMapUv );
            roughnessFactor *= auxTexel.g;
            vLeafTrans = auxTexel.r;
          #endif
          roughnessFactor = mix( roughnessFactor, 0.97, vDead * 0.9 );
          roughnessFactor = mix( roughnessFactor, 0.94, vFar );
          vLeafTrans *= 1.0 - 0.72 * vDead;
          vLeafTrans *= 0.55 + 0.90 * vSurf.y;
          if( !gl_FrontFacing ){
            roughnessFactor = mix( roughnessFactor, 0.95, 0.75 );
            vLeafTrans *= 1.0 - 0.55 * smoothstep( 0.70, 1.0, vSurf.y );
          }
        `)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          #include <normal_fragment_maps>
          normal = normalize( mix( normal, nonPerturbedNormal, vFar * 0.92 ) );
        `)
        .replace('#include <lights_fragment_end>',
                 '#include <lights_fragment_end>\n' + TRANS_APPLY);
    }

    if (wood) {
      shader.fragmentShader = 'varying vec2 vSurf;\nvarying float vDead;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + WOOD_APPLY)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          #include <roughnessmap_fragment>
          roughnessFactor = mix( roughnessFactor, 1.0, max( 0.0, vSurf.y ) * 0.9 );
        `)
        .replace('#include <lights_fragment_end>', /* glsl */ `
          #include <lights_fragment_end>
          reflectedLight.indirectDiffuse *= mix( 1.0, vSurf.x, 0.55 );
        `);
    }
  };
  mat.customProgramCacheKey = () => (transmission ? 'leafwind' : wood ? 'woodwind' : 'plainwind');
  return mat;
}

const UP = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const M = () => new THREE.Matrix4();

function stand(c, conform, tilt) {
  _n.set(c.nx, c.ny, c.nz).lerp(UP, 1 - conform).normalize();
  _q.setFromUnitVectors(UP, _n);
  _e.set((c.rng() - 0.5) * tilt, c.rng() * 6.283, (c.rng() - 0.5) * tilt, 'YXZ');
  return _q.multiply(_qy.setFromEuler(_e));
}

function bulk(rng, s, k = 0.15) {
  return _s.set(s * (1 + (rng() - 0.5) * 2 * k),
                s * (1 + (rng() - 0.5) * 2 * k * 1.4),
                s * (1 + (rng() - 0.5) * 2 * k));
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Foliage {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{add(x,z,r):void}} colliders trunk/log circles get registered here
   */
  constructor(renderer, colliders, seed = 7717, isMobile = false) {
    this.renderer = renderer;
    this.colliders = colliders;
    this.cullScale = isMobile ? 0.78 : 1;
    this.qualityCull = 1;
    this.root = new THREE.Group();
    this.root.name = 'foliage';
    this.time = 0;
    this.cells = [];

    this.uniforms = {
      uTime: { value: 0 },
      uWind: { value: 0.13 },
      uWindDir: { value: new THREE.Vector2(0.86, 0.51) },
      uSunView: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSkyColor: { value: new THREE.Color(0.35, 0.45, 0.5) },
      uTrans: { value: 9.5 },
      uAtlasPx: { value: ATLAS_PX },
      uRibMin: { value: 1.15 },
      uProj: { value: 800 },
    };
    // Depth pass shares uniforms but must not widen: during a shadow render
    // cameraPosition is the light and the widening would inflate every leaf.
    this.depthUniforms = { ...this.uniforms, uRibMin: { value: 0 } };

    this._bake(renderer);
    this._buildSpecies(seed);
    this._place(seed);
  }

  _bake(renderer) {
    const size = ATLAS_PX;
    const uniforms = {
      uChannel: { value: 0 },
      uTexel: { value: 1 / size },
      uNormalStrength: { value: 2.6 },
    };
    const shot = (ch, colorSpace, coverageMips = 0) => {
      uniforms.uChannel.value = ch;
      return bakeImage(renderer, LEAF_FRAG, { size, uniforms, colorSpace, coverageMips });
    };
    this.leafMap = shot(0, THREE.SRGBColorSpace, 0.42);
    this.leafNrm = shot(1, THREE.NoColorSpace);
    this.leafAux = shot(2, THREE.NoColorSpace);

    this.barkTex = bakeSurface(renderer, BARK, { size: 1024, normalStrength: 3.8 });

    const leaf = new THREE.MeshStandardMaterial({
      map: this.leafMap,
      normalMap: this.leafNrm,
      roughnessMap: this.leafAux,
      roughness: 1.0,
      metalness: 0.0,
      transparent: false,
      alphaTest: 0.42,
      alphaToCoverage: false,
      side: THREE.DoubleSide,
      normalScale: new THREE.Vector2(0.98, 0.98),
    });
    this.leafMat = patchWind(leaf, this.uniforms, { transmission: true });

    const wood = new THREE.MeshStandardMaterial({
      map: this.barkTex.map,
      normalMap: this.barkTex.normalMap,
      roughnessMap: this.barkTex.ormMap,
      aoMap: this.barkTex.ormMap,
      aoMapIntensity: 0.5,
      roughness: 1.0,
      metalness: 0.0,
    });
    this.woodMat = patchWind(wood, this.uniforms, { wood: true });

    this.leafDepth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: this.leafMap, alphaTest: 0.45, side: THREE.DoubleSide,
    });
    patchWind(this.leafDepth, this.depthUniforms);
    this.leafDepth.customProgramCacheKey = () => 'leafdepthwind';

    this.woodDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    patchWind(this.woodDepth, this.depthUniforms);
    this.woodDepth.customProgramCacheKey = () => 'wooddepthwind';
  }

  _buildSpecies(seed) {
    const mk = (fn, scale, key) => {
      const out = [];
      const twoLevel = SPECIES_LOD[key].near > 0;
      for (let i = 0; i < SPECIES_LOD[key].v; i++) {
        const s = seed + fn.name.length * 977 + i * 7919 + key.length * 131;
        const hi = fn(makeRng(s), scale, 0, i);
        out.push({ hi, lo: twoLevel ? fn(makeRng(s), scale, 1, i) : hi });
      }
      return out;
    };
    this.species = {
      tree: mk(tree, 1, 'tree'),
      canopy: mk(canopyPatch, 1, 'canopy'),
      canopy2: mk(canopyPatch, 1.35, 'canopy2'),
      subcanopy: mk(canopyPatch, 0.62, 'subcanopy'),
      thicket: mk(thicket, 1, 'thicket'),
      sapling: mk(sapling, 1, 'sapling'),
      litterMat: mk(litterMat, 1, 'litterMat'),
      log: mk(log, 1, 'log'),
      deadVine: mk(deadVine, 1, 'deadVine'),
      palm: mk(palm, 1, 'palm'),
      broadleaf: mk(broadleaf, 1, 'broadleaf'),
      fern: mk(fern, 1, 'fern'),
      tussock: mk(tussock, 1, 'tussock'),
      sprig: mk(sprig, 1, 'sprig'),
      vine: mk(vine, 1, 'vine'),
    };
  }

  /* ------------------------------------------------------------- sampling */

  _sample(x, z, rng) {
    const y = heightAt(x, z);
    const e = 0.6;
    const hx = heightAt(x + e, z) - heightAt(x - e, z);
    const hz = heightAt(x, z + e) - heightAt(x, z - e);
    const n = _n.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
    const slope = 1 - n.y;
    const pondD = Math.hypot(x - POND.x, z - POND.z);
    const vistaD = Math.hypot(x - VISTA.x, z - VISTA.z);
    const centerD = Math.hypot(x, z);
    return {
      x, y, z, rng,
      nx: n.x, ny: n.y, nz: n.z,
      slope,
      pondD, vistaD, centerD,
      water: pondD < POND.r + 1 && y < POND.waterY + 0.35,
      mud: pondD < POND.mudR,
      open: inOpenArea(x, z),
      // The strip just outside the open areas: extra light, extra growth.
      edge: !inOpenArea(x, z) && inOpenArea(x, z, 7),
    };
  }

  _scatter(spacing, seed, accept, place) {
    const rng = makeRng(seed);
    const out = [];
    const R = WORLD.radius;
    for (let gx = -R; gx < R; gx += spacing) {
      for (let gz = -R; gz < R; gz += spacing) {
        const x = gx + rng() * spacing;
        const z = gz + rng() * spacing;
        if (Math.hypot(x, z) > R - 1.5) continue;
        const c = this._sample(x, z, rng);
        if (c.water) continue;
        const p = accept(c);
        if (p <= 0 || rng() > p) continue;
        const it = place(c);
        if (it) out.push(it);
      }
    }
    return out;
  }

  _registerSolid(solid, matrix) {
    if (!this.colliders) return;
    const e = matrix.elements;
    const px = e[12], pz = e[14];
    const planScale = Math.max(Math.hypot(e[0], e[2]), Math.hypot(e[8], e[10]));
    if (solid.type === 'palm' || solid.type === 'tree') {
      this.colliders.add(px, pz, solid.radius * planScale);
      return;
    }
    if (solid.type === 'log') {
      const pt = (p) => ({
        x: e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + px,
        z: e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + pz,
      });
      const a = pt(solid.a), b = pt(solid.b);
      const r = solid.radius * planScale;
      for (const t of [0.15, 0.5, 0.85]) {
        this.colliders.add(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, r);
      }
    }
  }

  /* -------------------------------------------------------------- placing */

  _place(seed) {
    // Light gradient: dense growth where the canopy is broken (the pond
    // clearing and the vista), thinning into shaded floor away from it.
    const edgeLight = (c) => (c.edge ? 1 : c.open ? 0.75 : 0.55);
    const treeSpots = [];

    this._add('tree', this._scatter(7.0, seed + 1, (c) => {
      if (c.open || c.slope > 0.55) return 0;
      return 0.62;
    }, (c) => {
      const v = (c.rng() * SPECIES_LOD.tree.v) | 0;
      const s = 0.76 + c.rng() * 0.52;
      const m = M().compose(_p.set(c.x, c.y - 0.42, c.z),
                            stand(c, 0.18, 0.05), bulk(c.rng, s, 0.07));
      if (c.rng() < 0.55) treeSpots.push({ x: c.x, y: c.y, z: c.z, s, rng: c.rng });
      return { v, m };
    }));

    // The roof: continuous crown with deliberate holes for light shafts, and
    // held open over the pond clearing and the vista corridor.
    const roofGap = (x, z, p0, p1) => smoothstep(0.12, 0.52,
      Math.abs(Math.sin(x * 0.058 + p0) * Math.cos(z * 0.046 + p1)
             + 0.55 * Math.sin(x * 0.023 + z * 0.019)));
    const roofOpen = (c) => (c.pondD < POND.clearR ? 0.06
      : c.vistaD < VISTA.radius ? 0.25
      : inOpenArea(c.x, c.z) ? 0.3 : 1);

    this._add('canopy', this._scatter(5.2, seed + 2, (c) => {
      return 0.98 * roofOpen(c) * (0.52 + 0.48 * roofGap(c.x, c.z, 0, 0));
    }, (c) => {
      const s = 0.85 + c.rng() * 0.8;
      const hh = 12 + c.rng() * 8;
      return {
        v: (c.rng() * SPECIES_LOD.canopy.v) | 0,
        m: M().compose(_p.set(c.x, c.y + hh, c.z),
                       _q.setFromEuler(_e.set(0, c.rng() * 6.283, 0)),
                       _s.set(s * (0.86 + c.rng() * 0.3), s * 0.8, s * (0.86 + c.rng() * 0.3))),
      };
    }));

    this._add('canopy2', this._scatter(6.4, seed + 9, (c) => {
      const gap = smoothstep(0.10, 0.50,
        Math.abs(Math.sin(c.x * 0.037 + 2.1) * Math.cos(c.z * 0.029 - 1.3)
               + 0.6 * Math.sin(c.z * 0.019 - c.x * 0.014)));
      return 0.88 * roofOpen(c) * (0.58 + 0.42 * gap);
    }, (c) => {
      const s = 0.9 + c.rng() * 0.9;
      const hh = 21 + c.rng() * 10;
      return {
        v: (c.rng() * SPECIES_LOD.canopy2.v) | 0,
        m: M().compose(_p.set(c.x, c.y + hh, c.z),
                       _q.setFromEuler(_e.set(0, c.rng() * 6.283, 0)),
                       _s.set(s * (0.86 + c.rng() * 0.3), s * 0.75, s * (0.86 + c.rng() * 0.3))),
      };
    }));

    this._add('subcanopy', this._scatter(6.0, seed + 10, (c) => {
      if (c.open) return 0;
      return 0.38 * (0.5 + 0.5 * roofGap(c.x, c.z, 4.2, 1.7));
    }, (c) => {
      const s = 0.8 + c.rng() * 0.7;
      const hh = 9.5 + c.rng() * 5;
      return {
        v: (c.rng() * SPECIES_LOD.subcanopy.v) | 0,
        m: M().compose(_p.set(c.x, c.y + hh, c.z),
                       _q.setFromEuler(_e.set(0, c.rng() * 6.283, 0)),
                       _s.set(s, s * 0.8, s)),
      };
    }));

    this._add('palm', this._scatter(3.6, seed + 3, (c) => {
      if (c.open || c.slope > 0.75) return 0;
      return 0.4 * edgeLight(c);
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.palm.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.06, c.z), stand(c, 0.3, 0.14),
                     bulk(c.rng, 0.48 + c.rng() * 0.4)),
    })));

    this._add('broadleaf', this._scatter(2.2, seed + 4, (c) => {
      if (c.slope > 0.8) return 0;
      if (c.open) return c.mud ? 0 : 0.18;
      return 0.5 * edgeLight(c);
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.broadleaf.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.04, c.z), stand(c, 0.35, 0.16),
                     bulk(c.rng, 0.36 + c.rng() * 0.4)),
    })));

    this._add('fern', this._scatter(1.7, seed + 5, (c) => {
      if (c.slope > 0.85) return 0;
      const damp = 0.75 + 0.25 * smoothstep(60, 20, c.pondD);
      if (c.open) return c.mud ? 0.05 : 0.16 * damp;
      return 0.5 * damp;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.fern.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.03, c.z), stand(c, 0.5, 0.2),
                     bulk(c.rng, 0.34 + c.rng() * 0.42)),
    })));

    this._add('tussock', this._scatter(1.9, seed + 6, (c) => {
      // Grassy stands live in the light: the clearing, the vista, the shore.
      if (c.pondD < POND.r + 7 && !c.water) return 0.85;
      if (c.open) return 0.6;
      return c.edge ? 0.3 : 0.08;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.tussock.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.02, c.z), stand(c, 0.55, 0.2),
                     bulk(c.rng, 0.4 + c.rng() * 0.45)),
    })));

    this._add('sprig', this._scatter(1.6, seed + 7, (c) => {
      if (c.mud) return 0.22;
      return c.open ? 0.3 : 0.4;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.sprig.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.02, c.z), stand(c, 0.6, 0.25),
                     bulk(c.rng, 0.42 + c.rng() * 0.4)),
    })));

    this._add('sapling', this._scatter(2.6, seed + 8, (c) => {
      if (c.open || c.slope > 0.7) return 0;
      return 0.34 * edgeLight(c);
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.sapling.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.05, c.z), stand(c, 0.25, 0.1),
                     bulk(c.rng, 0.42 + c.rng() * 0.42)),
    })));

    this._add('litterMat', this._scatter(1.9, seed + 11, (c) => {
      if (c.open) return c.mud ? 0.15 : 0.35;
      return 0.68;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.litterMat.v) | 0,
      m: M().compose(_p.set(c.x, c.y, c.z), stand(c, 1.0, 0.06),
                     bulk(c.rng, 0.6 + c.rng() * 0.5)),
    })));

    this._add('log', this._scatter(14, seed + 12, (c) => {
      if (c.open || c.slope > 0.5) return 0;
      return 0.5;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.log.v) | 0,
      m: M().compose(_p.set(c.x, c.y, c.z), stand(c, 0.8, 0.1),
                     bulk(c.rng, 0.7 + c.rng() * 0.6, 0.1)),
    })));

    // The far wall: closes long sightlines so the forest feels endless.
    this._add('thicket', this._scatter(3.4, seed + 13, (c) => {
      if (c.centerD > WORLD.radius - 14) return 0.95;
      if (c.open || c.edge) return 0;
      const farFromLight = smoothstep(26, 50, Math.min(c.pondD, c.vistaD));
      return 0.5 * farFromLight;
    }, (c) => ({
      v: (c.rng() * SPECIES_LOD.thicket.v) | 0,
      m: M().compose(_p.set(c.x, c.y - 0.1, c.z), stand(c, 0.3, 0.1),
                     bulk(c.rng, 0.8 + c.rng() * 0.7)),
    })));

    // Vines and dead vines hang from the crowns of the big trees.
    const vineRng = makeRng(seed + 14);
    const vines = [];
    const deadVines = [];
    for (const t of treeSpots) {
      const hangs = (vineRng() * 3) | 0;
      for (let i = 0; i < hangs; i++) {
        const a = vineRng() * Math.PI * 2;
        const r = 0.8 + vineRng() * 2.6;
        const item = {
          v: (vineRng() * 3) | 0,
          m: M().compose(
            _p.set(t.x + Math.cos(a) * r, t.y + (7 + vineRng() * 6) * t.s, t.z + Math.sin(a) * r),
            _q.setFromEuler(_e.set(0, vineRng() * 6.283, 0)),
            _s.set(1, 0.8 + vineRng() * 0.5, 1)),
        };
        (vineRng() < 0.8 ? vines : deadVines).push(item);
      }
    }
    this._add('vine', vines);
    this._add('deadVine', deadVines);
  }

  _add(name, list) {
    if (!list.length) return;
    const { tile, cull, cast, near = 0, shade = 1 } = SPECIES_LOD[name];
    const variants = this.species[name];
    const buckets = new Map();
    const rng = makeRng(0xbeef ^ (name.length * 2654435761));

    for (const it of list) {
      const solid = variants[it.v].hi.solid;
      if (solid) this._registerSolid(solid, it.m);
      const p = new THREE.Vector3().setFromMatrixPosition(it.m);
      const ti = Math.floor(p.x / tile), tj = Math.floor(p.z / tile);
      const key = `${ti},${tj},${it.v}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, b = { ti, tj, v: it.v, items: [] });
      b.items.push(it);
    }

    for (const b of buckets.values()) {
      const geo = variants[b.v];
      const group = new THREE.Group();
      const hiG = new THREE.Group();
      const loG = near ? new THREE.Group() : null;
      group.add(hiG);
      if (loG) group.add(loG);

      // Per-instance tint: age, wetness, light history. One plant in nine is
      // dying, which is what keeps the green mass from reading as one color.
      const cols = [];
      for (let i = 0; i < b.items.length; i++) {
        const v = (0.60 + rng() * 0.46) * shade;
        const col = new THREE.Color(
          v * (0.90 + rng() * 0.16), v, v * (0.84 + rng() * 0.20));
        const age = rng();
        if (age > 0.93) col.lerp(new THREE.Color(0.58, 0.47, 0.28), 0.22 + rng() * 0.22);
        else if (age > 0.84) col.lerp(new THREE.Color(0.60, 0.57, 0.38), 0.14 + rng() * 0.14);
        cols.push(col);
      }

      const mk = (parent, g, mat, depth) => {
        const im = new THREE.InstancedMesh(g, mat, b.items.length);
        b.items.forEach((it, i) => im.setMatrixAt(i, it.m));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = cast;
        im.receiveShadow = true;
        im.customDepthMaterial = depth;
        for (let i = 0; i < cols.length; i++) im.setColorAt(i, cols[i]);
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        parent.add(im);
        return im;
      };

      if (geo.hi.leaf) mk(hiG, geo.hi.leaf, this.leafMat, this.leafDepth);
      if (geo.hi.wood) mk(hiG, geo.hi.wood, this.woodMat, this.woodDepth);
      if (loG) {
        if (geo.lo.leaf) mk(loG, geo.lo.leaf, this.leafMat, this.leafDepth);
        if (geo.lo.wood) mk(loG, geo.lo.wood, this.woodMat, this.woodDepth);
        loG.visible = false;
      }

      group.updateMatrixWorld(true);
      this.root.add(group);
      this.cells.push({
        group, hi: hiG, lo: loG,
        x: (b.ti + 0.5) * tile, z: (b.tj + 0.5) * tile,
        cull: cull * this.cullScale,
        // Padded by the tile diagonal so a plant beside the camera can never
        // show its coarse build just because its tile's center is far away.
        near: near ? near + tile * 0.75 : 0,
      });
    }
  }

  setCullScale(k) {
    this.qualityCull = k;
  }

  update(dt, camera, sunDir, sunColor, skyColor, wind) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (wind !== undefined) this.uniforms.uWind.value = 0.07 + wind * 0.14;
    if (sunDir) {
      this.uniforms.uSunView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
    }
    if (sunColor) this.uniforms.uSunColor.value.copy(sunColor);
    if (skyColor) this.uniforms.uSkyColor.value.copy(skyColor);
    this.uniforms.uProj.value =
      camera.projectionMatrix.elements[5] * 0.5 * this.renderer.domElement.height;

    const cx = camera.position.x, cz = camera.position.z;
    for (const c of this.cells) {
      const dx = c.x - cx, dz = c.z - cz;
      const d2 = dx * dx + dz * dz;
      const cr = c.cull * this.qualityCull;
      c.group.visible = d2 < cr * cr;
      if (c.lo) {
        const fine = d2 < c.near * c.near;
        c.hi.visible = fine;
        c.lo.visible = !fine;
      }
    }
  }
}
