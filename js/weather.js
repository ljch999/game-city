import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { WEATHER_PRESETS, POND } from './config.js';
import { heightAt } from './terrain.js';

// Weather system: owns the sky, lights, fog, precipitation, fireflies, and
// stars. Transitions between presets are smoothly interpolated.

function buildRain(scene) {
  const count = 700;
  const positions = new Float32Array(count * 2 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xa8c8dd, transparent: true, opacity: 0.45 });
  const lines = new THREE.LineSegments(geo, mat);
  lines.visible = false;
  lines.frustumCulled = false;
  scene.add(lines);
  const drops = Array.from({ length: count }, () => ({
    x: (Math.random() - 0.5) * 60,
    y: Math.random() * 25,
    z: (Math.random() - 0.5) * 60,
    speed: 16 + Math.random() * 6,
  }));
  return { lines, drops };
}

// Soft round sprite so points render as flakes and motes, not squares.
let dotTexture = null;
function softDot() {
  if (dotTexture) return dotTexture;
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  dotTexture = new THREE.CanvasTexture(canvas);
  return dotTexture;
}

function buildSnow(scene) {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xf4f8fc, size: 0.16, transparent: true, opacity: 0.9, sizeAttenuation: true,
    map: softDot(), depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.visible = false;
  points.frustumCulled = false;
  scene.add(points);
  const flakes = Array.from({ length: count }, () => ({
    x: (Math.random() - 0.5) * 70,
    y: Math.random() * 22,
    z: (Math.random() - 0.5) * 70,
    speed: 1 + Math.random() * 1.2,
    phase: Math.random() * Math.PI * 2,
  }));
  return { points, flakes };
}

function buildFireflies(scene) {
  const count = 70;
  const positions = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xd8ff8a, size: 0.18, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    map: softDot(),
  });
  // A firefly drifting right past the camera must stay a small mote, not
  // balloon into a glowing ball: clamp the attenuated point size.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      'gl_PointSize *= ( scale / - mvPosition.z );',
      'gl_PointSize *= ( scale / - mvPosition.z );\n\tgl_PointSize = min( gl_PointSize, 13.0 );'
    );
  };
  const points = new THREE.Points(geo, mat);
  points.visible = false;
  points.frustumCulled = false;
  scene.add(points);
  const flies = Array.from({ length: count }, () => {
    const x = (Math.random() - 0.5) * 160;
    const z = (Math.random() - 0.5) * 160;
    return {
      x,
      z,
      baseY: heightAt(x, z) + 0.6 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      speed: 0.2 + Math.random() * 0.5,
    };
  });
  return { points, flies };
}

function buildStars(scene) {
  const count = 700;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const elev = Math.asin(Math.random() * 0.95 + 0.05);
    const r = 240;
    positions[i * 3] = Math.cos(a) * Math.cos(elev) * r;
    positions[i * 3 + 1] = Math.sin(elev) * r;
    positions[i * 3 + 2] = Math.sin(a) * Math.cos(elev) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xcfe0ff, size: 1.7, transparent: true, opacity: 0.8,
    sizeAttenuation: false, fog: false, depthWrite: false, map: softDot(),
  });
  const points = new THREE.Points(geo, mat);
  points.visible = false;
  points.frustumCulled = false;
  scene.add(points);
  return points;
}

// A big soft additive glow so the low golden-hour sun reads as a real sun.
function buildSunGlow(scene) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 236, 200, 1)');
  grad.addColorStop(0.12, 'rgba(255, 210, 130, 0.9)');
  grad.addColorStop(0.35, 'rgba(255, 160, 70, 0.35)');
  grad.addColorStop(1, 'rgba(255, 140, 50, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  }));
  sprite.scale.setScalar(320);
  sprite.visible = false;
  scene.add(sprite);
  return sprite;
}

