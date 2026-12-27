import { decodePlant, SIZES, SLOTS } from './offer.js';

export function settle(transfers) {
  const unique = new Map(transfers.map((t) => [`${t.hash}:${t.index}`, t]));
  const ordered = [...unique.values()].sort((a, b) => a.block - b.block || a.index - b.index);
  const plants = new Array(SLOTS).fill(null);
  let burned = 0;
  for (const t of ordered) {
    const order = decodePlant(BigInt(t.amount));
    if (!order) continue;
    burned += SIZES[order.size].price;
    for (let i = 0; i < SLOTS; i++) {
      const slot = (order.slot + i) % SLOTS;
      if (plants[slot]) continue;
      plants[slot] = { slot, size: order.size, tint: order.tint, owner: t.from, hash: t.hash, block: t.block };
      break;
    }
  }
  return { plants: plants.filter(Boolean), burned };
}
