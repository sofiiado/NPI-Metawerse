import { MAX_TURN } from './simulation.js';

const zigzag = (v) => (v << 1) ^ (v >> 31);
const unzigzag = (v) => (v >>> 1) ^ -(v & 1);

export function createRecorder() {
  const bytes = [];
  let last = [0, 0, 0];
  let run = 0;
  let ticks = 0;
  const varint = (v) => {
    while (v > 127) {
      bytes.push((v & 127) | 128);
      v >>>= 7;
    }
    bytes.push(v);
  };
  const flush = () => {
    if (run === 0) return;
    varint(run);
    varint(zigzag(last[0]));
    varint(zigzag(last[1]));
    bytes.push(last[2]);
    run = 0;
  };
  return {
    push(turn, tilt, keys) {
      if (run > 0 && (turn !== last[0] || tilt !== last[1] || keys !== last[2])) flush();
      last = [turn, tilt, keys];
      run += 1;
      ticks += 1;
    },
    get ticks() {
      return ticks;
    },
    finish() {
      flush();
      return Uint8Array.from(bytes);
    }
  };
}

export function decodeRecording(bytes, maxTicks) {
  const turn = [];
  const tilt = [];
  const keys = [];
  let at = 0;
  const varint = () => {
    let value = 0;
    let shift = 0;
    for (;;) {
      if (at >= bytes.length || shift > 21) throw new Error('uszkodzony zapis');
      const b = bytes[at++];
      value |= (b & 127) << shift;
      if (b < 128) return value;
      shift += 7;
    }
  };
  while (at < bytes.length) {
    const run = varint();
    const a = unzigzag(varint());
    const b = unzigzag(varint());
    if (at >= bytes.length) throw new Error('uszkodzony zapis');
    const k = bytes[at++];
    if (run === 0 || turn.length + run > maxTicks) throw new Error('nieprawidłowa długość zapisu');
    if (Math.abs(a) > MAX_TURN || Math.abs(b) > MAX_TURN) throw new Error('nieprawidłowy obrót');
    for (let i = 0; i < run; i++) {
      turn.push(a);
      tilt.push(b);
      keys.push(k);
    }
  }
  return { ticks: turn.length, turn: Int16Array.from(turn), tilt: Int16Array.from(tilt), keys: Uint8Array.from(keys) };
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
