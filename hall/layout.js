import { createSimulation } from '../sim/simulation.js';
import { cosTurn, sinTurn } from '../sim/math.js';
import { sample, castRock, WATER_LEVEL } from '../sim/world.js';
import { SLOTS } from './offer.js';

export const HALL_SEED = 20261229;

export function createHall(seed = HALL_SEED) {
  const sim = createSimulation(seed);
  const { density, spawn, chambers, deposits } = sim.world;
  deposits.length = 0;
  const slots = [];
  for (const c of chambers) {
    for (let i = 0; i < 900 && slots.length < SLOTS; i++) {
      const angle = i * 25033;
      const share = Math.sqrt((i * 0.618034) % 1) * 0.92;
      const x = c.x + cosTurn(angle) * share * c.rx;
      const z = c.z + sinTurn(angle) * share * c.rz;
      const top = c.floor + 2.6;
      if (sample(density, x, top, z) > -0.4) continue;
      const drop = castRock(density, x, top, z, 0, -1, 0, 5);
      const y = top - drop;
      if (drop < 1.2 || y < WATER_LEVEL + 0.08) continue;
      if (Math.abs(sample(density, x + 0.4, y, z)) > 0.35 || Math.abs(sample(density, x, y, z + 0.4)) > 0.35) continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 1.8) continue;
      if (slots.some((s) => Math.hypot(s.x - x, s.z - z) < 1.5)) continue;
      slots.push({ x, y, z });
    }
  }
  return { sim, slots };
}
