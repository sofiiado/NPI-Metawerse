import { createWorld, sample, gradient, castRock, cellIndex, CELL, NX, NY, NZ, WATER_LEVEL, KINDS } from './world.js';
import { createRandom, lookDirection, randomUnit, sinTurn, cosTurn, TURN } from './math.js';

export const VERSION = 1;
export const TICK_RATE = 60;
export const RUN_TICKS = 180 * TICK_RATE;
export const CHECKPOINT_TICKS = 5 * TICK_RATE;
export const REACH = 5.5;
export const DEPOSIT_RADIUS = 0.75;
export const CORE_RADIUS = 0.2;
export const EYE_HEIGHT = 1.6;
export const PULSE_COOLDOWN = 8 * TICK_RATE;
export const MAX_TURN = 8191;
export const MAX_PITCH = 15500;
export const SEGMENT_HP = 90;

export const KEY = { FORWARD: 1, BACK: 2, LEFT: 4, RIGHT: 8, JUMP: 16, MINE: 32, PULSE: 64, SPRINT: 128 };

const DT = 1 / TICK_RATE;
const BODY = [0.35, 0.9, 1.45];
const BODY_RADIUS = 0.34;
const CARVE_RADIUS = 0.95;

function mix(h, v) {
  h = Math.imul(h ^ v, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  return (h ^ (h >>> 13)) >>> 0;
}

function shiftCore(deposit, random) {
  let best = null;
  let bestGap = -1;
  for (let i = 0; i < 6; i++) {
    const u = randomUnit(random);
    const facing = u[0] * deposit.nx + u[1] * deposit.ny + u[2] * deposit.nz;
    if (facing < 0) {
      u[0] = -u[0];
      u[1] = -u[1];
      u[2] = -u[2];
    }
    const x = u[0] * 0.55;
    const y = u[1] * 0.55;
    const z = u[2] * 0.55;
    const gap = (x - deposit.ox) * (x - deposit.ox) + (y - deposit.oy) * (y - deposit.oy) + (z - deposit.oz) * (z - deposit.oz);
    if (gap > bestGap) {
      bestGap = gap;
      best = [x, y, z];
    }
  }
  deposit.ox = best[0];
  deposit.oy = best[1];
  deposit.oz = best[2];
}

export function createSimulation(seed) {
  const world = createWorld(seed);
  const { density, deposits, spawn } = world;
  const random = createRandom(seed ^ 0x5bd1e995);
  for (const d of deposits) {
    d.hp = SEGMENT_HP;
    shiftCore(d, random);
  }
  const player = { x: spawn.x, y: spawn.y, z: spawn.z, vx: 0, vy: 0, vz: 0, yaw: spawn.yaw, pitch: 0, grounded: false };
  const state = {
    tick: 0, score: 0, combo: 0, lastBreak: -10000, pulseReady: 0,
    hashA: mix(seed >>> 0, VERSION), hashB: mix(VERSION, seed >>> 0),
    aim: { kind: 'none', distance: 0, deposit: -1, onCore: false }
  };
  const events = [];

  const absorb = (v) => {
    state.hashA = mix(state.hashA, v | 0);
    state.hashB = mix(state.hashB, (v | 0) + 0x3c6ef372);
  };

  function carve(cx, cy, cz) {
    const lo = (c) => Math.max(2, Math.ceil((c - CARVE_RADIUS - 0.6) / CELL));
    const hi = (c, n) => Math.min(n - 3, Math.floor((c + CARVE_RADIUS + 0.6) / CELL));
    const x0 = lo(cx), x1 = hi(cx, NX), y0 = lo(cy), y1 = hi(cy, NY), z0 = lo(cz), z1 = hi(cz, NZ);
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x * CELL - cx;
          const dy = y * CELL - cy;
          const dz = z * CELL - cz;
          const cut = Math.sqrt(dx * dx + dy * dy + dz * dz) - CARVE_RADIUS;
          const i = cellIndex(x, y, z);
          if (cut < density[i]) density[i] = Math.max(cut, density[i] - 0.45);
        }
      }
    }
    absorb(Math.round(cx * 1000));
    absorb(Math.round(cy * 1000));
    absorb(Math.round(cz * 1000));
    events.push({ type: 'carve', x: cx, y: cy, z: cz, x0, x1, y0, y1, z0, z1 });
  }

  function move(keys) {
    const p = player;
    const sin = sinTurn(p.yaw);
    const cos = cosTurn(p.yaw);
    let f = (keys & KEY.FORWARD ? 1 : 0) - (keys & KEY.BACK ? 1 : 0);
    let s = (keys & KEY.RIGHT ? 1 : 0) - (keys & KEY.LEFT ? 1 : 0);
    if (f !== 0 && s !== 0) {
      f *= 0.7071067811865476;
      s *= 0.7071067811865476;
    }
    const wading = p.y < WATER_LEVEL - 0.25;
    const speed = (keys & KEY.SPRINT ? 6 : 4) * (wading ? 0.6 : 1);
    const wx = (-sin * f + cos * s) * speed;
    const wz = (-cos * f - sin * s) * speed;
    const grip = p.grounded ? 0.2 : 0.05;
    p.vx += (wx - p.vx) * grip;
    p.vz += (wz - p.vz) * grip;
    p.vy -= 17 * DT;
    if (p.vy < -20) p.vy = -20;
    if (p.grounded && keys & KEY.JUMP) {
      p.vy = 6.3;
      p.grounded = false;
      events.push({ type: 'jump' });
    }
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.z += p.vz * DT;
    let grounded = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const h of BODY) {
        const d = sample(density, p.x, p.y + h, p.z) + BODY_RADIUS;
        if (d <= 0) continue;
        const g = gradient(density, p.x, p.y + h, p.z);
        const push = d > 0.25 ? 0.25 : d;
        const nx = -g[0];
        const ny = -g[1];
        const nz = -g[2];
        if (ny > 0.55 && h === BODY[0]) {
          p.y += push / ny;
          grounded = true;
          if (p.vy < 0) p.vy = 0;
          continue;
        }
        p.x += nx * push;
        p.y += ny * push;
        p.z += nz * push;
        const into = p.vx * nx + p.vy * ny + p.vz * nz;
        if (into < 0) {
          p.vx -= nx * into;
          p.vy -= ny * into;
          p.vz -= nz * into;
        }
      }
    }
    if (grounded && !p.grounded) events.push({ type: 'land' });
    p.grounded = grounded;
  }

  function aim() {
    const p = player;
    const [dx, dy, dz] = lookDirection(p.yaw, p.pitch);
    const ox = p.x;
    const oy = p.y + EYE_HEIGHT;
    const oz = p.z;
    const rock = castRock(density, ox, oy, oz, dx, dy, dz, REACH);
    const a = state.aim;
    a.kind = rock > 0 ? 'rock' : 'none';
    a.distance = rock > 0 ? rock : REACH;
    a.deposit = -1;
    a.onCore = false;
    for (const d of deposits) {
      if (!d.alive) continue;
      const cx = d.x - ox;
      const cy = d.y - oy;
      const cz = d.z - oz;
      const along = cx * dx + cy * dy + cz * dz;
      if (along < 0 || along > REACH + DEPOSIT_RADIUS) continue;
      const off2 = cx * cx + cy * cy + cz * cz - along * along;
      if (off2 > DEPOSIT_RADIUS * DEPOSIT_RADIUS) continue;
      const entry = along - Math.sqrt(DEPOSIT_RADIUS * DEPOSIT_RADIUS - off2);
      if (entry > a.distance || entry > REACH) continue;
      const kx = cx + d.ox;
      const ky = cy + d.oy;
      const kz = cz + d.oz;
      const ka = kx * dx + ky * dy + kz * dz;
      const k2 = kx * kx + ky * ky + kz * kz - ka * ka;
      a.kind = 'deposit';
      a.distance = entry < 0.3 ? 0.3 : entry;
      a.deposit = d.id;
      a.onCore = k2 < CORE_RADIUS * CORE_RADIUS;
    }
  }

  function mine() {
    const a = state.aim;
    if (a.kind === 'deposit') {
      const d = deposits[a.deposit];
      d.hp -= a.onCore ? 3 : 0.5;
      if (d.hp > 0) return;
      const kind = KINDS[d.kind];
      const quick = state.tick - state.lastBreak < 4 * TICK_RATE;
      state.combo = quick ? Math.min(4, state.combo + 1) : 0;
      state.lastBreak = state.tick;
      const points = Math.floor((kind.points * (4 + state.combo)) / 4);
      state.score += points;
      d.segment += 1;
      d.hp = SEGMENT_HP;
      absorb(d.id * 16 + d.segment);
      absorb(state.score);
      if (d.segment >= kind.segments) {
        d.alive = false;
        events.push({ type: 'shatter', deposit: d.id, points });
      } else {
        shiftCore(d, random);
        events.push({ type: 'crack', deposit: d.id, points });
      }
    } else if (a.kind === 'rock' && state.tick % 8 === 0) {
      const [dx, dy, dz] = lookDirection(player.yaw, player.pitch);
      const t = a.distance + 0.25;
      carve(player.x + dx * t, player.y + EYE_HEIGHT + dy * t, player.z + dz * t);
    }
  }

  function step(turn, tilt, keys) {
    events.length = 0;
    const p = player;
    const dy = turn > MAX_TURN ? MAX_TURN : turn < -MAX_TURN ? -MAX_TURN : turn;
    const dp = tilt > MAX_TURN ? MAX_TURN : tilt < -MAX_TURN ? -MAX_TURN : tilt;
    p.yaw = (((p.yaw + dy) % TURN) + TURN) % TURN;
    p.pitch = p.pitch + dp;
    if (p.pitch > MAX_PITCH) p.pitch = MAX_PITCH;
    if (p.pitch < -MAX_PITCH) p.pitch = -MAX_PITCH;
    move(keys);
    aim();
    if (keys & KEY.MINE) mine();
    if (keys & KEY.PULSE && state.tick >= state.pulseReady) {
      state.pulseReady = state.tick + PULSE_COOLDOWN;
      events.push({ type: 'pulse' });
    }
    state.tick += 1;
    absorb(Math.round(p.x * 1000));
    absorb(Math.round(p.y * 1000));
    absorb(Math.round(p.z * 1000));
    absorb(p.yaw * 65536 + (p.pitch & 0xffff));
    return events;
  }

  const digest = () => state.hashA.toString(16).padStart(8, '0') + state.hashB.toString(16).padStart(8, '0');

  return { world, player, state, step, digest };
}
