import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { verifyRun } from '../verifier/verify.js';
import { createWorld } from '../sim/world.js';
import { serve, spread, saveCsv, saveJson, describe, wilson } from './common.js';

const RUNS = Number(process.env.RUNS ?? 200);
const names = Object.keys(PROFILES);

const inWorker = await serve(({ index }) => {
  const profile = names[index % names.length];
  const seed = 700000 + index;
  const run = playRun(PROFILES[profile], seed, 800000 + index);
  const a = performance.now();
  createWorld(seed);
  const b = performance.now();
  const result = verifyRun(run);
  const c = performance.now();
  return {
    index, profile, seed, ticks: result.ticks, score: result.score, claimed: run.claim.digest, replayed: result.digest,
    match: Number(result.digest === run.claim.digest && result.score === run.claim.score),
    worldMs: (b - a).toFixed(2), verifyMs: (c - b).toFixed(2), logBytes: run.log.length, gzipBytes: gzipSync(run.log).length,
    logSha256: createHash('sha256').update(run.log).digest('hex')
  };
});

if (!inWorker) {
  const rows = await spread(import.meta.url, Array.from({ length: RUNS }, (_, index) => ({ index })), 2);
  saveCsv('replay.csv', rows);
  const matches = rows.filter((r) => r.match).length;
  const summary = {
    runs: rows.length, matches, interval: wilson(matches, rows.length),
    verifyMs: describe(rows.map((r) => Number(r.verifyMs))), worldMs: describe(rows.map((r) => Number(r.worldMs))),
    logBytes: describe(rows.map((r) => r.logBytes)), gzipBytes: describe(rows.map((r) => r.gzipBytes))
  };
  saveJson('replay.json', summary);
  console.log(JSON.stringify(summary, null, 1));
}
