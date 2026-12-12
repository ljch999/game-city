import * as THREE from 'three';
import { WORLD, POND, PLAYER } from './config.js';
import { heightAt, waterDepthAt, surfaceAt } from './terrain.js';

// First-person controller: pointer-lock mouse look, WASD walking with head
// bob, circle collision against trunks, swimming and diving in the pond,
// and basic two-thumb touch controls for phones.

export class Player {
  constructor(camera, canvas, { colliders, onStep, onWaterChange }) {
    this.camera = camera;
    this.canvas = canvas;
    this.colliders = colliders;
    this.onStep = onStep;
    this.onWaterChange = onWaterChange;

    this.position = new THREE.Vector3(PLAYER.start.x, 0, PLAYER.start.z);
    this.position.y = heightAt(this.position.x, this.position.z) + PLAYER.eye;
    this.yaw = Math.atan2(-(POND.x - this.position.x), -(POND.z - this.position.z));
    this.pitch = 0;
    this.keys = new Set();
    this.swimming = false;
    this.underwater = false;
    this.vertVel = 0;
    this.bobPhase = 0;
    this.stepDistance = 0;
    this.snowy = false;
    this.moving = false;

    this.touch = { move: null, look: null, moveVec: { x: 0, y: 0 } };
    this.bindEvents();
  }

  bindEvents() {
    document.addEventListener('keydown', (e) => this.keys.add(e.code));
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.45, 1.45);
    });

    const opts = { passive: false };
    this.canvas.addEventListener('touchstart', (e) => this.onTouchStart(e), opts);
    this.canvas.addEventListener('touchmove', (e) => this.onTouchMove(e), opts);
    this.canvas.addEventListener('touchend', (e) => this.onTouchEnd(e), opts);
    this.canvas.addEventListener('touchcancel', (e) => this.onTouchEnd(e), opts);
  }

  onTouchStart(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const isLeft = t.clientX < window.innerWidth / 2;
      if (isLeft && !this.touch.move) {
        this.touch.move = { id: t.identifier, x: t.clientX, y: t.clientY };
      } else if (!isLeft && !this.touch.look) {
        this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }
  }

  onTouchMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.touch.move && t.identifier === this.touch.move.id) {
        const dx = t.clientX - this.touch.move.x;
        const dy = t.clientY - this.touch.move.y;
        const mag = Math.min(1, Math.hypot(dx, dy) / 60);
        const ang = Math.atan2(dx, dy);
        this.touch.moveVec = { x: Math.sin(ang) * mag, y: Math.cos(ang) * mag };
      } else if (this.touch.look && t.identifier === this.touch.look.id) {
        this.yaw -= (t.clientX - this.touch.look.x) * 0.005;
        this.pitch = THREE.MathUtils.clamp(this.pitch - (t.clientY - this.touch.look.y) * 0.005, -1.45, 1.45);
        this.touch.look.x = t.clientX;
        this.touch.look.y = t.clientY;
      }
    }
  }

  onTouchEnd(e) {
    for (const t of e.changedTouches) {
      if (this.touch.move && t.identifier === this.touch.move.id) {
        this.touch.move = null;
        this.touch.moveVec = { x: 0, y: 0 };
      }
      if (this.touch.look && t.identifier === this.touch.look.id) this.touch.look = null;
    }
  }

  moveInput() {
    let fwd = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    fwd += -this.touch.moveVec.y;
    strafe += this.touch.moveVec.x;
    const len = Math.hypot(fwd, strafe);
    if (len > 1) {
      fwd /= len;
      strafe /= len;
    }
    return { fwd, strafe };
  }

  collide(nx, nz) {
    let x = nx;
    let z = nz;
    for (const c of this.colliders.nearby(x, z)) {
      const dx = x - c.x;
      const dz = z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = c.r + PLAYER.radius;
      if (dist < minDist && dist > 0.0001) {
        const push = (minDist - dist) / dist;
        x += dx * push;
        z += dz * push;
      }
    }
    const fromCenter = Math.hypot(x, z);
    if (fromCenter > WORLD.radius) {
      x *= WORLD.radius / fromCenter;
      z *= WORLD.radius / fromCenter;
    }
    return { x, z };
  }

  update(dt) {
    const { fwd, strafe } = this.moveInput();
    const inputLen = Math.hypot(fwd, strafe);
    this.moving = inputLen > 0.05;

    const depthHere = waterDepthAt(this.position.x, this.position.z);
    const wasSwimming = this.swimming;
    this.swimming = depthHere > 0.85;

    const speed = this.swimming ? PLAYER.swimSpeed : PLAYER.walkSpeed;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const vx = (-sin * fwd + cos * strafe) * speed;
    const vz = (-cos * fwd - sin * strafe) * speed;

    const prevX = this.position.x;
    const prevZ = this.position.z;
    const solved = this.collide(this.position.x + vx * dt, this.position.z + vz * dt);
    this.position.x = solved.x;
    this.position.z = solved.z;

    const ground = heightAt(this.position.x, this.position.z);

    if (this.swimming) {
      let vert = 0;
      if (this.keys.has('Space')) vert += 2.2;
      if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) vert -= 2.2;
      if (vert === 0) {
        const surfaceTarget = POND.waterY + 0.15;
        vert = THREE.MathUtils.clamp((surfaceTarget - this.position.y) * 1.2, -0.6, 0.9);
      }
      this.vertVel = THREE.MathUtils.lerp(this.vertVel, vert, dt * 4);
      this.position.y += this.vertVel * dt;
      this.position.y = THREE.MathUtils.clamp(this.position.y, ground + 0.55, POND.waterY + 0.35);
      this.stepDistance += Math.hypot(vx, vz) * dt;
      if (this.stepDistance > 2.6) {
        this.stepDistance = 0;
        if (this.moving) this.onStep('swim');
      }
    } else {
      const targetY = ground + PLAYER.eye;
      this.position.y = THREE.MathUtils.lerp(this.position.y, targetY, Math.min(1, dt * 12));
      this.vertVel = 0;
      // Footsteps ride the head-bob itself: one footfall per bob dip, driven
      // by the distance actually covered after collision, so the sound can
      // never drift against the visible motion or keep walking into a tree.
      const moved = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
      if (this.moving && moved > 0.0005) {
        const prevPhase = this.bobPhase;
        this.bobPhase += moved * 1.65;
        if (Math.floor(this.bobPhase / Math.PI) > Math.floor(prevPhase / Math.PI)) {
          this.onStep(surfaceAt(this.position.x, this.position.z, this.snowy));
        }
      }
    }

    const wasUnder = this.underwater;
    this.underwater = this.swimming && this.position.y < POND.waterY - 0.12;
    if (wasUnder !== this.underwater || wasSwimming !== this.swimming) {
      this.onWaterChange({ swimming: this.swimming, underwater: this.underwater });
    }

    const bob = this.swimming ? 0 : Math.sin(this.bobPhase) * 0.055 * Math.min(1, inputLen * 2);
    this.camera.position.set(this.position.x, this.position.y + bob, this.position.z);
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotateY(this.yaw);
    this.camera.rotateX(this.pitch);
    if (!this.swimming && this.moving) {
      this.camera.rotateZ(Math.sin(this.bobPhase * 0.5) * 0.006);
    }
  }
}
