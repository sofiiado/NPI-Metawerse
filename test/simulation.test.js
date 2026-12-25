import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, KEY } from '../sim/simulation.js';
import { createRecorder, decodeRecording, toBase64, fromBase64 } from '../sim/recording.js';
import { createRandom, sinTurn, cosTurn } from '../sim/math.js';

const drive = (seed, ticks, inputSeed) => {
  const sim = createSimulation(seed);
  const random = createRandom(inputSeed);
  const recorder = createRecorder();
  for (let i = 0; i < ticks; i++) {
    const input = [random.int(200) - 100, random.int(100) - 50, random.int(256)];
    sim.step(...input);
    recorder.push(...input);
  }
  return { sim, bytes: recorder.finish() };
};

test('sinus całkowitoliczbowy odpowiada funkcji matematycznej', () => {
  for (let u = 0; u < 65536; u += 97) {
    const a = (u / 65536) * 2 * Math.PI;
    assert.ok(Math.abs(sinTurn(u) - Math.sin(a)) < 1e-6);
    assert.ok(Math.abs(cosTurn(u) - Math.cos(a)) < 1e-6);
  }
});

test('ten sam seed i sterowanie dają ten sam stan', () => {
  assert.equal(drive(7, 900, 1).sim.digest(), drive(7, 900, 1).sim.digest());
});

test('inny seed lub sterowanie dają inny stan', () => {
  const base = drive(7, 300, 1).sim.digest();
  assert.notEqual(drive(8, 300, 1).sim.digest(), base);
  assert.notEqual(drive(7, 300, 2).sim.digest(), base);
});

test('zapis zachowuje sterowanie bez strat', () => {
  const { sim, bytes } = drive(11, 1200, 5);
  const r = decodeRecording(fromBase64(toBase64(bytes)), 1200);
  const again = createSimulation(11);
  for (let i = 0; i < r.ticks; i++) again.step(r.turn[i], r.tilt[i], r.keys[i]);
  assert.equal(r.ticks, 1200);
  assert.equal(again.digest(), sim.digest());
});

test('uszkodzony lub zbyt długi zapis jest odrzucany', () => {
  const { bytes } = drive(11, 600, 5);
  assert.throws(() => decodeRecording(bytes.subarray(0, bytes.length - 1), 600));
  assert.throws(() => decodeRecording(bytes, 599));
});

test('gracz zostaje wewnątrz świata mimo losowego sterowania i kopania', () => {
  for (const seed of [1, 2, 3, 4]) {
    const { sim } = drive(seed, 3000, seed);
    const p = sim.player;
    assert.ok(p.x > 1 && p.x < 47 && p.z > 1 && p.z < 47 && p.y > 0.5 && p.y < 24);
  }
});

test('każdy świat ma złoża widoczne i ukryte', () => {
  for (let seed = 100; seed < 106; seed++) {
    const { deposits } = createSimulation(seed).world;
    assert.ok(deposits.filter((d) => !d.hidden).length >= 25);
    assert.ok(deposits.filter((d) => d.hidden).length >= 8);
  }
});

test('impuls ma czas odnowienia', () => {
  const sim = createSimulation(3);
  let pulses = 0;
  for (let i = 0; i < 600; i++) pulses += sim.step(0, 0, KEY.PULSE).filter((e) => e.type === 'pulse').length;
  assert.equal(pulses, 2);
});
