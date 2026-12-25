import { createSimulation, CHECKPOINT_TICKS, RUN_TICKS } from '../sim/simulation.js';
import { decodeRecording } from '../sim/recording.js';
import { createTelemetry } from '../detector/telemetry.js';
import { extractFeatures } from '../detector/features.js';
import { classify } from '../detector/classify.js';

export function replay(seed, recording) {
  const sim = createSimulation(seed);
  const telemetry = createTelemetry(sim);
  const checkpoints = [];
  for (let i = 0; i < recording.ticks; i++) {
    const events = sim.step(recording.turn[i], recording.tilt[i], recording.keys[i]);
    telemetry.record(recording.turn[i], recording.tilt[i], recording.keys[i], events);
    if ((i + 1) % CHECKPOINT_TICKS === 0) checkpoints.push(sim.digest());
  }
  telemetry.finish();
  return { score: sim.state.score, digest: sim.digest(), checkpoints, telemetry };
}

export function verifyRun({ seed, log, claim }) {
  let recording;
  try {
    recording = decodeRecording(log, RUN_TICKS);
  } catch (error) {
    return { status: 'invalid', reason: error.message, score: 0 };
  }
  const result = replay(seed, recording);
  const base = { score: result.score, digest: result.digest, ticks: recording.ticks };
  if (result.score !== claim.score || result.digest !== claim.digest) {
    const at = result.checkpoints.findIndex((c, i) => c !== claim.checkpoints?.[i]);
    return { ...base, status: 'mismatch', divergedAt: at < 0 ? null : (at * CHECKPOINT_TICKS) / 60 };
  }
  const features = extractFeatures(result.telemetry);
  const analysis = classify(features);
  const status = analysis.verdict === 'human' ? 'accepted' : analysis.verdict;
  return { ...base, status, features, ...analysis };
}
