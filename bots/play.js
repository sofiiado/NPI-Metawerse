import { createSimulation, CHECKPOINT_TICKS, RUN_TICKS } from '../sim/simulation.js';
import { createRecorder } from '../sim/recording.js';
import { createBot } from './bot.js';

export function playRun(profile, seed, botSeed, ticks = RUN_TICKS) {
  const sim = createSimulation(seed);
  const decide = createBot(profile, botSeed);
  const recorder = createRecorder();
  const checkpoints = [];
  for (let i = 0; i < ticks; i++) {
    const [turn, tilt, keys] = decide(sim);
    sim.step(turn, tilt, keys);
    recorder.push(turn, tilt, keys);
    if ((i + 1) % CHECKPOINT_TICKS === 0) checkpoints.push(sim.digest());
  }
  return { seed, log: recorder.finish(), claim: { score: sim.state.score, digest: sim.digest(), checkpoints } };
}
