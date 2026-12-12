import * as THREE from 'three';
import { KEY_WEATHER, POND } from './config.js';
import { createTerrain, surfaceAt } from './terrain.js';
import { ColliderGrid } from './colliders.js';
import { Foliage } from './foliage.js';
import { createWater } from './water.js';
import { createAnimals } from './animals.js';
import { updateSway } from './sway.js';
import { Player } from './player.js';
import { Weather } from './weather.js';
import { ForestAudio } from './audio.js';
import { createPost } from './post.js';
import { Quality, QUALITY_LABELS } from './quality.js';

const isTouch = 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

// ?record=1 keeps the draw buffer so offline frame capture can read pixels.
const recordMode = new URLSearchParams(location.search).has('record');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: recordMode });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.3 : 1.6));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2100);

const terrain = createTerrain(scene, renderer);
const colliders = new ColliderGrid();
const foliage = new Foliage(renderer, colliders, 7717, isTouch);
scene.add(foliage.root);
const water = createWater(scene, isTouch);
const animals = createAnimals(scene);
const audio = new ForestAudio();

const player = new Player(camera, renderer.domElement, {
  colliders,
  onStep: (surface) => audio.footstep(surface),
  onWaterChange: ({ swimming, underwater }) => {
    if (swimming && !underwater) audio.splash();
    audio.setUnderwater(underwater);
  },
});

const weather = new Weather(scene, renderer, { terrain, water, audio });
const post = createPost(renderer, scene, camera, isTouch);

const qualityButtons = document.querySelectorAll('.qbtn');
const quality = new Quality({
  renderer, post, foliage, water, weather, isTouch,
  onChange: (mode, tier) => {
    qualityButtons.forEach((b) => b.classList.toggle('active', b.dataset.q === mode));
    if (mode === 'auto') {
      const hintEl = document.getElementById('hint');
      hintEl.textContent = `Quality: Auto (running at ${QUALITY_LABELS[tier]})`;
      hintEl.classList.add('visible');
      setTimeout(() => hintEl.classList.remove('visible'), 3500);
    }
  },
});
qualityButtons.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    quality.setMode(btn.dataset.q);
    btn.blur();
  });
});

// Underwater look: dense teal fog that overrides the weather fog.
const underwaterFog = { color: new THREE.Color(0x0d3f47), density: 0.13 };
const savedFog = { color: new THREE.Color(), density: 0, bg: new THREE.Color() };
let wasUnderwater = false;

function applyUnderwaterLook() {
  if (player.underwater && !wasUnderwater) {
    savedFog.color.copy(scene.fog.color);
    savedFog.density = scene.fog.density;
    savedFog.bg.copy(scene.background);
  }
  if (player.underwater) {
    scene.fog.color.lerp(underwaterFog.color, 0.25);
    scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, underwaterFog.density, 0.25);
    scene.background.lerp(underwaterFog.color, 0.25);
  } else if (wasUnderwater) {
    scene.fog.color.copy(savedFog.color);
    scene.fog.density = savedFog.density;
    scene.background.copy(savedFog.bg);
  }
  wasUnderwater = player.underwater;
}

// UI wiring
const overlay = document.getElementById('overlay');
const hud = document.getElementById('hud');
const hint = document.getElementById('hint');

async function goImmersive() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch {
    // Fullscreen or orientation lock refused: not critical.
  }
}

function enterForest() {
  audio.ensure();
  overlay.classList.add('hidden');
  hud.classList.add('visible');
  document.getElementById('qual').classList.add('visible');
  if (isTouch) goImmersive();
  else renderer.domElement.requestPointerLock();
}

const startBtn = document.getElementById('start');
startBtn.addEventListener('click', enterForest);
startBtn.disabled = false;
startBtn.textContent = 'Enter the Forest';
renderer.domElement.addEventListener('click', () => {
  if (!overlay.classList.contains('hidden')) return;
  audio.ensure();
  if (!isTouch) renderer.domElement.requestPointerLock();
});
renderer.domElement.addEventListener('touchend', () => audio.ensure());

document.querySelectorAll('.wbtn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    weather.apply(btn.dataset.w);
    btn.blur();
  });
});

document.addEventListener('keydown', (e) => {
  const w = KEY_WEATHER[e.code];
  if (w) weather.apply(w);
  if (e.code === 'KeyM') audio.setMuted(!audio.muted);
  if (e.code === 'KeyQ') quality.cycle();
});

let hintTimer = null;
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    hint.textContent = 'Weather: press 1-6. Esc frees the mouse for the buttons below.';
  } else if (overlay.classList.contains('hidden')) {
    hint.textContent = 'Mouse is free: click the weather buttons, or click the forest to walk again.';
  }
  hint.classList.add('visible');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('visible'), 6000);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight);
});

// Main loop
const clock = new THREE.Clock();
const prevPos = new THREE.Vector2();
let prevPosValid = false;
const sunDir = new THREE.Vector3();
const scaledSun = new THREE.Color();
const scaledSky = new THREE.Color();

function animate() {
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  const time = clock.elapsedTime;

  player.snowy = weather.current === 'snow';
  player.update(dt);
  weather.update(dt, time, player.position, rawDt);
  applyUnderwaterLook();
  water.update(dt);
  animals.update(dt, time);
  updateSway(time, weather.wind, player.position);

  sunDir.copy(weather.sun.position).sub(weather.sun.target.position).normalize();
  // The transmission glow is tuned against a full-strength day sun, so it
  // tracks the light rig: dim weather dims the glow with it.
  scaledSun.copy(weather.sun.color).multiplyScalar(weather.sun.intensity / 3.2);
  scaledSky.copy(weather.hemi.color).multiplyScalar(weather.hemi.intensity / 0.62);
  foliage.update(dt, camera, sunDir, scaledSun, scaledSky, weather.wind);

  audio.setPondDistance(Math.hypot(player.position.x - POND.x, player.position.z - POND.z));
  // The walking rustle follows measured speed, so it always matches motion.
  if (prevPosValid && dt > 0) {
    const speed = Math.hypot(player.position.x - prevPos.x, player.position.y * 0 + player.position.z - prevPos.y) / dt;
    const intensity = player.swimming ? 0 : Math.min(1, speed / 4.0);
    audio.setWalking(intensity, surfaceAt(player.position.x, player.position.z, player.snowy));
  }
  prevPos.set(player.position.x, player.position.z);
  prevPosValid = true;
  quality.tick(rawDt);

  // Offline capture fast-forward: advance simulation without paying for a
  // render. Only ever set by the recording harness.
  if (!window.__fwSkipRender) post.render();
}

renderer.setAnimationLoop(animate);

// Test hook used by automated screenshot checks.
window.__fw = { player, weather, scene, foliage, animals, audio };
