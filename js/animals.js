import * as THREE from 'three';
import { WORLD, POND } from './config.js';
import { heightAt, inOpenArea } from './terrain.js';
import { seededRandom } from './noise.js';

// Ambient wildlife: deer that graze and wander, birds circling the clearing,
// butterflies over the shore. None of them react to the player.

/* ------------------------------------------------------------------ deer */

const FUR = new THREE.MeshStandardMaterial({ color: 0x66513c, roughness: 0.95 });
const FUR_DARK = new THREE.MeshStandardMaterial({ color: 0x5c4a38, roughness: 1 });
const FUR_LIGHT = new THREE.MeshStandardMaterial({ color: 0x8a755c, roughness: 0.95 });
const NOSE = new THREE.MeshStandardMaterial({ color: 0x241d18, roughness: 0.6 });
const ANTLER = new THREE.MeshStandardMaterial({ color: 0x6a5844, roughness: 0.9 });

function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.castShadow = true;
  return m;
}

// One two-segment leg with a knee, pivoted at the hip so it can swing.
function makeLeg(x, z) {
  const hip = new THREE.Group();
  hip.position.set(x, 0.74, z);
  const upper = capsule(0.045, 0.26, FUR);
  upper.position.y = -0.14;
  hip.add(upper);
  const knee = new THREE.Group();
  knee.position.y = -0.3;
  hip.add(knee);
  const lower = capsule(0.028, 0.3, FUR_DARK);
  lower.position.y = -0.17;
  knee.add(lower);
  const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.06, 8), NOSE);
  hoof.position.y = -0.36;
  hoof.castShadow = true;
  knee.add(hoof);
  return { hip, knee };
}

function makeAntler(side) {
  const g = new THREE.Group();
  const main = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.3, 6), ANTLER);
  main.position.y = 0.14;
  main.castShadow = true;
  g.add(main);
  for (const [h, ang, len] of [[0.1, 0.9, 0.14], [0.2, 0.6, 0.17], [0.28, 0.35, 0.12]]) {
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.013, len, 5), ANTLER);
    tine.position.set(Math.sin(ang) * len * 0.4, h + Math.cos(ang) * len * 0.4, 0);
    tine.rotation.z = -ang;
    tine.castShadow = true;
    g.add(tine);
  }
  g.rotation.z = side * -0.35;
  g.rotation.x = side * 0.25;
  return g;
}

function makeDeer(antlers) {
  const deer = new THREE.Group();

  const body = capsule(0.21, 0.6, FUR);
  body.rotation.z = Math.PI / 2;
  body.position.y = 0.86;
  body.scale.set(1.05, 1, 0.95);
  deer.add(body);

  // Chest and rump rounding so the torso is not one straight tube.
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.205, 12, 10), FUR);
  chest.position.set(0.3, 0.88, 0);
  chest.castShadow = true;
  deer.add(chest);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), FUR);
  rump.position.set(-0.3, 0.9, 0);
  rump.scale.set(1.05, 1.02, 0.94);
  rump.castShadow = true;
  deer.add(rump);

  const neck = capsule(0.085, 0.3, FUR);
  neck.position.set(0.46, 1.12, 0);
  neck.rotation.z = -0.8;
  deer.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0.6, 1.32, 0);

  const head = capsule(0.078, 0.1, FUR_LIGHT);
  head.rotation.z = Math.PI / 2 - 0.35;
  headPivot.add(head);
  const snout = capsule(0.045, 0.09, FUR_LIGHT);
  snout.rotation.z = Math.PI / 2 - 0.35;
  snout.position.set(0.13, -0.045, 0);
  headPivot.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), NOSE);
  nose.position.set(0.2, -0.07, 0);
  headPivot.add(nose);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), NOSE);
    eye.position.set(0.045, 0.045, side * 0.068);
    headPivot.add(eye);

    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.15, 7), FUR);
    ear.position.set(-0.06, 0.14, side * 0.07);
    ear.rotation.set(side * 0.55, 0, 0.25);
    ear.castShadow = true;
    headPivot.add(ear);

    if (antlers) headPivot.add(makeAntler(side)).children.at(-1).position.set(-0.03, 0.1, side * 0.05);
  }
  deer.add(headPivot);

  const tail = capsule(0.035, 0.09, FUR_LIGHT);
  tail.position.set(-0.52, 0.94, 0);
  tail.rotation.z = 0.9;
  deer.add(tail);

  const legs = [
    makeLeg(0.3, -0.12), makeLeg(0.3, 0.12),
    makeLeg(-0.32, -0.12), makeLeg(-0.32, 0.12),
  ];
  legs.forEach((l) => deer.add(l.hip));

  deer.traverse((o) => { o.castShadow = true; });
  return { group: deer, headPivot, legs, tail };
}

