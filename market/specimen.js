import { TINTS } from '../hall/offer.js';

export const RARITIES = [
  { name: 'legendarny', below: 20, share: 0.02 },
  { name: 'epicki', below: 120, share: 0.1 },
  { name: 'rzadki', below: 400, share: 0.28 },
  { name: 'pospolity', below: 1000, share: 0.6 }
];
export const FINDER_SHARE = 0.03;
export const BURNED_SHARE = 0.02;
export const UNIT = 10n ** 18n;

export function readGenome(genome) {
  const g = BigInt(genome);
  const roll = Number((g >> 16n) % 1000n);
  const rarity = RARITIES.findIndex((r) => roll < r.below);
  const tint = Number(g % 6n);
  return { tint, kind: TINTS[tint].name, color: TINTS[tint].color, rarity, rarityName: RARITIES[rarity].name, purity: Number((g >> 48n) % 100n) + 1, shape: Number((g >> 80n) % 4294967296n) };
}

export const sizeOf = (score) => 0.55 + 0.45 * Math.min(1, score / 2500);

export function splitPrice(price) {
  const royalty = (price * 300n) / 10000n;
  const burned = (price * 200n) / 10000n;
  return { seller: price - royalty - burned, finder: royalty, burned };
}

export function yearlyRate(amount, fee, seconds) {
  return (Number(fee) / Number(amount)) * ((365 * 86400) / seconds);
}
