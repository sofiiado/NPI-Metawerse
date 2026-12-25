import { EYE_HEIGHT, DEPOSIT_RADIUS } from '../sim/simulation.js';

const UNITS_PER_RADIAN = 65536 / (2 * Math.PI);

function wrap(units) {
  const u = ((units % 65536) + 65536) % 65536;
  return u > 32768 ? u - 65536 : u;
}

function coreAngles(player, deposit) {
  const x = deposit.x + deposit.ox - player.x;
  const y = deposit.y + deposit.oy - player.y - EYE_HEIGHT;
  const z = deposit.z + deposit.oz - player.z;
  const flat = Math.hypot(x, z);
  return {
    yaw: Math.atan2(-x, -z) * UNITS_PER_RADIAN,
    pitch: Math.atan2(y, flat) * UNITS_PER_RADIAN,
    distance: Math.hypot(flat, y)
  };
}

export function createTelemetry(sim) {
  const episodes = [];
  const speeds = [];
  const holds = [];
  const pressed = new Array(8).fill(-1);
  let previousKeys = 0;
  let open = null;
  let tick = 0;

  const close = () => {
    if (open && open.acquired >= 0) episodes.push(open);
    open = null;
  };

  return {
    episodes,
    speeds,
    holds,
    record(turn, tilt, keys, events) {
      speeds.push(Math.hypot(turn, tilt));
      for (let b = 0; b < 8; b++) {
        const bit = 1 << b;
        if (keys & bit && !(previousKeys & bit)) pressed[b] = tick;
        if (!(keys & bit) && previousKeys & bit) holds.push(tick - pressed[b]);
      }
      previousKeys = keys;

      if (open) {
        const deposit = sim.world.deposits[open.deposit];
        if (!deposit.alive || tick - open.start > 240) {
          close();
        } else {
          const a = coreAngles(sim.player, deposit);
          const error = Math.hypot(wrap(a.yaw - sim.player.yaw), a.pitch - sim.player.pitch);
          const size = (0.2 / a.distance) * UNITS_PER_RADIAN;
          if (open.acquired < 0) {
            const speed = Math.hypot(turn, tilt);
            open.path += speed;
            open.trace.push(speed);
            if (open.onset < 0 && open.gap - error > open.gap * 0.12) open.onset = tick - open.start;
            if (error < size) {
              open.acquired = tick - open.start;
              open.entry = error / size;
            }
          } else {
            open.steady.push(error / size);
          }
        }
      }

      for (const e of events) {
        if (e.type === 'shatter') close();
        if (e.type !== 'crack') continue;
        close();
        const deposit = sim.world.deposits[e.deposit];
        const a = coreAngles(sim.player, deposit);
        const gap = Math.hypot(wrap(a.yaw - sim.player.yaw), a.pitch - sim.player.pitch);
        const size = (0.2 / a.distance) * UNITS_PER_RADIAN;
        if (gap > size * 1.3 && a.distance > DEPOSIT_RADIUS) {
          open = { deposit: e.deposit, start: tick, gap, size, path: 0, onset: -1, acquired: -1, entry: 0, trace: [], steady: [] };
        }
      }
      tick += 1;
    },
    finish: close
  };
}