/* ------------------------------------------------------------- butterflies */

function butterflyWingTexture(kind) {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  // Forewing and hindwing lobes, drawn from the body edge (x = 0).
  const wing = (cy, rx, ry) => {
    ctx.beginPath();
    ctx.ellipse(rx * 0.52, cy, rx * 0.55, ry, -0.25, 0, Math.PI * 2);
    ctx.fill();
  };
  const palettes = {
    monarch: { base: '#d8681a', edge: '#1a1410', spot: '#f0e8d8' },
    morpho: { base: '#3a78d8', edge: '#10141f', spot: '#8ab8f0' },
    pale: { base: '#e8e0c8', edge: '#4a4436', spot: '#c8a838' },
  };
  const p = palettes[kind];
  ctx.fillStyle = p.edge;
  wing(s * 0.32, s * 0.95, s * 0.30);
  wing(s * 0.66, s * 0.8, s * 0.26);
  ctx.fillStyle = p.base;
  wing(s * 0.32, s * 0.86, s * 0.25);
  wing(s * 0.66, s * 0.72, s * 0.21);
  // Veins radiating from the body.
  ctx.strokeStyle = p.edge;
  ctx.lineWidth = 2.5;
  for (const [ang, len] of [[-0.25, 0.9], [-0.05, 0.92], [0.15, 0.85], [0.4, 0.75], [0.6, 0.65]]) {
    ctx.beginPath();
    ctx.moveTo(2, s * 0.45);
    ctx.lineTo(2 + Math.cos(ang) * s * len, s * 0.45 + Math.sin(ang) * s * len * 0.75);
    ctx.stroke();
  }
  // Margin spots.
  ctx.fillStyle = p.spot;
  for (let i = 0; i < 7; i++) {
    const a = -0.5 + i * 0.22;
    ctx.beginPath();
    ctx.arc(s * 0.5 + Math.cos(a) * s * 0.4, s * 0.45 + Math.sin(a) * s * 0.42, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const WING_KINDS = ['monarch', 'morpho', 'pale'];
const wingTextures = {};

function makeButterfly(kind, rng) {
  if (!wingTextures[kind]) wingTextures[kind] = butterflyWingTexture(kind);
  const fly = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    map: wingTextures[kind],
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.8,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.06, 3, 6), NOSE);
  body.rotation.x = Math.PI / 2;
  fly.add(body);
  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.1), mat);
    wing.rotation.x = -Math.PI / 2;
    wing.position.x = side * 0.058;
    if (side < 0) wing.scale.x = -1;
    pivot.add(wing);
    fly.add(pivot);
    wings.push({ pivot, side });
  }
  const sc = 0.8 + rng() * 0.6;
  fly.scale.setScalar(sc);
  return { group: fly, wings };
}

/* ------------------------------------------------------------------ birds */

function birdWingTexture() {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#3a3630';
  // A swept wing with feathered tips.
  ctx.beginPath();
  ctx.moveTo(0, s * 0.75);
  ctx.quadraticCurveTo(s * 0.45, s * 0.15, s * 0.98, s * 0.28);
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    ctx.lineTo(s * (0.98 - t * 0.45), s * (0.42 + t * 0.36) - (i % 2) * 7);
  }
  ctx.quadraticCurveTo(s * 0.25, s * 0.92, 0, s * 0.86);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let birdWingTex = null;

