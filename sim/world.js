import { createRandom, noise3, smoothMin, smoothMax, randomUnit, cosTurn, sinTurn, TURN } from './math.js';

export const CELL = 0.5;
export const NX = 96;
export const NY = 48;
export const NZ = 96;
export const WATER_LEVEL = 4.7;
export const CENTER = [24, 24];
const LIMIT = 1.5;

export const KINDS = [
  { name: 'akwamaryn', segments: 4, points: 4 },
  { name: 'różowy kwarc', segments: 5, points: 8 },
  { name: 'cytryn', segments: 7, points: 16 }
];

export const cellIndex = (x, y, z) => x + NX * (y + NY * z);

function layout(random) {
  const chambers = [{ x: 24, y: 9.5, z: 24, rx: 13.5, ry: 8.5, rz: 13.5, floor: 5.1, main: true }];
  const count = 5;
  const start = random.int(TURN);
  for (let i = 0; i < count; i++) {
    const angle = start + Math.floor((TURN / count) * (i + random.range(-0.16, 0.16)));
    const distance = random.range(16.5, 17.5);
    const floor = random.range(4.8, 9.5);
    const rx = random.range(4.2, 5.4);
    const rz = random.range(4.2, 5.4);
    const ry = random.range(3.4, 4.8);
    chambers.push({
      x: 24 + cosTurn(angle) * distance,
      y: floor + ry * 0.55,
      z: 24 + sinTurn(angle) * distance,
      rx, ry, rz, floor
    });
  }
  const tunnels = [];
  for (let i = 1; i <= count; i++) {
    const c = chambers[i];
    const n = chambers[(i % count) + 1];
    tunnels.push({ a: [24, 6.8, 24], b: [c.x, c.floor + 1.5, c.z], r: random.range(1.7, 2.2) });
    if (random() < 0.6) tunnels.push({ a: [c.x, c.floor + 1.4, c.z], b: [n.x, n.floor + 1.4, n.z], r: random.range(1.4, 1.8) });
  }
  return { chambers, tunnels };
}

function capsule(x, y, z, t) {
  const bx = t.b[0] - t.a[0];
  const by = t.b[1] - t.a[1];
  const bz = t.b[2] - t.a[2];
  const px = x - t.a[0];
  const py = y - t.a[1];
  const pz = z - t.a[2];
  let h = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = px - bx * h;
  const dy = py - by * h;
  const dz = pz - bz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - t.r;
}

function floorOf(c, x, z, relief) {
  if (!c.main) return c.floor + relief * 0.35;
  const dx = x - c.x;
  const dz = z - c.z;
  const r2 = dx * dx + dz * dz;
  let h = c.floor + relief * 0.45 + r2 * 0.004;
  if (r2 < 72) {
    const k = 1 - r2 / 72;
    h -= 2.6 * k * (0.6 + 0.4 * k);
  }
  if (r2 < 9) h += 2.7 * (1 - r2 / 9);
  return h;
}

function fill(density, plan, seed) {
  const relief = new Float32Array(NX * NZ);
  for (let z = 0; z < NZ; z++) {
    for (let x = 0; x < NX; x++) {
      relief[x + NX * z] = noise3(x * 0.11, 3.7, z * 0.11, seed ^ 0x51) + 0.4 * noise3(x * 0.31, 9.1, z * 0.31, seed ^ 0x52);
    }
  }
  for (let z = 0; z < NZ; z++) {
    const wz = z * CELL;
    for (let y = 0; y < NY; y++) {
      const wy = y * CELL;
      for (let x = 0; x < NX; x++) {
        const wx = x * CELL;
        let d = 1e3;
        for (const c of plan.chambers) {
          const ex = (wx - c.x) / c.rx;
          const ey = (wy - c.y) / c.ry;
          const ez = (wz - c.z) / c.rz;
          const m = c.rx < c.ry ? c.rx : c.ry;
          const e = (Math.sqrt(ex * ex + ey * ey + ez * ez) - 1) * m;
          if (e > 4) continue;
          const f = floorOf(c, wx, wz, relief[x + NX * z]) - wy;
          d = smoothMin(d, smoothMax(e, f, 0.9), 1.2);
        }
        for (const t of plan.tunnels) d = smoothMin(d, capsule(wx, wy, wz, t), 1.4);
        if (d < 3.5) {
          const rough = wy > WATER_LEVEL + 2 ? 1 : 0.35;
          d += rough * (0.95 * noise3(wx * 0.33, wy * 0.42, wz * 0.33, seed) + 0.4 * noise3(wx * 0.85, wy * 0.85, wz * 0.85, seed ^ 0x77));
        }
        density[cellIndex(x, y, z)] = d;
      }
    }
  }
}

