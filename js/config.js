// World layout, player physics, and weather presets.

export const WORLD = {
  radius: 106,
  size: 240,
  segments: 128,
  treeCount: 680,
  saplingCount: 320,
  bushCount: 480,
  fernCount: 1100,
  grassCount: 3800,
  vineCount: 380,
  flowerCount: 150,
  rockCount: 70,
  waterPlantCount: 240,
};

export const POND = {
  x: 36,
  z: -30,
  r: 16,
  rimR: 22,
  mudR: 21,
  clearR: 33,
  waterY: -0.7,
  depth: 4.4,
  waterRadius: 15.5,
};

// The sunset viewpoint: a grassy rise west of the pond with an open view
// across the water toward the low sun.
export const VISTA = {
  x: -12,
  z: -28,
  radius: 15,
  height: 4.2,
  corridorHalfWidth: 13,
};

export const PLAYER = {
  eye: 1.65,
  walkSpeed: 4.2,
  swimSpeed: 2.4,
  stepLen: 2.1,
  radius: 0.38,
  // Inside the woods north of the clearing: full canopy overhead, with the
  // pond glinting far ahead through the trunks.
  start: { x: 46.9, z: 12.6 },
};

export const KEY_WEATHER = {
  Digit1: 'sunny',
  Digit2: 'sunset',
  Digit3: 'overcast',
  Digit4: 'rain',
  Digit5: 'snow',
  Digit6: 'night',
};

// Each preset fully describes sky, fog, lights, wind, particles, and ambience.
// sky: null means plain background color; otherwise the atmosphere shader.
export const WEATHER_PRESETS = {
  sunny: {
    bg: 0x9fc7e8, fog: 0x323c2c, fogDensity: 0.027,
    sun: 0xfff2dd, sunIntensity: 3.2, sunPos: [45, 70, -15],
    hemiSky: 0x82a081, hemiGround: 0x63513a, hemiIntensity: 0.62,
    sky: { turbidity: 6, rayleigh: 1.6, elevation: 48, azimuth: 115, mie: 0.004 },
    wind: 0.45, rainFall: false, snowfall: false, fireflies: false, stars: false,
    shafts: true, shadows: true, snowGround: 0,
    audio: { wind: 0.1, rain: 0, crickets: 0.2, birds: 0.8, owls: false, thunder: false },
  },
  sunset: {
    bg: 0xe8955a, fog: 0x84705a, fogDensity: 0.012,
    sun: 0xffb870, sunIntensity: 2.0, sunPos: [130, 22, -24],
    hemiSky: 0xb69a74, hemiGround: 0x2e3322, hemiIntensity: 0.55,
    sky: { turbidity: 10, rayleigh: 4, elevation: 12, azimuth: 78, mie: 0.055 },
    wind: 0.3, rainFall: false, snowfall: false, fireflies: false, stars: false,
    shafts: false, shadows: true, snowGround: 0,
    audio: { wind: 0.08, rain: 0, crickets: 0.4, birds: 0.35, owls: false, thunder: false },
  },
  overcast: {
    bg: 0x9aa5a8, fog: 0x49544b, fogDensity: 0.030,
    sun: 0xdde4e8, sunIntensity: 0.9, sunPos: [40, 65, 10],
    hemiSky: 0xaab5b0, hemiGround: 0x3a453a, hemiIntensity: 0.75,
    sky: null,
    wind: 0.6, rainFall: false, snowfall: false, fireflies: false, stars: false,
    shafts: false, shadows: false, snowGround: 0,
    audio: { wind: 0.28, rain: 0, crickets: 0.18, birds: 0.4, owls: false, thunder: false },
  },
  rain: {
    bg: 0x6b7a80, fog: 0x39443c, fogDensity: 0.034,
    sun: 0xaab8c2, sunIntensity: 0.55, sunPos: [40, 65, 10],
    hemiSky: 0x9daab0, hemiGround: 0x333e33, hemiIntensity: 0.65,
    sky: null,
    wind: 0.85, rainFall: true, snowfall: false, fireflies: false, stars: false,
    shafts: false, shadows: false, snowGround: 0,
    audio: { wind: 0.32, rain: 0.65, crickets: 0.08, birds: 0.05, owls: false, thunder: true },
  },
  snow: {
    bg: 0xdce6ee, fog: 0x9fadb4, fogDensity: 0.028,
    sun: 0xeef4fa, sunIntensity: 1.4, sunPos: [40, 60, 0],
    hemiSky: 0xe2ecf4, hemiGround: 0x9aa4a0, hemiIntensity: 0.95,
    sky: null,
    wind: 0.5, rainFall: false, snowfall: true, fireflies: false, stars: false,
    shafts: false, shadows: false, snowGround: 1,
    audio: { wind: 0.35, rain: 0, crickets: 0, birds: 0.1, owls: false, thunder: false },
  },
  night: {
    bg: 0x050a14, fog: 0x0a1420, fogDensity: 0.042,
    sun: 0xa8c0e8, sunIntensity: 0.7, sunPos: [-30, 55, 30],
    hemiSky: 0x2a3a58, hemiGround: 0x10160f, hemiIntensity: 0.34,
    sky: null,
    wind: 0.35, rainFall: false, snowfall: false, fireflies: true, stars: true,
    shafts: false, shadows: false, snowGround: 0,
    audio: { wind: 0.12, rain: 0, crickets: 0.9, birds: 0, owls: true, thunder: false },
  },
};
