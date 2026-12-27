import { createSimulation, CHECKPOINT_TICKS, RUN_TICKS } from '../sim/simulation.js';
import { createRecorder } from '../sim/recording.js';
import { createRandom } from '../sim/math.js';
import { createBot } from '../bots/bot.js';
import { PROFILES } from '../bots/profiles.js';
import { verifyRun } from '../verifier/verify.js';
import { serve, spread, saveCsv, saveJson, wilson } from './common.js';

const RUNS = Number(process.env.RUNS ?? 30);
const RATES = [144, 60, 45, 30, 20];

function playOnDisplay(profile, seed, botSeed, rate, timed) {
  const sim = createSimulation(seed);
  const decide = createBot(profile, botSeed);
  const random = createRandom(botSeed + 7);
  const recorder = createRecorder();
  const checkpoints = [];
  let clock = 0;
  let ticks = 0;
  while (ticks < RUN_TICKS) {
    clock += (60 / rate) * (0.9 + random() * 0.2);
    const count = Math.min(Math.floor(clock), RUN_TICKS - ticks);
    clock -= Math.floor(clock);
    const player = { ...sim.player };
    const seen = { world: sim.world, state: sim.state, player };
    const moves = [];
    for (let i = 0; i < count; i++) {
      const move = decide(seen);
      player.yaw += move[0];
      player.pitch += move[1];
      moves.push(move);
    }
    const total = moves.reduce((s, m) => [s[0] + m[0], s[1] + m[1]], [0, 0]);
    for (let i = 0; i < count; i++) {
      const [turn, tilt] = timed ? moves[i] : i === 0 ? total.map((v) => Math.max(-8191, Math.min(8191, v))) : [0, 0];
      const keys = moves[count - 1][2];
      sim.step(turn, tilt, keys);
      recorder.push(turn, tilt, keys);
      ticks += 1;
      if (ticks % CHECKPOINT_TICKS === 0) checkpoints.push(sim.digest());
    }
  }
  return { seed, log: recorder.finish(), claim: { score: sim.state.score, digest: sim.digest(), checkpoints } };
}

const inWorker = await serve(({ input, rate, seed, botSeed }) => {
  const result = verifyRun(playOnDisplay(PROFILES.nasladowca, seed, botSeed, rate, input === 'czas zdarzenia'));
  const round = Object.fromEntries(Object.entries(result.features).map(([k, v]) => [k, Number(v.toFixed(4))]));
  return { input, rate, seed, botSeed, status: result.status, score: result.score, suspicion: result.suspicion?.toFixed(4), ...round };
});

if (!inWorker) {
  const inputs = ['klatka', 'czas zdarzenia'];
  const jobs = inputs.flatMap((input) => RATES.flatMap((rate) => Array.from({ length: RUNS }, (_, i) => ({ input, rate, seed: 700000 + i, botSeed: 910000 + i }))));
  const rows = await spread(import.meta.url, jobs);
  saveCsv('display.csv', rows);
  const summary = inputs.flatMap((input) => RATES.map((rate) => {
    const own = rows.filter((r) => r.input === input && r.rate === rate);
    const judged = own.filter((r) => r.suspicion !== undefined);
    const stopped = judged.filter((r) => r.status !== 'accepted').length;
    const [low, high] = wilson(stopped, judged.length);
    const mean = (key) => judged.reduce((a, r) => a + Number(r[key]), 0) / judged.length;
    return { input, rate, runs: own.length, judged: judged.length, stopped, share: stopped / judged.length, low, high, burst: mean('burst'), suspicion: mean('suspicion') };
  }));
  saveJson('display.json', { summary });
  console.table(summary);
}