export class Weather {
  constructor(scene, renderer, { terrain, water, audio }) {
    this.scene = scene;
    this.renderer = renderer;
    this.terrain = terrain;
    this.water = water;
    this.audio = audio;

    this.hemi = new THREE.HemisphereLight(0xbcd8e8, 0x2c3a22, 0.75);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
    this.sun.position.set(45, 70, -15);
    this.sun.target.position.set(POND.x, 0, POND.z);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -80; cam.right = 80; cam.top = 80; cam.bottom = -80;
    cam.near = 10; cam.far = 260;
    this.sun.shadow.bias = -0.0008;
    scene.add(this.sun, this.sun.target);

    this.sky = new Sky();
    this.sky.scale.setScalar(2000);
    this.sky.visible = false;
    scene.add(this.sky);
    this.sunVec = new THREE.Vector3();

    scene.fog = new THREE.FogExp2(0x445c40, 0.028);
    scene.background = new THREE.Color(0x9fc7e8);

    /* Horizon wall: a huge fog-eating cylinder just past the world edge, so
     * eye-level sightlines dissolve into haze instead of hitting bright sky.
     * At this distance the exponential fog covers it completely, so its base
     * color never shows and it tracks every weather automatically. */
    const wallGeo = new THREE.CylinderGeometry(150, 150, 90, 48, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0x000000, fog: true, side: THREE.BackSide,
      transparent: true, depthWrite: false,
    });
    // Fade the wall's top into the sky so it has no visible upper edge.
    wallMat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying float vWallY;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvWallY = position.y;');
      shader.fragmentShader = 'varying float vWallY;\n' + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        '#include <fog_fragment>\ngl_FragColor.a *= 1.0 - smoothstep(2.0, 38.0, vWallY);');
    };
    this.fogWall = new THREE.Mesh(wallGeo, wallMat);
    this.fogWall.position.y = 18;
    this.fogWall.renderOrder = -1;
    scene.add(this.fogWall);

    this.rain = buildRain(scene);
    this.snow = buildSnow(scene);
    this.fireflies = buildFireflies(scene);
    this.stars = buildStars(scene);
    this.sunGlow = buildSunGlow(scene);

    this.current = null;
    this.from = null;
    this.to = null;
    this.t = 1;
    this.snowAmount = 0;
    this.apply('sunny', true);
  }

  snapshot() {
    return {
      bg: this.scene.background.clone(),
      fog: this.scene.fog.color.clone(),
      fogDensity: this.scene.fog.density,
      sun: this.sun.color.clone(),
      sunIntensity: this.sun.intensity,
      sunPos: this.sun.position.clone(),
      hemiSky: this.hemi.color.clone(),
      hemiGround: this.hemi.groundColor.clone(),
      hemiIntensity: this.hemi.intensity,
    };
  }

  applySky(preset) {
    if (!preset.sky) {
      this.sky.visible = false;
      this.sunGlow.visible = false;
      return;
    }
    const u = this.sky.material.uniforms;
    u.turbidity.value = preset.sky.turbidity;
    u.rayleigh.value = preset.sky.rayleigh;
    u.mieCoefficient.value = preset.sky.mie ?? 0.004;
    u.mieDirectionalG.value = 0.85;
    const phi = THREE.MathUtils.degToRad(90 - preset.sky.elevation);
    const theta = THREE.MathUtils.degToRad(preset.sky.azimuth);
    this.sunVec.setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunVec);
    this.sky.visible = true;
    // Show the glow sprite only for low golden light.
    if (preset.sky.elevation < 20) {
      this.sunGlow.position.copy(this.sunVec).multiplyScalar(900);
      this.sunGlow.visible = true;
    } else {
      this.sunGlow.visible = false;
    }
  }

  apply(name, instant = false) {
    const preset = WEATHER_PRESETS[name];
    if (!preset || name === this.current) return;
    this.current = name;
    this.from = this.snapshot();
    this.to = preset;
    this.t = instant ? 1 : 0;

    this.applySky(preset);
    this.rain.lines.visible = preset.rainFall;
    this.snow.points.visible = preset.snowfall;
    this.fireflies.points.visible = preset.fireflies;
    this.stars.visible = preset.stars;
    this.water.shafts.visible = preset.shafts;
    this.renderer.shadowMap.enabled = preset.shadows;
    this.sun.castShadow = preset.shadows;
    this.audio.setAmbience(preset.audio);
    if (instant) this.lerpTo(1);

    document.querySelectorAll('.wbtn').forEach((b) => {
      b.classList.toggle('active', b.dataset.w === name);
    });
  }

  lerpTo(k) {
    const f = this.from;
    const p = this.to;
    this.scene.background.copy(f.bg).lerp(new THREE.Color(p.bg), k);
    this.scene.fog.color.copy(f.fog).lerp(new THREE.Color(p.fog), k);
    this.scene.fog.density = THREE.MathUtils.lerp(f.fogDensity, p.fogDensity, k);
    this.sun.color.copy(f.sun).lerp(new THREE.Color(p.sun), k);
    this.sun.intensity = THREE.MathUtils.lerp(f.sunIntensity, p.sunIntensity, k);
    this.sun.position.copy(f.sunPos).lerp(
      new THREE.Vector3(p.sunPos[0], p.sunPos[1], p.sunPos[2]), k
    );
    this.hemi.color.copy(f.hemiSky).lerp(new THREE.Color(p.hemiSky), k);
    this.hemi.groundColor.copy(f.hemiGround).lerp(new THREE.Color(p.hemiGround), k);
    this.hemi.intensity = THREE.MathUtils.lerp(f.hemiIntensity, p.hemiIntensity, k);
    // The water's specular must dim with the light rig, or the pond keeps a
    // full daylight glint at night and reads as a lamp on the water.
    this._waterSun = this._waterSun || this.sun.color.clone();
    this._waterSun.copy(this.sun.color).multiplyScalar(Math.min(1, this.sun.intensity / 3.0));
    this.water.setSun(this.sun.position, this._waterSun);
  }

  get wind() {
    return this.to ? this.to.wind : 0.5;
  }

  update(dt, time, playerPos, wallDt = dt) {
    // Transitions advance in wall-clock time so they finish in ~2.5s even
    // when the physics timestep is clamped on slow frames.
    const tDt = Math.min(wallDt, 0.6);
    if (this.t < 1) {
      this.t = Math.min(1, this.t + tDt / 2.5);
      this.lerpTo(this.t);
    }

    const targetSnow = this.to ? this.to.snowGround : 0;
    if (Math.abs(this.snowAmount - targetSnow) > 0.002) {
      this.snowAmount = THREE.MathUtils.lerp(this.snowAmount, targetSnow, Math.min(1, tDt * 0.8));
      this.terrain.setSnowAmount(this.snowAmount);
    }

    if (this.rain.lines.visible) this.updateRain(dt, playerPos);
    if (this.snow.points.visible) this.updateSnow(dt, time, playerPos);
    if (this.fireflies.points.visible) this.updateFireflies(time);
  }

  updateRain(dt, playerPos) {
    const attr = this.rain.lines.geometry.attributes.position;
    this.rain.drops.forEach((d, i) => {
      d.y -= d.speed * dt;
      if (d.y < -2) {
        d.y = 20 + Math.random() * 5;
        d.x = (Math.random() - 0.5) * 60;
        d.z = (Math.random() - 0.5) * 60;
      }
      const x = playerPos.x + d.x;
      const z = playerPos.z + d.z;
      attr.setXYZ(i * 2, x, d.y, z);
      attr.setXYZ(i * 2 + 1, x + 0.04, d.y + 0.4, z);
    });
    attr.needsUpdate = true;
  }

  updateSnow(dt, time, playerPos) {
    const attr = this.snow.points.geometry.attributes.position;
    this.snow.flakes.forEach((f, i) => {
      f.y -= f.speed * dt;
      if (f.y < -2) {
        f.y = 18 + Math.random() * 4;
        f.x = (Math.random() - 0.5) * 70;
        f.z = (Math.random() - 0.5) * 70;
      }
      attr.setXYZ(
        i,
        playerPos.x + f.x + Math.sin(time * 0.8 + f.phase) * 0.8,
        f.y,
        playerPos.z + f.z + Math.cos(time * 0.6 + f.phase) * 0.8
      );
    });
    attr.needsUpdate = true;
  }

  updateFireflies(time) {
    const attr = this.fireflies.points.geometry.attributes.position;
    this.fireflies.flies.forEach((f, i) => {
      attr.setXYZ(
        i,
        f.x + Math.sin(time * f.speed + f.phase) * 2.5,
        f.baseY + Math.sin(time * f.speed * 1.7 + f.phase * 2) * 0.7,
        f.z + Math.cos(time * f.speed * 0.8 + f.phase) * 2.5
      );
    });
    attr.needsUpdate = true;
    this.fireflies.points.material.opacity = 0.5 + Math.sin(time * 2.2) * 0.35;
  }
}