function sampleRaw(density, x, y, z) {
  const gx = x / CELL;
  const gy = y / CELL;
  const gz = z / CELL;
  const xi = Math.floor(gx);
  const yi = Math.floor(gy);
  const zi = Math.floor(gz);
  if (xi < 0 || yi < 0 || zi < 0 || xi >= NX - 1 || yi >= NY - 1 || zi >= NZ - 1) return LIMIT;
  const u = gx - xi;
  const v = gy - yi;
  const w = gz - zi;
  const i = cellIndex(xi, yi, zi);
  const sy = NX;
  const sz = NX * NY;
  const a = density[i] + (density[i + 1] - density[i]) * u;
  const b = density[i + sy] + (density[i + sy + 1] - density[i + sy]) * u;
  const c = density[i + sz] + (density[i + sz + 1] - density[i + sz]) * u;
  const d = density[i + sy + sz] + (density[i + sy + sz + 1] - density[i + sy + sz]) * u;
  const e = a + (b - a) * v;
  const f = c + (d - c) * v;
  return e + (f - e) * w;
}

export const sample = sampleRaw;

export function gradient(density, x, y, z) {
  const h = 0.3;
  const gx = sampleRaw(density, x + h, y, z) - sampleRaw(density, x - h, y, z);
  const gy = sampleRaw(density, x, y + h, z) - sampleRaw(density, x, y - h, z);
  const gz = sampleRaw(density, x, y, z + h) - sampleRaw(density, x, y, z - h);
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
  return l < 1e-6 ? [0, -1, 0] : [gx / l, gy / l, gz / l];
}

export function castRock(density, ox, oy, oz, dx, dy, dz, reach) {
  const step = 0.12;
  let previous = 0;
  for (let t = step; t <= reach; t += step) {
    if (sampleRaw(density, ox + dx * t, oy + dy * t, oz + dz * t) > 0) {
      let lo = previous;
      let hi = t;
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2;
        if (sampleRaw(density, ox + dx * m, oy + dy * m, oz + dz * m) > 0) hi = m;
        else lo = m;
      }
      return hi;
    }
    previous = t;
  }
  return -1;
}

function addSpikes(density, plan, random) {
  for (let i = 0; i < 70; i++) {
    const c = plan.chambers[i % 2 === 0 ? 0 : 1 + random.int(plan.chambers.length - 1)];
    const x = c.x + random.range(-0.85, 0.85) * c.rx;
    const z = c.z + random.range(-0.85, 0.85) * c.rz;
    const up = random() < 0.68;
    if (sampleRaw(density, x, c.y, z) > -0.6) continue;
    const t = castRock(density, x, c.y, z, 0, up ? 1 : -1, 0, 12);
    if (t < 1.5) continue;
    const base = up ? c.y + t : c.y - t;
    if (!up && base < WATER_LEVEL + 0.3) continue;
    const length = (up ? random.range(0.25, 0.6) : random.range(0.15, 0.35)) * t + 0.6;
    const radius = random.range(0.45, 0.95) + length * 0.06;
    const lx = random.range(-0.06, 0.06);
    const lz = random.range(-0.06, 0.06);
    const y0 = up ? base - length : base - 0.8;
    const y1 = up ? base + 0.8 : base + length;
    const reach = radius + 1.5;
    for (let gz = Math.max(0, Math.floor((z - reach) / CELL)); gz <= Math.min(NZ - 1, (z + reach) / CELL); gz++) {
      for (let gy = Math.max(0, Math.floor(y0 / CELL) - 2); gy <= Math.min(NY - 1, y1 / CELL + 2); gy++) {
        for (let gx = Math.max(0, Math.floor((x - reach) / CELL)); gx <= Math.min(NX - 1, (x + reach) / CELL); gx++) {
          const h = up ? base - gy * CELL : gy * CELL - base;
          const k = 1 - h / length;
          const w = k > 1.4 ? 1.4 : k;
          const px = gx * CELL - x - lx * h;
          const pz = gz * CELL - z - lz * h;
          const cone = w <= 0 ? w * length : radius * (0.25 * w + 0.75 * w * w) - Math.sqrt(px * px + pz * pz);
          const j = cellIndex(gx, gy, gz);
          density[j] = smoothMax(density[j], cone, 0.5);
        }
      }
    }
  }
}

function raiseMonolith(density) {
  for (let z = 40; z <= 56; z++) {
    for (let y = 6; y <= 20; y++) {
      for (let x = 40; x <= 56; x++) {
        const px = x * CELL - 24;
        const pz = z * CELL - 24;
        const radius = 0.95 - (y * CELL - 4.5) * 0.24;
        const i = cellIndex(x, y, z);
        density[i] = smoothMax(density[i], radius - Math.sqrt(px * px + pz * pz), 0.4);
      }
    }
  }
}