function makeBird(color, rng) {
  if (!birdWingTex) birdWingTex = birdWingTexture();
  const bird = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.14, 4, 8), mat);
  body.rotation.x = Math.PI / 2;
  bird.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), mat);
  head.position.set(0, 0.03, 0.12);
  bird.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.05, 6), NOSE);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.025, 0.17);
  bird.add(beak);
  const tailM = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.14), new THREE.MeshStandardMaterial({
    color, roughness: 0.9, side: THREE.DoubleSide,
  }));
  tailM.rotation.x = -0.2;
  tailM.position.set(0, 0.01, -0.16);
  bird.add(tailM);
  const wingMat = new THREE.MeshStandardMaterial({
    map: birdWingTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95, color,
  });
  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.03, 0.02, 0.02);
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.16), wingMat);
    wing.rotation.x = -Math.PI / 2;
    wing.position.x = side * 0.16;
    if (side < 0) wing.scale.x = -1;
    pivot.add(wing);
    bird.add(pivot);
    wings.push({ pivot, side });
  }
  const sc = 0.9 + rng() * 0.4;
  bird.scale.setScalar(sc);
  return { group: bird, wings };
}

/* ----------------------------------------------------------------- system */

export function createAnimals(scene) {
  const rng = seededRandom(9090);
  const deerList = [];
  for (let i = 0; i < 3; i++) {
    const d = makeDeer(i === 0);
    let x = 0, z = 0;
    for (let tries = 0; tries < 40; tries++) {
      const a = rng() * Math.PI * 2;
      const r = 40 + rng() * 45;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (!inOpenArea(x, z, 2)) break;
    }
    d.x = x;
    d.z = z;
    d.target = { x: d.x, z: d.z };
    d.pause = rng() * 6;
    d.grazing = false;
    d.phase = rng() * 10;
    d.walkPhase = 0;
    d.group.position.set(d.x, heightAt(d.x, d.z), d.z);
    d.group.scale.setScalar(1.05 + i * 0.09);
    scene.add(d.group);
    deerList.push(d);
  }

  const birdColors = [0x35404a, 0x5c4632, 0x6a4a5a, 0x3a4a35, 0x4d5760];
  const birds = birdColors.map((c, i) => {
    const b = makeBird(c, rng);
    b.center = { x: POND.x + (rng() - 0.5) * 30, z: POND.z + (rng() - 0.5) * 30 };
    b.radius = 7 + rng() * 12;
    b.height = 12 + rng() * 8;
    b.speed = 0.25 + rng() * 0.3;
    b.phase = i * 1.3;
    b.dir = rng() > 0.5 ? 1 : -1;
    scene.add(b.group);
    return b;
  });

  const butterflies = [];
  for (let i = 0; i < 10; i++) {
    const f = makeButterfly(WING_KINDS[i % WING_KINDS.length], rng);
    const a = rng() * Math.PI * 2;
    const r = POND.r + 3 + rng() * (POND.clearR - POND.r - 5);
    f.cx = POND.x + Math.cos(a) * r;
    f.cz = POND.z + Math.sin(a) * r;
    f.phase = rng() * 20;
    f.speed = 0.5 + rng() * 0.6;
    scene.add(f.group);
    butterflies.push(f);
  }

  function pickDeerTarget(d) {
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * 22;
      const x = d.x + Math.cos(a) * dist;
      const z = d.z + Math.sin(a) * dist;
      if (Math.hypot(x, z) > WORLD.radius - 10) continue;
      if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 4) continue;
      d.target = { x, z };
      return;
    }
  }

  function updateDeer(d, dt, time) {
    const dx = d.target.x - d.x;
    const dz = d.target.z - d.z;
    const dist = Math.hypot(dx, dz);
    const moving = dist >= 0.8 && d.pause <= 0;
    if (!moving) {
      d.pause = d.pause > 0 ? d.pause - dt : 4 + Math.random() * 8;
      if (d.pause <= 0) pickDeerTarget(d);
      d.grazing = true;
    } else {
      d.grazing = false;
      const speed = 0.85;
      d.x += (dx / dist) * speed * dt;
      d.z += (dz / dist) * speed * dt;
      d.walkPhase += dt * 4.6;
      const targetRot = Math.atan2(-dz, dx);
      const cur = d.group.rotation.y;
      let diff = targetRot - cur;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      d.group.rotation.y = cur + diff * Math.min(1, dt * 3);
    }

    // Four-beat walk: diagonal pairs out of phase, knees flexing on the
    // swing-through so the legs read as jointed rather than as pendulums.
    const offsets = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5];
    d.legs.forEach((leg, i) => {
      const ph = d.walkPhase + offsets[i];
      const swing = moving ? Math.sin(ph) * 0.4 : 0;
      leg.hip.rotation.z += (swing - leg.hip.rotation.z) * Math.min(1, dt * 10);
      const flex = moving ? Math.max(0, Math.sin(ph - 1.2)) * 0.55 : 0.06;
      leg.knee.rotation.z += (flex - leg.knee.rotation.z) * Math.min(1, dt * 10);
    });

    if (d.grazing) {
      const dip = -1.15 + Math.sin(time * 0.7 + d.phase) * 0.12;
      d.headPivot.rotation.z += (dip - d.headPivot.rotation.z) * Math.min(1, dt * 2);
    } else {
      d.headPivot.rotation.z += (Math.sin(time * 1.7 + d.phase) * 0.05 - d.headPivot.rotation.z) * Math.min(1, dt * 2);
    }
    // Occasional ear-flick and tail-flick idle life.
    d.tail.rotation.x = Math.sin(time * 2.3 + d.phase * 3) > 0.93 ? 0.5 : 0;

    d.group.position.set(d.x, heightAt(d.x, d.z), d.z);
  }

  function updateBird(b, dt, time) {
    b.phase += b.speed * b.dir * dt;
    const x = b.center.x + Math.cos(b.phase) * b.radius;
    const z = b.center.z + Math.sin(b.phase) * b.radius;
    const y = b.height + Math.sin(time * 0.7 + b.phase) * 1.2;
    b.group.position.set(x, y, z);
    const tx = -Math.sin(b.phase) * b.dir;
    const tz = Math.cos(b.phase) * b.dir;
    b.group.lookAt(x + tx, y + Math.sin(time * 0.7 + b.phase) * 0.1, z + tz);
    // Glide-and-flap: bursts of flapping, then wings held in a shallow V.
    const cycle = Math.sin(time * 0.6 + b.phase * 2);
    const flapping = cycle > -0.2;
    const flap = flapping ? Math.sin(time * 11 + b.phase * 3) * 0.75 : 0.25;
    b.wings.forEach((w) => { w.pivot.rotation.z = w.side * flap; });
    b.group.rotation.z = -b.dir * 0.18;
  }

  function updateButterfly(f, time) {
    const x = f.cx + Math.sin(time * f.speed + f.phase) * 2.2 + Math.sin(time * f.speed * 2.3 + f.phase) * 0.7;
    const z = f.cz + Math.cos(time * f.speed * 0.8 + f.phase) * 2.2;
    const y = heightAt(x, z) + 0.7 + Math.sin(time * f.speed * 1.9 + f.phase * 2) * 0.4;
    f.group.position.set(x, Math.max(y, POND.waterY + 0.6), z);
    const flap = 0.15 + (Math.sin(time * 15 + f.phase) * 0.5 + 0.5) * 1.15;
    f.wings.forEach((w) => { w.pivot.rotation.z = w.side * flap; });
    f.group.rotation.y = time * f.speed * 0.5 + f.phase;
    f.group.rotation.x = Math.sin(time * f.speed * 1.3 + f.phase) * 0.2;
  }

  return {
    deer: deerList,
    update(dt, time) {
      deerList.forEach((d) => updateDeer(d, dt, time));
      birds.forEach((b) => updateBird(b, dt, time));
      butterflies.forEach((f) => updateButterfly(f, time));
    },
  };
}
