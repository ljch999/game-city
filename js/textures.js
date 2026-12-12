import * as THREE from 'three';
import { seededRandom } from './noise.js';

// All textures are painted onto canvases at load time, so the site ships
// zero image files but still gets realistic surface detail.

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function toTexture(canvas, { repeat = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Draw a blob and its wrapped copies so the tile has no seams.
function wrappedEllipse(ctx, size, x, y, rx, ry, rot, fill) {
  ctx.fillStyle = fill;
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

export function groundTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = seededRandom(11);
  ctx.fillStyle = '#4c5a35';
  ctx.fillRect(0, 0, size, size);

  // Large soft patches of moss, dirt, and dry litter.
  const patches = ['#57663c', '#4a4a30', '#5d5138', '#465a38', '#54604a'];
  for (let i = 0; i < 60; i++) {
    ctx.globalAlpha = 0.16;
    wrappedEllipse(ctx, size, rng() * size, rng() * size, 40 + rng() * 90, 30 + rng() * 70, rng() * 3, patches[Math.floor(rng() * patches.length)]);
  }
  // Mid-size clumps.
  const clumps = ['#3e4c2b', '#5a6840', '#514732', '#61573b', '#44532f'];
  for (let i = 0; i < 700; i++) {
    ctx.globalAlpha = 0.25 + rng() * 0.3;
    wrappedEllipse(ctx, size, rng() * size, rng() * size, 3 + rng() * 12, 2 + rng() * 8, rng() * 3, clumps[Math.floor(rng() * clumps.length)]);
  }
  // Fine speckle: tiny leaves, twigs, light catches.
  const specks = ['#6d7a4c', '#2f3a22', '#7a6a45', '#5d6d42', '#8a7a52'];
  for (let i = 0; i < 4000; i++) {
    ctx.globalAlpha = 0.3 + rng() * 0.4;
    wrappedEllipse(ctx, size, rng() * size, rng() * size, 0.7 + rng() * 2.2, 0.5 + rng() * 1.4, rng() * 3, specks[Math.floor(rng() * specks.length)]);
  }
  ctx.globalAlpha = 1;
  return toTexture(canvas, { repeat: 48 });
}

export function barkTexture() {
  const w = 256;
  const h = 512;
  const { canvas, ctx } = makeCanvas(w, h);
  const rng = seededRandom(23);
  ctx.fillStyle = '#584838';
  ctx.fillRect(0, 0, w, h);

  // Vertical fissures and ridges.
  for (let i = 0; i < 90; i++) {
    const x0 = rng() * w;
    const dark = rng() > 0.45;
    ctx.strokeStyle = dark ? 'rgba(38, 30, 22, 0.55)' : 'rgba(122, 104, 80, 0.4)';
    ctx.lineWidth = dark ? 2 + rng() * 5 : 1 + rng() * 3;
    for (const ox of [-w, 0, w]) {
      ctx.beginPath();
      let x = x0 + ox;
      ctx.moveTo(x, -20);
      for (let y = 0; y <= h + 20; y += 32) {
        x += (rng() - 0.5) * 14;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // Horizontal cracks and knots.
  for (let i = 0; i < 60; i++) {
    ctx.strokeStyle = 'rgba(30, 24, 18, 0.4)';
    ctx.lineWidth = 1 + rng() * 2;
    const x = rng() * w;
    const y = rng() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 8 + rng() * 26, y + (rng() - 0.5) * 8);
    ctx.stroke();
  }
  // Moss spots near random areas.
  for (let i = 0; i < 50; i++) {
    ctx.globalAlpha = 0.2 + rng() * 0.2;
    wrappedEllipse(ctx, w, rng() * w, rng() * h, 3 + rng() * 9, 2 + rng() * 6, rng() * 3, '#4a5c34');
  }
  ctx.globalAlpha = 1;
  const tex = toTexture(canvas);
  tex.repeat.set(1.5, 2);
  return tex;
}

// Grayscale leaf cluster with alpha, tinted per-instance at render time.
export function leafClusterTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = seededRandom(37);
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const leaves = 520;
  for (let i = 0; i < leaves; i++) {
    // Gaussian-ish clustering toward the center, ragged at the edges.
    const a = rng() * Math.PI * 2;
    const r = (rng() + rng()) * 0.5 * (size * 0.5);
    const x = cx + Math.cos(a) * r;
    const y = cx + Math.sin(a) * r;
    const edge = r / (size * 0.5);
    if (rng() < edge * edge * 0.85) continue;
    const shade = 90 + Math.floor(rng() * 135 - edge * 40);
    const g = Math.max(45, Math.min(228, shade));
    ctx.fillStyle = `rgba(${g - 14}, ${g}, ${g - 20}, ${0.95})`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rng() * Math.PI * 2);
    const lw = 4 + rng() * 8;
    const lh = lw * (0.4 + rng() * 0.3);
    ctx.beginPath();
    ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = toTexture(canvas, { repeat: 1 });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Grayscale grass tuft with alpha, tinted per-instance.
export function grassTuftTexture() {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = seededRandom(51);
  ctx.clearRect(0, 0, size, size);
  const blades = 17;
  for (let i = 0; i < blades; i++) {
    const baseX = size * (0.2 + rng() * 0.6);
    const topX = baseX + (rng() - 0.5) * size * 0.5;
    const topY = size * (0.05 + rng() * 0.3);
    const width = 2.5 + rng() * 3.5;
    const g = 120 + Math.floor(rng() * 100);
    ctx.fillStyle = `rgb(${g - 12}, ${g}, ${g - 22})`;
    ctx.beginPath();
    ctx.moveTo(baseX - width, size);
    ctx.quadraticCurveTo(baseX - width * 0.4, (topY + size) / 2, topX, topY);
    ctx.quadraticCurveTo(baseX + width * 0.4, (topY + size) / 2, baseX + width, size);
    ctx.closePath();
    ctx.fill();
  }
  const tex = toTexture(canvas, { repeat: 1 });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Hanging vine strip with leaflets, grayscale for per-instance tinting.
export function vineTexture() {
  const w = 64;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  const rng = seededRandom(87);
  ctx.clearRect(0, 0, w, h);
  for (let strand = 0; strand < 2; strand++) {
    let x = w * (0.35 + rng() * 0.3);
    const g0 = 100 + Math.floor(rng() * 60);
    ctx.strokeStyle = `rgb(${g0 - 14}, ${g0}, ${g0 - 22})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 20) {
      x += (rng() - 0.5) * 10;
      x = Math.max(8, Math.min(w - 8, x));
      ctx.lineTo(x, y);
      if (y > 8 && rng() > 0.3) {
        const g = 110 + Math.floor(rng() * 90);
        ctx.fillStyle = `rgba(${g - 14}, ${g}, ${g - 24}, 0.95)`;
        ctx.save();
        ctx.translate(x + (rng() - 0.5) * 8, y);
        ctx.rotate(rng() * Math.PI);
        ctx.beginPath();
        ctx.ellipse(0, 0, 4 + rng() * 5, 2.5 + rng() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.stroke();
  }
  const tex = toTexture(canvas, { repeat: 1 });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Fern frond fan with alpha, grayscale for tinting.
export function fernTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const rng = seededRandom(63);
  ctx.clearRect(0, 0, size, size);
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const a = -Math.PI / 2 + (i - fronds / 2) * 0.36 + (rng() - 0.5) * 0.15;
    const len = size * (0.34 + rng() * 0.14);
    const bx = size / 2;
    const by = size * 0.98;
    const tx = bx + Math.cos(a) * len;
    const ty = by + Math.sin(a) * len * 1.9;
    const g = 110 + Math.floor(rng() * 80);
    ctx.strokeStyle = `rgb(${g - 16}, ${g}, ${g - 24})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + Math.cos(a) * len * 0.5, by + Math.sin(a) * len, tx, ty);
    ctx.stroke();
    // Leaflets along the frond.
    for (let s = 0.15; s < 1; s += 0.07) {
      const px = bx + (tx - bx) * s;
      const py = by + (ty - by) * s;
      const size2 = (1 - s) * 9 + 2;
      ctx.fillStyle = `rgba(${g - 20}, ${g - 6}, ${g - 28}, 0.9)`;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.ellipse(0, 0, size2, size2 * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = toTexture(canvas, { repeat: 1 });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
