import { readFileSync, readdirSync } from 'node:fs';
import { verifyRun } from '../verifier/verify.js';
import { fromBase64 } from '../sim/recording.js';
import { saveCsv, saveJson, wilson } from './common.js';

const folder = new URL('../data/humans/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith('.json'));
if (files.length === 0) {
  console.log('Brak zapisów w data/humans. Protokół badania jest w docs/protokol-badania.md');
  process.exit(0);
}
const rows = files.map((file) => {
  const run = JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
  const result = verifyRun({ seed: run.seed, log: fromBase64(run.log), claim: run.claim });
  return { file, status: result.status, score: result.score, suspicion: result.suspicion?.toFixed(4) ?? '', ...result.features, medianFrameMs: run.display?.medianMs, p95FrameMs: run.display?.p95Ms, quality: run.display?.quality };
});
saveCsv('humans.csv', rows);
const judged = rows.filter((r) => ['accepted', 'review', 'bot'].includes(r.status));
const wrong = judged.filter((r) => r.status !== 'accepted').length;
const [low, high] = wilson(wrong, judged.length);
const summary = { files: rows.length, judged: judged.length, falseAlarms: wrong, rate: judged.length ? wrong / judged.length : null, low, high };
saveJson('humans.json', { summary });
console.table(rows.map(({ file, status, score, suspicion, reactionMedianMs }) => ({ file, status, score, suspicion, reactionMedianMs })));
console.log(summary);
