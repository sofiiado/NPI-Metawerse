import { getBytes, sha256 } from 'ethers';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567';
const PREFIX = [1, 0x55, 0x12, 0x20];
export const BLOCK_LIMIT = 256 * 1024;

export const digestOf = (bytes) => sha256(bytes);

export function cidFromDigest(digest) {
  let text = 'b';
  let value = 0;
  let bits = 0;
  for (const byte of [...PREFIX, ...getBytes(digest)]) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += LETTERS[(value >> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  return bits ? text + LETTERS[(value << (5 - bits)) & 31] : text;
}

export const cidOf = (bytes) => cidFromDigest(digestOf(bytes));
export const isCid = (text) => typeof text === 'string' && /^bafkrei[a-z2-7]{52}$/.test(text);
