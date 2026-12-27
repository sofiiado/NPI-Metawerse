import { createSimulation } from '../sim/simulation.js';
import { cosTurn, sinTurn } from '../sim/math.js';
import { sample, castRock, WATER_LEVEL } from '../sim/world.js';
import { SLOTS } from './offer.js';

export const HALL_SEED = 20261229;
export const STANDS = 12;

export function createHall(seed = HALL_SEED) {
  const sim = createSimulation(seed);
  const { density, spawn, chambers, deposits } = sim.world;
  deposits.length = 0;
  const usable = (x, z, c) => {
    const top = c.floor + 2.6;
    if (sample(density, x, top, z) > -0.4) return null;
    const drop = castRock(density, x, top, z, 0, -1, 0, 5);
    const y = top - drop;
    if (drop < 1.2 || y < WATER_LEVEL + 0.08) return null;
    if (Math.abs(sample(density, x + 0.4, y, z)) > 0.35 || Math.abs(sample(density, x, y, z + 0.4)) > 0.35) return null;
    return Math.hypot(x - spawn.x, z - spawn.z) < 1.8 ? null : { x, y, z };
  };
  const apart = (list, spot, gap) => list.every((s) => Math.hypot(s.x - spot.x, s.z - spot.z) >= gap);
  const slots = [];
  for (const c of chambers) {
    for (let i = 0; i < 900 && slots.length < SLOTS; i++) {
      const angle = i * 25033;
      const share = Math.sqrt((i * 0.618034) % 1) * 0.92;
      const spot = usable(c.x + cosTurn(angle) * share * c.rx, c.z + sinTurn(angle) * share * c.rz, c);
      if (spot && apart(slots, spot, 1.5)) slots.push(spot);
    }
  }
  const spots = [];
  for (const c of chambers) {
    for (let i = 0; i < 2500; i++) {
      const angle = i * 40503;
      const share = Math.sqrt((i * 0.754877) % 1) * 0.95;
      const spot = usable(c.x + cosTurn(angle) * share * c.rx, c.z + sinTurn(angle) * share * c.rz, c);
      if (spot) spots.push(spot);
    }
  }
  const far = (s) => Math.hypot(s.x - spawn.x, s.z - spawn.z);
  spots.sort((a, b) => far(a) - far(b));
  const stands = [];
  for (const spot of spots) if (stands.length < STANDS && apart(slots, spot, 0.85) && apart(stands, spot, 1.7)) stands.push(spot);
  return { sim, slots, stands };
}
