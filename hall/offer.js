export const SINK = '0x000000000000000000000000000000000000dEaD';
export const SLOTS = 48;
export const SIZES = [
  { name: 'mały', price: 50 },
  { name: 'średni', price: 150 },
  { name: 'duży', price: 400 }
];
export const TINTS = [
  { name: 'akwamaryn', color: 0x35d9cf },
  { name: 'kwarc', color: 0xff5f9e },
  { name: 'cytryn', color: 0xffac2e },
  { name: 'ametyst', color: 0x9b6bff },
  { name: 'szafir', color: 0x3f86ff },
  { name: 'oliwin', color: 0x9be24a }
];

const UNIT = 10n ** 18n;
const MARK = 7_000_000n;

export function encodePlant({ slot, size, tint }) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS || !SIZES[size] || !TINTS[tint]) throw new Error('Nieprawidłowy kryształ');
  return BigInt(SIZES[size].price) * UNIT + MARK + BigInt(slot * 100 + size * 10 + tint);
}

export function decodePlant(amount) {
  const code = Number((amount % UNIT) - MARK);
  if (code < 0 || code >= SLOTS * 100) return null;
  const plant = { slot: Math.floor(code / 100), size: Math.floor(code / 10) % 10, tint: code % 10 };
  if (!SIZES[plant.size] || !TINTS[plant.tint]) return null;
  return amount / UNIT === BigInt(SIZES[plant.size].price) ? plant : null;
}
