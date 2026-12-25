const HALF_PI = 1.5707963267948966;
export const TURN = 65536;
const QUARTER = TURN / 4;

function sinQuarter(u) {
  const x = (u / QUARTER) * HALF_PI;
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800))))));
}

export function sinTurn(units) {
  const u = ((units % TURN) + TURN) % TURN;
  if (u < QUARTER) return sinQuarter(u);
  if (u < 2 * QUARTER) return sinQuarter(2 * QUARTER - u);
  if (u < 3 * QUARTER) return -sinQuarter(u - 2 * QUARTER);
  return -sinQuarter(TURN - u);
}

export function cosTurn(units) {
  return sinTurn(units + QUARTER);
}

export function lookDirection(yaw, pitch) {
  const cp = cosTurn(pitch);
  return [-sinTurn(yaw) * cp, sinTurn(pitch), -cosTurn(yaw) * cp];
}

export function createRandom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (n) => Math.floor(next() * n);
  return next;
}

export function randomUnit(random) {
  for (;;) {
    const x = random() * 2 - 1;
    const y = random() * 2 - 1;
    const z = random() * 2 - 1;
    const l2 = x * x + y * y + z * z;
    if (l2 > 0.01 && l2 <= 1) {
      const l = Math.sqrt(l2);
      return [x / l, y / l, z / l];
    }
  }
}

function lattice(x, y, z, seed) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2147483648 - 1;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function noise3(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(z - zi);
  const a = lattice(xi, yi, zi, seed);
  const b = lattice(xi + 1, yi, zi, seed);
  const c = lattice(xi, yi + 1, zi, seed);
  const d = lattice(xi + 1, yi + 1, zi, seed);
  const e = lattice(xi, yi, zi + 1, seed);
  const f = lattice(xi + 1, yi, zi + 1, seed);
  const g = lattice(xi, yi + 1, zi + 1, seed);
  const h = lattice(xi + 1, yi + 1, zi + 1, seed);
  const p = a + (b - a) * u;
  const q = c + (d - c) * u;
  const r = e + (f - e) * u;
  const s = g + (h - g) * u;
  const m = p + (q - p) * v;
  const n = r + (s - r) * v;
  return m + (n - m) * w;
}

export function smoothMin(a, b, k) {
  const h = k - Math.abs(a - b);
  const m = a < b ? a : b;
  return h > 0 ? m - (h * h) / (4 * k) : m;
}

export function smoothMax(a, b, k) {
  return -smoothMin(-a, -b, k);
}
