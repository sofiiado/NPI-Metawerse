import { PROFILES } from '../bots/profiles.js';
import { playRun } from '../bots/play.js';
import { verifyRun } from '../verifier/verify.js';
import { classify } from '../detector/classify.js';
import { RULES_V1 } from './rules-v1.js';
import { serve, spread, saveCsv, saveJson, wilson } from './common.js';

const RUNS = Number(process.env.RUNS ?? 60);

const inWorker = await serve(({ profile, seed, botSeed }) => {
  const result = verifyRun(playRun(PROFILES[profile], seed, botSeed));
  const first = classify(result.features, RULES_V1);
  const round = Object.fromEntries(Object.entries(result.features).map(([k, v]) => [k, Number(v.toFixed(4))]));
  return {
    profile, seed, botSeed, score: result.score, ...round,
    suspicionV1: first.suspicion?.toFixed(4), verdictV1: first.verdict,
    suspicionV2: result.suspicion?.toFixed(4), verdictV2: result.verdict
  };
});

if (!inWorker) {
  const jobs = Object.keys(PROFILES).flatMap((profile, p) => Array.from({ length: RUNS }, (_, i) => ({ profile, seed: 500000 + p * 10000 + i, botSeed: 900000 + p * 1000 + i })));
  const rows = await spread(import.meta.url, jobs);
  saveCsv('bots.csv', rows);
  const summary = Object.keys(PROFILES).flatMap((profile) => ['V1', 'V2'].map((version) => {
    const own = rows.filter((r) => r.profile === profile);
    const stopped = own.filter((r) => r[`verdict${version}`] !== 'human').length;
    const [low, high] = wilson(stopped, own.length);
    return {
      profile, version, runs: own.length, bot: own.filter((r) => r[`verdict${version}`] === 'bot').length,
      review: own.filter((r) => r[`verdict${version}`] === 'review').length, stopped, rate: stopped / own.length, low, high,
      meanScore: own.reduce((a, r) => a + r.score, 0) / own.length
    };
  }));
  saveJson('bots.json', { summary });
  console.table(summary.map((s) => ({ ...s, rate: s.rate.toFixed(3), low: s.low.toFixed(3), high: s.high.toFixed(3), meanScore: s.meanScore.toFixed(0) })));
}