function placeDeposits(density, plan, random) {
  const deposits = [];
  const farEnough = (p, gap) => deposits.every((d) => {
    const x = d.x - p[0];
    const y = d.y - p[1];
    const z = d.z - p[2];
    return x * x + y * y + z * z > gap * gap;
  });
  const add = (p, n, kind, hidden) => {
    deposits.push({
      id: deposits.length, x: p[0], y: p[1], z: p[2], nx: n[0], ny: n[1], nz: n[2],
      kind, hidden, segment: 0, hp: 0, alive: true, ox: 0, oy: 0, oz: 0
    });
  };
  for (let tries = 0; tries < 1200 && deposits.length < 34; tries++) {
    const c = plan.chambers[tries % plan.chambers.length];
    const dir = randomUnit(random);
    dir[1] = dir[1] * 0.45 - 0.12;
    const l = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);
    const oy = c.floor + 2;
    const t = castRock(density, c.x, oy, c.z, dir[0] / l, dir[1] / l, dir[2] / l, 18);
    if (t < 2.2) continue;
    const hit = [c.x + (dir[0] / l) * t, oy + (dir[1] / l) * t, c.z + (dir[2] / l) * t];
    if (hit[1] < WATER_LEVEL + 0.25) continue;
    const down = castRock(density, hit[0] - (dir[0] / l) * 1.2, hit[1] - (dir[1] / l) * 1.2, hit[2] - (dir[2] / l) * 1.2, 0, -1, 0, 4);
    if (down < 0) continue;
    const g = gradient(density, hit[0], hit[1], hit[2]);
    const n = [-g[0], -g[1], -g[2]];
    const p = [hit[0] + n[0] * 0.35, hit[1] + n[1] * 0.35, hit[2] + n[2] * 0.35];
    if (!farEnough(p, 2.4)) continue;
    const roll = random();
    add(p, n, roll < 0.6 ? 0 : roll < 0.92 ? 1 : 2, false);
  }
  const visible = deposits.length;
  for (let tries = 0; tries < 800 && deposits.length < visible + 14; tries++) {
    const c = plan.chambers[random.int(plan.chambers.length)];
    const dir = randomUnit(random);
    dir[1] *= 0.12;
    const l = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);
    const t = castRock(density, c.x, c.floor + 1.5, c.z, dir[0] / l, dir[1] / l, dir[2] / l, 18);
    if (t < 2) continue;
    const depth = t + random.range(1.6, 2.8);
    const p = [c.x + (dir[0] / l) * depth, c.floor + 1.5 + (dir[1] / l) * depth, c.z + (dir[2] / l) * depth];
    if (p[0] < 3 || p[2] < 3 || p[0] > 44.5 || p[2] > 44.5 || p[1] < WATER_LEVEL + 0.4) continue;
    if (sampleRaw(density, p[0], p[1], p[2]) < 1.2 || !farEnough(p, 2.4)) continue;
    add(p, [-dir[0] / l, -dir[1] / l, -dir[2] / l], random() < 0.45 ? 1 : 2, true);
  }
  return deposits;
}

function findSpawn(density, random) {
  const start = random.int(TURN);
  for (let i = 0; i < 64; i++) {
    const angle = start + i * 1024;
    const x = 24 + cosTurn(angle) * 10;
    const z = 24 + sinTurn(angle) * 10;
    if (sampleRaw(density, x, 7.5, z) > -1) continue;
    const t = castRock(density, x, 7.5, z, 0, -1, 0, 6);
    if (t < 0) continue;
    const y = 7.5 - t;
    if (y < WATER_LEVEL + 0.2) continue;
    if (castRock(density, x, y + 1.6, z, -cosTurn(angle), 0, -sinTurn(angle), 7) > 0) continue;
    return { x, y: y + 0.1, z, yaw: (((TURN / 4 - angle) % TURN) + TURN) % TURN };
  }
  return { x: 24, y: 9, z: 33, yaw: 0 };
}

export function createWorld(seed) {
  const random = createRandom(seed);
  const plan = layout(random);
  const density = new Float32Array(NX * NY * NZ);
  fill(density, plan, seed | 0);
  addSpikes(density, plan, random);
  raiseMonolith(density);
  for (let z = 0; z < NZ; z++) {
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const i = cellIndex(x, y, z);
        const edge = x < 2 || y < 2 || z < 2 || x >= NX - 2 || y >= NY - 2 || z >= NZ - 2;
        const d = density[i];
        density[i] = edge ? LIMIT : d > LIMIT ? LIMIT : d < -LIMIT ? -LIMIT : d;
      }
    }
  }
  const deposits = placeDeposits(density, plan, random);
  const spawn = findSpawn(density, random);
  return { seed, density, deposits, spawn, chambers: plan.chambers };
}
